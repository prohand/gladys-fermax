// -----------------------------------------------------------------------------
// Dashboard widgets (SDK v0.14+, Gladys 5.1+).
//
// The `intercom` widget shows the essentials of one Fermax intercom: its
// connection, Wi-Fi signal and visitor photo setting, the last door openings,
// and buttons to open the doors and press F1. The manifest `widgets` field
// declares it, with an optional `device` setting (the intercom to show; the
// first one of the account when left empty).
//
// Each entry of WIDGETS is keyed by the widget `key` and exposes:
//   - get(service, { settings, language }): the content, registered by
//     index.js with `gladys.onWidgetGet(key, ...)`;
//   - action(service, { actionKey, params }): a tapped `button`, registered
//     with `gladys.onWidgetAction`.
// -----------------------------------------------------------------------------

import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { usableDoors } from './fermax.js';
import { MESSAGES } from './service.js';

const logger = createLogger({ name: 'widgets' });

// Widget key, as declared in the manifest `widgets` field.
export const INTERCOM_WIDGET = 'intercom';

// Keys of the `button` actions (unique within a content: one per door).
const ACTIONS = { OPEN_DOOR: 'open_door', PRESS_F1: 'press_f1' };

// Card budget: 4 buttons at most, F1 included.
const MAX_DOOR_BUTTONS = 3;
const MAX_LISTED_OPENINGS = 5;
const BUTTON_LABEL_MAX = 24;

const LABELS = {
  connection: { en: 'Connection', fr: 'Connexion', de: 'Verbindung', es: 'Conexión' },
  connected: { en: 'Connected', fr: 'Connecté', de: 'Verbunden', es: 'Conectado' },
  disconnected: { en: 'Disconnected', fr: 'Déconnecté', de: 'Getrennt', es: 'Desconectado' },
  wifi: { en: 'Wi-Fi signal', fr: 'Signal Wi-Fi', de: 'WLAN-Signal', es: 'Señal Wi-Fi' },
  photo: {
    en: 'Visitor photo',
    fr: 'Photo du visiteur',
    de: 'Besucherfoto',
    es: 'Foto del visitante',
  },
  on: { en: 'On', fr: 'Activée', de: 'Ein', es: 'Activada' },
  off: { en: 'Off', fr: 'Désactivée', de: 'Aus', es: 'Desactivada' },
  noOpening: {
    en: 'No door opening recorded yet.',
    fr: "Aucune ouverture de porte enregistrée pour l'instant.",
    de: 'Noch keine Türöffnung aufgezeichnet.',
    es: 'Todavía no se ha registrado ninguna apertura.',
  },
  noIntercom: {
    en: 'No intercom is paired to this Fermax account.',
    fr: "Aucun interphone n'est associé à ce compte Fermax.",
    de: 'Diesem Fermax-Konto ist keine Sprechanlage zugeordnet.',
    es: 'No hay ningún videoportero vinculado a esta cuenta Fermax.',
  },
  door: { en: 'Door', fr: 'Porte', de: 'Tür', es: 'Puerta' },
  f1: { en: 'F1 button', fr: 'Bouton F1', de: 'F1-Taste', es: 'Botón F1' },
};

const TOASTS = {
  opened: (door) => ({
    en: `${door}: opening requested.`,
    fr: `${door} : ouverture demandée.`,
    de: `${door}: Öffnung angefordert.`,
    es: `${door}: apertura solicitada.`,
  }),
  f1: {
    en: 'F1 pressed.',
    fr: 'F1 actionné.',
    de: 'F1 betätigt.',
    es: 'F1 pulsado.',
  },
};

function truncate(text, max) {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function message(text) {
  return { ttl_seconds: 60, components: [{ type: 'text', text }] };
}

/** The intercom the widget shows: its setting, or the first of the account. */
async function pickIntercom(service, settings) {
  if (settings?.device) {
    return settings.device;
  }
  if (service.listIntercoms().length === 0) {
    await service.loadPairings();
  }
  return service.listIntercoms()[0]?.externalId ?? null;
}

function statusItems({ info }) {
  const items = [
    {
      label: LABELS.connection,
      icon: info.connected ? 'wifi' : 'wifi-off',
      value: info.connected ? LABELS.connected : LABELS.disconnected,
      color: info.connected ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.DANGER,
    },
  ];
  if (info.wirelessSignal !== null) {
    items.push({
      label: LABELS.wifi,
      icon: 'bar-chart-2',
      value: info.wirelessSignal,
      color: info.wirelessSignal >= 2 ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.WARNING,
    });
  }
  items.push({
    label: LABELS.photo,
    icon: 'camera',
    value: info.photocaller ? LABELS.on : LABELS.off,
    color: WIDGET_COLORS.NEUTRAL,
  });
  return items;
}

function openingsComponent(openings) {
  if (openings.length === 0) {
    return { type: 'text', variant: 'caption', text: LABELS.noOpening };
  }
  return {
    type: 'card-list',
    display: 'list',
    items: openings.slice(0, MAX_LISTED_OPENINGS).map((opening) => ({
      title: opening.door || LABELS.door,
      subtitle: opening.user,
      date: opening.instant,
    })),
  };
}

function buttons(externalId, pairing) {
  const doorButtons = usableDoors(pairing)
    .slice(0, MAX_DOOR_BUTTONS)
    .map((door, index) => ({
      type: 'button',
      label: truncate(door.title, BUTTON_LABEL_MAX),
      icon: 'unlock',
      style: 'primary',
      action: {
        key: `${ACTIONS.OPEN_DOOR}_${index}`,
        params: { device: externalId, door: door.key },
        // Opening a door from a wall-mounted dashboard deserves a confirmation.
        confirm: true,
      },
    }));
  return [
    ...doorButtons,
    {
      type: 'button',
      label: LABELS.f1,
      icon: 'zap',
      style: 'secondary',
      action: { key: ACTIONS.PRESS_F1, params: { device: externalId } },
    },
  ];
}

export const WIDGETS = {
  [INTERCOM_WIDGET]: {
    async get(service, { settings }) {
      logger.debug(`onWidgetGet <- ${INTERCOM_WIDGET}`);
      if (!service.client) {
        return message(MESSAGES.notConfigured);
      }
      try {
        const externalId = await pickIntercom(service, settings);
        if (!externalId) {
          return message(LABELS.noIntercom);
        }
        const pairing = await service.getPairing(externalId);
        const status = await service.getStatus(externalId);
        return {
          // The content follows the polls: index.js nudges the widget after
          // every read, the TTL is only a safety net.
          ttl_seconds: 300,
          components: [
            { type: 'text', variant: 'heading', text: truncate(pairing.name, 40) },
            openingsComponent(status.openings),
            { type: 'status', items: statusItems(status) },
            ...buttons(externalId, pairing),
          ],
        };
      } catch (err) {
        logger.error(`Widget ${INTERCOM_WIDGET} failed: ${err.message}`);
        return message(MESSAGES.unreachable);
      }
    },

    // `params` are the ones declared in the content above, never user input.
    async action(service, { actionKey, params }) {
      logger.info(`onWidgetAction <- ${INTERCOM_WIDGET}.${actionKey}`);
      if (actionKey.startsWith(`${ACTIONS.OPEN_DOOR}_`)) {
        const { door } = await service.openDoor(params.device, params.door);
        return TOASTS.opened(door.title);
      }
      if (actionKey === ACTIONS.PRESS_F1) {
        await service.pressF1(params.device);
        return TOASTS.f1;
      }
      // Throwing acks the action as failed: the message reaches the user.
      throw new Error(`Unknown widget action: ${actionKey}`);
    },
  },
};

/**
 * Freshness nudge: ask the core to re-pull every widget NOW instead of
 * waiting for the content TTL (rate-limited core-side to 1 per 10 s per
 * widget, dropped silently while disconnected).
 */
export function refreshWidgets(gladys) {
  for (const key of Object.keys(WIDGETS)) {
    gladys.requestWidgetRefresh(key);
  }
}
