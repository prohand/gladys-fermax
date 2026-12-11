// -----------------------------------------------------------------------------
// Fermax service: the state of the integration between Gladys and the cloud.
//
// It owns the Fermax client built from the configuration, the intercoms
// paired to the account, and what the last read of each one returned. Every
// Gladys surface goes through it: the device commands (onSetValue), the polls,
// the manifest action, the scene actions and the dashboard widget.
//
// Fermax pushes the doorbell calls to the mobile app through Firebase Cloud
// Messaging only; this service reads the cloud instead (state and door
// opening history) and turns the CHANGES it sees into scene triggers.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { FermaxAuthError, FermaxClient } from './fermax.js';
import { isConfigured, normalizeConfig } from './config.js';
import { buildDiscoveredDevices, createPoller } from './devices/index.js';
import {
  FEATURE,
  buildIntercomStates,
  findDoor,
  intercomIds,
  resolveFeature,
} from './devices/intercom.js';

const logger = createLogger({ name: 'fermax' });

// Scene trigger keys, as declared in the manifest `scene_triggers` field.
// Keys are forever: scenes store them, so a published key is never renamed.
export const TRIGGERS = {
  DOOR_OPENED: 'door_opened',
  CONNECTION_CHANGED: 'connection_changed',
};
export const SCENE_TRIGGER_KEYS = Object.values(TRIGGERS);

export const CONNECTION_STATES = { CONNECTED: 'connected', DISCONNECTED: 'disconnected' };

// An unchanged value is re-sent this often, so it stays recently dated.
const STATE_HEARTBEAT_MS = 30 * 60 * 1000;
// An opening by the integration itself shows up in the history with the
// account e-mail and a server timestamp: matched within this window.
const SELF_OPENING_WINDOW_MS = 2 * 60 * 1000;
// A long outage must not replay a whole page of history as a burst of events.
const MAX_OPENING_EVENTS_PER_READ = 10;
const MAX_REMEMBERED_OPENINGS = 500;

export const MESSAGES = {
  notConfigured: {
    en: 'Enter your Fermax Blue e-mail, password and app credentials.',
    fr: "Saisissez l'e-mail, le mot de passe et les identifiants d'application Fermax Blue.",
    de: 'Geben Sie E-Mail, Passwort und App-Zugangsdaten von Fermax Blue ein.',
    es: 'Introduzca el correo, la contraseña y las credenciales de la app Fermax Blue.',
  },
  authFailed: {
    en: 'Fermax refused the login: check the e-mail, password and app credentials.',
    fr: "Fermax a refusé la connexion : vérifiez l'e-mail, le mot de passe et les identifiants d'application.",
    de: 'Fermax hat die Anmeldung abgelehnt: E-Mail, Passwort und App-Zugangsdaten prüfen.',
    es: 'Fermax rechazó el acceso: compruebe el correo, la contraseña y las credenciales de la app.',
  },
  unreachable: {
    en: 'The Fermax cloud cannot be reached, retrying at the next refresh.',
    fr: 'Le cloud Fermax est injoignable, nouvel essai au prochain rafraîchissement.',
    de: 'Die Fermax-Cloud ist nicht erreichbar, neuer Versuch bei der nächsten Aktualisierung.',
    es: 'No se puede acceder a la nube de Fermax, se reintentará en la próxima actualización.',
  },
};

/** The intercom count line of the "Test the connection" action. */
function foundMessage(names) {
  const list = names.join(', ');
  if (names.length === 0) {
    return {
      en: 'Connected, but no intercom is paired to this account.',
      fr: "Connecté, mais aucun interphone n'est associé à ce compte.",
      de: 'Verbunden, aber diesem Konto ist keine Sprechanlage zugeordnet.',
      es: 'Conectado, pero no hay ningún videoportero vinculado a esta cuenta.',
    };
  }
  return {
    en: `Connected: ${names.length} intercom(s) found (${list}).`,
    fr: `Connecté : ${names.length} interphone(s) trouvé(s) (${list}).`,
    de: `Verbunden: ${names.length} Sprechanlage(n) gefunden (${list}).`,
    es: `Conectado: ${names.length} videoportero(s) encontrado(s) (${list}).`,
  };
}

function openingKey(opening) {
  return opening.id ?? `${opening.instant}|${opening.door}|${opening.user}`;
}

/** The integration is not configured yet: no call to the cloud can work. */
export class NotConfiguredError extends Error {
  constructor() {
    super('The Fermax integration is not configured');
    this.name = 'NotConfiguredError';
  }
}

export class FermaxService {
  /**
   * @param {object} gladys the SDK client
   * @param {object} [options]
   * @param {(config: object) => object} [options.createClient] builds the Fermax client
   * @param {() => void} [options.onStatusChanged] called after every read (widget nudge)
   */
  constructor(gladys, { createClient, onStatusChanged } = {}) {
    this.gladys = gladys;
    this.createClient =
      createClient ??
      ((config) =>
        new FermaxClient({
          username: config.username,
          password: config.password,
          authBasic: config.auth_basic,
          authUrl: config.auth_url,
          baseUrl: config.base_url,
        }));
    this.onStatusChanged = onStatusChanged ?? (() => {});
    this.pollDevice = createPoller();
    this.config = normalizeConfig();
    this.client = null;
    this.resetState();
  }

  resetState() {
    // Device external_id -> normalized pairing.
    this.pairings = new Map();
    // Device external_id -> { info, openings, lastOpening, readAt }.
    this.statuses = new Map();
    // Device external_id -> last connection seen (boolean).
    this.connections = new Map();
    // Device external_id -> { since, keys } of the openings already seen.
    this.seenOpenings = new Map();
    // Device external_id -> timestamps of the openings Gladys asked for.
    this.selfOpenings = new Map();
  }

  /** Apply a configuration: a new client and nothing kept when the account changed. */
  configure(rawConfig) {
    const config = normalizeConfig(rawConfig);
    const account = (c) =>
      [c.username, c.password, c.auth_basic, c.auth_url, c.base_url].join('\n');
    const sameAccount = this.client !== null && account(config) === account(this.config);
    this.config = config;
    // A reconnection to Gladys re-reads the same config: keep the session and
    // the baselines, so the openings made meanwhile still fire their events.
    if (sameAccount) {
      return;
    }
    this.client = isConfigured(config) ? this.createClient(config) : null;
    this.resetState();
  }

  requireClient() {
    if (!this.client) {
      throw new NotConfiguredError();
    }
    return this.client;
  }

  /** Report the outcome of a cloud call in the Configuration screen. */
  async reportFailure(err) {
    const message =
      err instanceof NotConfiguredError
        ? MESSAGES.notConfigured
        : err instanceof FermaxAuthError
          ? MESSAGES.authFailed
          : MESSAGES.unreachable;
    await this.gladys.setConnectionStatus(false, message).catch(() => {});
  }

  /** Read the pairings of the account. */
  async loadPairings() {
    const pairings = await this.requireClient().getPairings();
    this.pairings = new Map(
      pairings.map((pairing) => [intercomIds(this.gladys, pairing.deviceId).device, pairing]),
    );
    return pairings;
  }

  /**
   * Discover the intercoms and publish them. Run on every (re)connection, on
   * a configuration change and on a scan request.
   */
  async discover() {
    if (!this.client) {
      await this.gladys.publishDiscoveredDevices([]);
      await this.reportFailure(new NotConfiguredError());
      return [];
    }
    try {
      const pairings = await this.loadPairings();
      await this.gladys.publishDiscoveredDevices(buildDiscoveredDevices(this.gladys, pairings));
      await this.gladys.setConnectionStatus(true);
      return pairings;
    } catch (err) {
      logger.error(`Fermax discovery failed: ${err.message}`);
      await this.reportFailure(err);
      return [];
    }
  }

  /** The pairing behind a device external_id, re-reading the account once if unknown. */
  async getPairing(externalId) {
    this.requireClient();
    let pairing = this.pairings.get(externalId);
    if (!pairing) {
      await this.loadPairings();
      pairing = this.pairings.get(externalId);
    }
    if (!pairing) {
      throw new Error(`Unknown Fermax intercom: ${externalId}`);
    }
    return pairing;
  }

  /** The known intercoms: `[{ externalId, pairing }]`. */
  listIntercoms() {
    return [...this.pairings.entries()].map(([externalId, pairing]) => ({ externalId, pairing }));
  }

  /**
   * Gladys polls every created intercom once a minute; read it at the
   * interval of the config. Resolves `true` when the intercom was read.
   */
  async poll(device) {
    if (!this.client) {
      return false;
    }
    return this.pollDevice(device.external_id, this.config.poll_frequency, () =>
      this.refresh(device.external_id),
    );
  }

  /**
   * Read one intercom: publish its states and fire the scene triggers of what
   * changed since the previous read.
   */
  async refresh(externalId) {
    const client = this.requireClient();
    const pairing = await this.getPairing(externalId);
    let info;
    try {
      info = await client.getDeviceInfo(pairing.deviceId);
    } catch (err) {
      await this.reportFailure(err);
      throw err;
    }
    // The history is a bonus: a refused history (some guest pairings) must
    // not hide the state of the intercom.
    let openings = null;
    try {
      openings = await client.getOpeningHistory(pairing.deviceId, { master: pairing.master });
    } catch (err) {
      logger.warn(`Opening history of ${pairing.name} unavailable: ${err.message}`);
    }
    const previous = this.statuses.get(externalId);
    const status = {
      info,
      openings: openings ?? previous?.openings ?? [],
      lastOpening: openings?.[0] ?? previous?.lastOpening ?? null,
      readAt: new Date().toISOString(),
    };
    this.statuses.set(externalId, status);

    await this.gladys.publishChangedStates(buildIntercomStates(this.gladys, pairing, status), {
      heartbeat: STATE_HEARTBEAT_MS,
    });
    await this.gladys.setConnectionStatus(true);
    await this.fireConnectionEvent(externalId, info.connected);
    if (openings) {
      await this.fireOpeningEvents(externalId, openings);
    }
    this.onStatusChanged();
    return status;
  }

  /** The last read of an intercom, read now when there is none. */
  async getStatus(externalId) {
    return this.statuses.get(externalId) ?? this.refresh(externalId);
  }

  async fireConnectionEvent(externalId, connected) {
    const before = this.connections.get(externalId);
    this.connections.set(externalId, connected);
    // The first read is the baseline: a restart is not a change.
    if (before === undefined || before === connected) {
      return;
    }
    await this.gladys.publishSceneEvent(TRIGGERS.CONNECTION_CHANGED, {
      device: externalId,
      state: connected ? CONNECTION_STATES.CONNECTED : CONNECTION_STATES.DISCONNECTED,
    });
  }

  async fireOpeningEvents(externalId, openings) {
    const seen = this.seenOpenings.get(externalId);
    if (!seen) {
      // First read: the history is the past, not something that just happened.
      const since = Math.max(0, ...openings.map((opening) => Date.parse(opening.instant) || 0));
      this.seenOpenings.set(externalId, { since, keys: new Set(openings.map(openingKey)) });
      return;
    }
    const fresh = openings
      .filter(
        (opening) =>
          !seen.keys.has(openingKey(opening)) && (Date.parse(opening.instant) || 0) >= seen.since,
      )
      .reverse()
      .slice(-MAX_OPENING_EVENTS_PER_READ);
    for (const opening of openings) {
      seen.keys.add(openingKey(opening));
    }
    if (seen.keys.size > MAX_REMEMBERED_OPENINGS) {
      seen.keys = new Set(openings.map(openingKey));
    }
    for (const opening of fresh) {
      // Never fire an event for an opening a scene asked for: a scene bound
      // to "door opened" that opens the door would loop.
      if (this.consumeSelfOpening(externalId, opening)) {
        continue;
      }
      await this.gladys.publishSceneEvent(TRIGGERS.DOOR_OPENED, {
        device: externalId,
        door: opening.door,
        opened_by: opening.user,
        opened_at: opening.instant,
      });
    }
  }

  recordSelfOpening(externalId) {
    const now = Date.now();
    const list = (this.selfOpenings.get(externalId) ?? []).filter(
      (at) => now - at < 5 * SELF_OPENING_WINDOW_MS,
    );
    list.push(now);
    this.selfOpenings.set(externalId, list);
  }

  consumeSelfOpening(externalId, opening) {
    if (opening.user.toLowerCase() !== this.config.username.toLowerCase()) {
      return false;
    }
    const list = this.selfOpenings.get(externalId) ?? [];
    const at = Date.parse(opening.instant);
    const index = list.findIndex((requested) => Math.abs(at - requested) <= SELF_OPENING_WINDOW_MS);
    if (index === -1) {
      return false;
    }
    list.splice(index, 1);
    return true;
  }

  /**
   * Open a door of an intercom. `doorReference` is a door object, its Fermax
   * key or its title; empty opens the first door the app shows.
   */
  async openDoor(externalId, doorReference) {
    const client = this.requireClient();
    const pairing = await this.getPairing(externalId);
    const door =
      doorReference && typeof doorReference === 'object'
        ? doorReference
        : findDoor(pairing, doorReference);
    if (!door) {
      throw new Error(`Unknown door "${doorReference}" on ${pairing.name}`);
    }
    logger.info(`Opening ${door.title} on ${pairing.name}`);
    // Recorded before the call: the door may open even when the answer is lost.
    this.recordSelfOpening(externalId);
    await client.openDoor(pairing.deviceId, door);
    return { pairing, door };
  }

  async pressF1(externalId) {
    const client = this.requireClient();
    const pairing = await this.getPairing(externalId);
    logger.info(`F1 on ${pairing.name}`);
    await client.pressF1(pairing.deviceId);
    return { pairing };
  }

  async callGuard(externalId) {
    const client = this.requireClient();
    const pairing = await this.getPairing(externalId);
    logger.info(`Calling the guard from ${pairing.name}`);
    await client.callGuard(pairing.deviceId);
    return { pairing };
  }

  async setPhotoCaller(externalId, enabled) {
    const client = this.requireClient();
    const pairing = await this.getPairing(externalId);
    await client.setPhotoCaller(pairing.deviceId, enabled);
    const status = this.statuses.get(externalId);
    if (status) {
      status.info = { ...status.info, photocaller: enabled };
      await this.gladys.publishChangedStates(buildIntercomStates(this.gladys, pairing, status));
    } else {
      await this.gladys.publishState(
        intercomIds(this.gladys, pairing.deviceId).feature(FEATURE.PHOTOCALLER),
        enabled ? 1 : 0,
      );
    }
    return { pairing };
  }

  /** Run a command sent from a device feature (onSetValue). */
  async setValue(device, feature, value) {
    const pairing = await this.getPairing(device.external_id);
    const target = resolveFeature(this.gladys, pairing, feature.external_id);
    if (!target) {
      throw new Error(`No command for ${feature.external_id}`);
    }
    if (target.kind === 'photocaller') {
      await this.setPhotoCaller(device.external_id, Number(value) === 1);
      return;
    }
    // A push button sends 1; a 0 (button released) is not a press.
    if (Number(value) === 0) {
      return;
    }
    if (target.kind === 'door') {
      await this.openDoor(device.external_id, target.door);
    } else {
      await this.pressF1(device.external_id);
    }
  }

  /** The "Test the connection" manifest action. */
  async testConnection() {
    if (!this.client) {
      return MESSAGES.notConfigured;
    }
    try {
      const pairings = await this.loadPairings();
      await this.gladys.setConnectionStatus(true);
      return foundMessage(pairings.map((pairing) => pairing.name));
    } catch (err) {
      logger.error(`Fermax connection test failed: ${err.message}`);
      await this.reportFailure(err);
      return err instanceof FermaxAuthError ? MESSAGES.authFailed : MESSAGES.unreachable;
    }
  }
}
