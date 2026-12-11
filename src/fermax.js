// -----------------------------------------------------------------------------
// Fermax Blue cloud client.
//
// Fermax publishes no public API: the Fermax Blue (DuoxMe) mobile app talks to
// an OAuth2 server and a REST API, and the community projects that drive the
// intercoms from Home Assistant (fermax_blue, fermax-blue-intercom) simulate
// that app. This client does the same, with the endpoints those projects
// documented:
//   - POST <auth_url>                         OAuth2 password / refresh grants
//   - GET  /pairing/api/v4/pairings/me        intercoms paired to the account
//   - GET  /deviceaction/api/v1/device/<id>   connection, Wi-Fi signal...
//   - POST /deviceaction/api/v1/device/<id>/directed-opendoor   open a door
//   - POST /deviceaction/api/v1/device/<id>/f1                  F1 button
//   - POST /deviceaction/api/v1/device/<id>/callguard           call the guard
//   - PUT  /deviceaction/api/v1/<id>/photocaller?value=         visitor photo
//   - GET  /rexistro/api/v1/opendoorregistry  door opening history
//
// The OAuth client credentials of the app (the `Basic` header) are not
// embedded here: the user provides them, like in the Home Assistant
// integration. Nothing in this file logs a token, a password or that header.
// -----------------------------------------------------------------------------

export const DEFAULT_AUTH_URL = 'https://oauth-pro-duoxme.fermax.io/oauth/token';
export const DEFAULT_BASE_URL = 'https://pro-duoxme.fermax.io';

// The API expects the headers of the mobile app.
const APP_HEADERS = {
  'app-version': '4.3.0',
  'app-build': '1',
  'phone-os': '14.0',
  'phone-model': 'Gladys-Integration',
  'accept-language': 'en-ES;q=1.0, es-ES;q=0.9',
  'user-agent': 'Blue/4.3.0 (com.fermax.blue.app; build:1; Android 14.0) okhttp/4.12.0',
};

const REQUEST_TIMEOUT_MS = 15_000;
// Renew the access token a minute before Fermax considers it expired.
const TOKEN_EXPIRY_MARGIN_MS = 60_000;

/** The Fermax account refused the credentials (wrong password, wrong Basic header). */
export class FermaxAuthError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FermaxAuthError';
  }
}

/** Any other failure of the Fermax cloud (HTTP error, unexpected answer). */
export class FermaxApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'FermaxApiError';
    this.status = status;
  }
}

/**
 * Accept the OAuth client credentials in the three forms users find them:
 * the full header (`Basic abc=`), its base64 value alone (`abc=`), or the
 * raw `client_id:client_secret` pair.
 */
export function buildBasicHeader(value) {
  const raw = String(value ?? '').trim();
  if (raw === '') {
    return '';
  }
  if (/^basic\s+/i.test(raw)) {
    return `Basic ${raw.replace(/^basic\s+/i, '')}`;
  }
  if (raw.includes(':')) {
    return `Basic ${Buffer.from(raw, 'utf8').toString('base64')}`;
  }
  return `Basic ${raw}`;
}

/**
 * Normalize one pairing (one intercom paired to the account) into
 * `{ deviceId, name, master, doors: [{ key, title, accessId, panelId, visible }] }`.
 * Doors come in `accessDoorMap` (Wi-Fi monitors) or in `panelAccessDoors`
 * (installations whose doors belong to an outdoor panel).
 */
export function parsePairing(item) {
  const doors = [];
  for (const [key, door] of Object.entries(item.accessDoorMap ?? {})) {
    if (!door?.accessId) {
      continue;
    }
    doors.push({
      key,
      title: door.title || key,
      accessId: door.accessId,
      panelId: null,
      visible: door.visible === true,
    });
  }
  for (const door of item.panelAccessDoors ?? []) {
    if (!door?.doorId || !door.deviceId) {
      continue;
    }
    const { block, subblock, number } = door.doorId;
    const key = `${door.deviceId}_${block}_${subblock}_${number}`;
    doors.push({
      key,
      title: door.title || key,
      accessId: door.doorId,
      panelId: door.deviceId,
      visible: door.isVisible === true,
    });
  }
  return {
    deviceId: String(item.deviceId),
    name: item.tag || `Fermax ${item.deviceId}`,
    master: item.master === true,
    doors,
  };
}

/**
 * The doors to expose: the ones the app shows (`visible`), or all of them
 * when the installation flags none, like the app's "show hidden doors".
 */
export function usableDoors(pairing) {
  const visible = pairing.doors.filter((door) => door.visible);
  return visible.length > 0 ? visible : pairing.doors;
}

/** Normalize the device info answer: only the fields the integration uses. */
export function parseDeviceInfo(data) {
  return {
    connectionState: data.connectionState ?? 'Unknown',
    connected: data.connectionState === 'Connected',
    status: data.status ?? null,
    family: data.family ?? null,
    type: data.type ?? null,
    subtype: data.subtype ?? null,
    photocaller: data.photocaller === true,
    wirelessSignal: Number.isFinite(data.wirelessSignal) ? data.wirelessSignal : null,
  };
}

/** Normalize the opening history, newest first. */
export function parseOpeningHistory(data) {
  const entries = Array.isArray(data?.openDoorRegistry) ? data.openDoorRegistry : [];
  return entries
    .filter((entry) => entry && typeof entry.instant === 'string')
    .map((entry) => ({
      id: entry.id ?? null,
      instant: entry.instant,
      user: entry.email ?? '',
      door: entry.accessName || entry.accessType || '',
      guest: entry.guestEmail ?? null,
    }))
    .sort((a, b) => Date.parse(b.instant) - Date.parse(a.instant));
}

export class FermaxClient {
  /**
   * @param {object} options
   * @param {string} options.username Fermax Blue account e-mail
   * @param {string} options.password Fermax Blue account password
   * @param {string} options.authBasic OAuth client credentials of the app
   * @param {string} [options.authUrl]
   * @param {string} [options.baseUrl]
   * @param {typeof fetch} [options.fetch] injectable for the tests
   * @param {() => number} [options.now]
   */
  constructor({ username, password, authBasic, authUrl, baseUrl, fetch, now }) {
    this.username = username;
    this.password = password;
    this.authHeader = buildBasicHeader(authBasic);
    this.authUrl = authUrl || DEFAULT_AUTH_URL;
    this.baseUrl = (baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.fetch = fetch ?? globalThis.fetch;
    this.now = now ?? Date.now;
    this.accessToken = null;
    this.refreshToken = null;
    this.tokenExpiresAt = 0;
    this.pendingAuth = null;
  }

  get isAuthenticated() {
    return this.accessToken !== null && this.now() < this.tokenExpiresAt;
  }

  /** Get a fresh access token: refresh grant first, the password if refused. */
  async authenticate() {
    // Concurrent callers share one login instead of racing the OAuth server.
    if (!this.pendingAuth) {
      this.pendingAuth = this.doAuthenticate().finally(() => {
        this.pendingAuth = null;
      });
    }
    return this.pendingAuth;
  }

  async doAuthenticate() {
    if (this.refreshToken) {
      try {
        return await this.requestToken(
          new URLSearchParams({ grant_type: 'refresh_token', refresh_token: this.refreshToken }),
        );
      } catch (err) {
        if (!(err instanceof FermaxAuthError)) {
          throw err;
        }
        this.refreshToken = null;
      }
    }
    if (!this.username || !this.password || !this.authHeader) {
      throw new FermaxAuthError('Missing Fermax credentials');
    }
    return this.requestToken(
      new URLSearchParams({
        grant_type: 'password',
        username: this.username,
        password: this.password,
      }),
    );
  }

  async requestToken(body) {
    let response;
    try {
      response = await this.fetch(this.authUrl, {
        method: 'POST',
        headers: {
          ...APP_HEADERS,
          Authorization: this.authHeader,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      throw new FermaxApiError(`Fermax authentication unreachable: ${err.message}`);
    }
    // A failing server may answer an HTML page: no OAuth body then.
    const data = await response.json().catch(() => null);
    // 400/401 is Fermax refusing the credentials; a 5xx must not be reported
    // as a wrong password.
    if (response.status === 400 || response.status === 401) {
      const reason = data?.error_description || data?.error || `HTTP ${response.status}`;
      throw new FermaxAuthError(`Fermax refused the credentials: ${reason}`);
    }
    if (!response.ok || !data?.access_token) {
      throw new FermaxApiError(
        `Fermax authentication failed (HTTP ${response.status})`,
        response.status,
      );
    }
    this.accessToken = data.access_token;
    this.refreshToken = data.refresh_token ?? this.refreshToken;
    const expiresIn = Number(data.expires_in) || 3600;
    this.tokenExpiresAt = this.now() + expiresIn * 1000 - TOKEN_EXPIRY_MARGIN_MS;
    return this.accessToken;
  }

  /**
   * Authenticated call to the Fermax API. A 401 renews the token once and
   * retries: the access token may have been revoked before its expiry.
   */
  async request(method, path, { query, body } = {}, retried = false) {
    if (!this.isAuthenticated) {
      await this.authenticate();
    }
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      url.searchParams.set(key, String(value));
    }
    let response;
    try {
      response = await this.fetch(url.toString(), {
        method,
        headers: {
          ...APP_HEADERS,
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      throw new FermaxApiError(`Fermax cloud unreachable: ${err.message}`);
    }
    if (response.status === 401 && !retried) {
      this.accessToken = null;
      return this.request(method, path, { query, body }, true);
    }
    if (!response.ok) {
      throw new FermaxApiError(
        `Fermax API ${method} ${path.split('?')[0]} failed (HTTP ${response.status})`,
        response.status,
      );
    }
    const text = await response.text();
    if (text === '') {
      return null;
    }
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  /** The intercoms paired to the account. */
  async getPairings() {
    const data = await this.request('GET', '/pairing/api/v4/pairings/me');
    if (!Array.isArray(data)) {
      throw new FermaxApiError('Unexpected pairings answer');
    }
    return data.filter((item) => item?.deviceId).map(parsePairing);
  }

  /** Connection state, Wi-Fi signal and photocaller setting of one intercom. */
  async getDeviceInfo(deviceId) {
    const data = await this.request(
      'GET',
      `/deviceaction/api/v1/device/${encodeURIComponent(deviceId)}`,
    );
    return parseDeviceInfo(data ?? {});
  }

  /**
   * Open one door. A door belonging to an outdoor panel is addressed to the
   * panel, on behalf of the unit.
   */
  async openDoor(deviceId, door) {
    const target = door.panelId ?? deviceId;
    const { block, subblock, number } = door.accessId;
    await this.request(
      'POST',
      `/deviceaction/api/v1/device/${encodeURIComponent(target)}/directed-opendoor`,
      {
        query: door.panelId ? { unitId: deviceId } : undefined,
        body: { block, subblock, number },
      },
    );
  }

  /** Press the F1 auxiliary button (a second door, a light... per installation). */
  async pressF1(deviceId) {
    await this.request('POST', `/deviceaction/api/v1/device/${encodeURIComponent(deviceId)}/f1`, {
      body: { deviceID: deviceId },
    });
  }

  /** Call the guard unit (concierge) of the building. */
  async callGuard(deviceId) {
    await this.request(
      'POST',
      `/deviceaction/api/v1/device/${encodeURIComponent(deviceId)}/callguard`,
    );
  }

  /** Turn the automatic visitor photo on or off. */
  async setPhotoCaller(deviceId, enabled) {
    await this.request('PUT', `/deviceaction/api/v1/${encodeURIComponent(deviceId)}/photocaller`, {
      query: { value: enabled ? 'true' : 'false' },
    });
  }

  /**
   * Door opening history, newest first. A guest pairing only sees its own
   * openings, and only when it names itself in `guestEmail`, like the app.
   */
  async getOpeningHistory(deviceId, { master }) {
    const query = { deviceId, userId: this.username };
    if (!master) {
      query.guestEmail = this.username;
    }
    const data = await this.request('GET', '/rexistro/api/v1/opendoorregistry', { query });
    return parseOpeningHistory(data);
  }
}
