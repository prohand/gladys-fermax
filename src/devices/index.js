// -----------------------------------------------------------------------------
// Device registry.
//
// The integration has a single device type, the Fermax intercom
// (src/devices/intercom.js), published once per intercom paired to the Fermax
// Blue account. This module builds the discovery payload and paces the polls.
// -----------------------------------------------------------------------------

import { DEVICE_POLL_FREQUENCIES } from '@gladysassistant/integration-sdk';
import { buildIntercomDevice } from './intercom.js';

/**
 * Build the discovery payload for Gladys: one device per pairing.
 * @param {object} gladys
 * @param {object[]} pairings normalized pairings (src/fermax.js parsePairing)
 */
export function buildDiscoveredDevices(gladys, pairings) {
  return pairings.map((pairing) => buildIntercomDevice(gladys, pairing));
}

// Gladys' poll ticks drift by a few milliseconds: a read due within the next
// half-minute runs now, so a 300 s interval does not slip to 360 s.
const POLL_TOLERANCE_MS = DEVICE_POLL_FREQUENCIES.EVERY_MINUTES / 2;

/**
 * Create the poll pacer: Gladys polls a device at most once a minute
 * (DEVICE_POLL_FREQUENCIES); the intercoms declare that minute, and the
 * slower interval of the config (`poll_frequency`, in seconds) is applied by
 * skipping the polls in between, so the user can change it at any time
 * without re-creating the devices.
 *
 * `pollDevice(externalId, intervalSeconds, read)` resolves `true` when `read`
 * ran, `false` when the poll was skipped. A read that throws is retried at
 * the next poll.
 */
export function createPoller() {
  const lastReads = new Map();
  return async function pollDevice(externalId, intervalSeconds, read) {
    const now = Date.now();
    const lastRead = lastReads.get(externalId);
    if (lastRead !== undefined && now - lastRead < intervalSeconds * 1000 - POLL_TOLERANCE_MS) {
      return false;
    }
    await read();
    lastReads.set(externalId, now);
    return true;
  };
}
