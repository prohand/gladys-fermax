// -----------------------------------------------------------------------------
// Device type: FERMAX INTERCOM
//
// One Gladys device per intercom paired to the Fermax Blue account (a
// "pairing" in the Fermax API), keyed by the Fermax `deviceId`, which never
// changes for a given monitor. Its features:
//   - one push button per door the app shows (open the door);
//   - the F1 auxiliary button;
//   - the automatic visitor photo (photocaller), a switch;
//   - the cloud connection state and the Wi-Fi signal, read-only;
//   - the last door opening, read-only text.
//
// This module is pure: it builds payloads and maps feature ids back to what
// they control. The calls to the Fermax cloud live in src/service.js.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';
import { usableDoors } from '../fermax.js';

export const DEVICE_TYPE = 'intercom';

// Feature keys: part of the external ids, so never renamed.
export const FEATURE = {
  CONNECTION: 'connection',
  WIFI_SIGNAL: 'wifi-signal',
  PHOTOCALLER: 'photocaller',
  F1: 'f1',
  LAST_OPENING: 'last-opening',
};
const DOOR_PREFIX = 'door-';

// Wi-Fi signal reported by the monitor, in bars.
const WIFI_SIGNAL_MAX = 5;

/** External ids of one intercom. */
export function intercomIds(gladys, deviceId) {
  return gladys.externalIds(DEVICE_TYPE, deviceId);
}

/**
 * Feature key of a door. Door keys are Fermax identifiers (`GENERAL`, `ZERO`,
 * `<panel>_0_-1_0`...): lowercased, the minus sign spelled `n` so that
 * `0_-1_0` and `0_1_0` never collide, any other character turned into `-`.
 */
export function doorFeatureKey(door) {
  const slug = door.key
    .toLowerCase()
    .replace(/-/g, 'n')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${DOOR_PREFIX}${slug}`;
}

function feature(ids, key, fields) {
  return {
    external_id: ids.feature(key),
    keep_history: true,
    ...fields,
  };
}

/** The discovery payload of one intercom. */
export function buildIntercomDevice(gladys, pairing) {
  const ids = intercomIds(gladys, pairing.deviceId);
  const doorFeatures = usableDoors(pairing).map((door) =>
    feature(ids, doorFeatureKey(door), {
      name: `Open ${door.title}`,
      category: DEVICE_FEATURE_CATEGORIES.BUTTON,
      type: DEVICE_FEATURE_TYPES.BUTTON.PUSH,
      min: 0,
      max: 1,
      read_only: false,
      has_feedback: false,
      keep_history: false,
    }),
  );
  return {
    name: pairing.name,
    external_id: ids.device,
    // The state is read from the cloud: polled at the interval of the config.
    should_poll: true,
    poll_frequency: DEVICE_POLL_FREQUENCIES.EVERY_MINUTES,
    features: [
      ...doorFeatures,
      feature(ids, FEATURE.F1, {
        name: 'F1 button',
        category: DEVICE_FEATURE_CATEGORIES.BUTTON,
        type: DEVICE_FEATURE_TYPES.BUTTON.PUSH,
        min: 0,
        max: 1,
        read_only: false,
        has_feedback: false,
        keep_history: false,
      }),
      feature(ids, FEATURE.PHOTOCALLER, {
        name: 'Visitor photo',
        category: DEVICE_FEATURE_CATEGORIES.SWITCH,
        type: DEVICE_FEATURE_TYPES.SWITCH.BINARY,
        min: 0,
        max: 1,
        read_only: false,
        has_feedback: true,
      }),
      feature(ids, FEATURE.CONNECTION, {
        name: 'Connection',
        category: DEVICE_FEATURE_CATEGORIES.TEXT,
        type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
        min: 0,
        max: 0,
        read_only: true,
        has_feedback: false,
      }),
      feature(ids, FEATURE.WIFI_SIGNAL, {
        name: 'Wi-Fi signal',
        category: DEVICE_FEATURE_CATEGORIES.SIGNAL,
        type: DEVICE_FEATURE_TYPES.SIGNAL.QUALITY,
        min: 0,
        max: WIFI_SIGNAL_MAX,
        read_only: true,
        has_feedback: false,
      }),
      feature(ids, FEATURE.LAST_OPENING, {
        name: 'Last door opening',
        category: DEVICE_FEATURE_CATEGORIES.TEXT,
        type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
        min: 0,
        max: 0,
        read_only: true,
        has_feedback: false,
      }),
    ],
  };
}

/** One line describing an opening: `2024-01-01T10:00:00Z · Portal · jane@example.com`. */
export function describeOpening(opening) {
  return [opening.instant, opening.door, opening.user].filter(Boolean).join(' · ');
}

/**
 * The states of one intercom, in the `publishChangedStates` format.
 * @param {object} gladys
 * @param {object} pairing
 * @param {{ info: object, lastOpening: object | null }} status
 */
export function buildIntercomStates(gladys, pairing, { info, lastOpening }) {
  const ids = intercomIds(gladys, pairing.deviceId);
  const states = [
    { device_feature_external_id: ids.feature(FEATURE.CONNECTION), text: info.connectionState },
    {
      device_feature_external_id: ids.feature(FEATURE.PHOTOCALLER),
      state: info.photocaller ? 1 : 0,
    },
  ];
  if (info.wirelessSignal !== null) {
    states.push({
      device_feature_external_id: ids.feature(FEATURE.WIFI_SIGNAL),
      state: info.wirelessSignal,
    });
  }
  if (lastOpening) {
    states.push({
      device_feature_external_id: ids.feature(FEATURE.LAST_OPENING),
      text: describeOpening(lastOpening),
    });
  }
  return states;
}

/**
 * What a controllable feature drives: `{ kind: 'door', door }`,
 * `{ kind: 'f1' }`, `{ kind: 'photocaller' }`, or null.
 */
export function resolveFeature(gladys, pairing, featureExternalId) {
  const ids = intercomIds(gladys, pairing.deviceId);
  const prefix = `${ids.device}:`;
  if (!featureExternalId.startsWith(prefix)) {
    return null;
  }
  const key = featureExternalId.slice(prefix.length);
  if (key === FEATURE.F1) {
    return { kind: 'f1' };
  }
  if (key === FEATURE.PHOTOCALLER) {
    return { kind: 'photocaller' };
  }
  if (key.startsWith(DOOR_PREFIX)) {
    const door = pairing.doors.find((candidate) => doorFeatureKey(candidate) === key);
    return door ? { kind: 'door', door } : null;
  }
  return null;
}

/**
 * Find a door from what a user typed in a scene or chose in a widget: its
 * Fermax key or its title (case-insensitive). Empty → the first usable door.
 */
export function findDoor(pairing, reference) {
  const doors = usableDoors(pairing);
  const wanted = String(reference ?? '')
    .trim()
    .toLowerCase();
  if (wanted === '') {
    return doors[0] ?? null;
  }
  return (
    pairing.doors.find(
      (door) => door.key.toLowerCase() === wanted || door.title.toLowerCase() === wanted,
    ) ?? null
  );
}
