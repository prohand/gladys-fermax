// Test doubles of the Fermax cloud. Tests never touch the network: the
// FermaxClient is tested against a fake `fetch`, everything above it against
// a fake client with the same methods.

import { parsePairing } from '../src/fermax.js';

export const CONFIG = {
  username: 'jane@example.com',
  password: 'secret',
  auth_basic: 'client:secret',
};

// Raw pairings, as /pairing/api/v4/pairings/me returns them.
export const RAW_PAIRINGS = [
  {
    deviceId: 'dev1',
    tag: 'Home',
    master: true,
    accessDoorMap: {
      GENERAL: {
        title: 'Portal',
        accessId: { block: 100, subblock: -1, number: 0 },
        visible: true,
      },
      ZERO: { title: 'Garage', accessId: { block: 200, subblock: -1, number: 0 }, visible: true },
      ONE: { title: 'Hidden', accessId: { block: 300, subblock: -1, number: 0 }, visible: false },
    },
  },
  {
    deviceId: 'unit2',
    tag: 'Office',
    accessDoorMap: {},
    panelAccessDoors: [
      {
        deviceId: 'panel9',
        title: 'Lobby',
        isVisible: true,
        doorId: { block: 0, subblock: -1, number: 0 },
      },
    ],
  },
];

export const DEVICE_INFO = {
  deviceId: 'dev1',
  connectionState: 'Connected',
  status: 'ACTIVATED',
  family: 'MONITOR',
  type: 'VEO-XL',
  subtype: 'WIFI',
  photocaller: true,
  wirelessSignal: 4,
};

export function opening(instant, overrides = {}) {
  return {
    id: `op-${instant}`,
    instant,
    user: 'john@example.com',
    door: 'Portal',
    guest: null,
    ...overrides,
  };
}

/**
 * A fake FermaxClient: same methods, in-memory answers, every call recorded
 * in `calls`. Set `failWith` to make every call throw.
 */
export function createFakeFermax({ pairings = RAW_PAIRINGS } = {}) {
  const fake = {
    calls: [],
    failWith: null,
    pairings: pairings.map(parsePairing),
    info: {
      dev1: { ...DEVICE_INFO },
      unit2: { ...DEVICE_INFO, deviceId: 'unit2', connectionState: 'Disconnected' },
    },
    // Newest first, like parseOpeningHistory.
    openings: { dev1: [], unit2: [] },
    record(name, ...args) {
      fake.calls.push([name, ...args]);
      if (fake.failWith) {
        throw fake.failWith;
      }
    },
    async getPairings() {
      fake.record('getPairings');
      return fake.pairings;
    },
    async getDeviceInfo(deviceId) {
      fake.record('getDeviceInfo', deviceId);
      const info = fake.info[deviceId];
      return {
        connectionState: info.connectionState,
        connected: info.connectionState === 'Connected',
        status: info.status,
        family: info.family,
        type: info.type,
        subtype: info.subtype,
        photocaller: info.photocaller,
        wirelessSignal: info.wirelessSignal ?? null,
      };
    },
    async getOpeningHistory(deviceId, options) {
      fake.record('getOpeningHistory', deviceId, options);
      return fake.openings[deviceId] ?? [];
    },
    async openDoor(deviceId, door) {
      fake.record('openDoor', deviceId, door.key);
    },
    async pressF1(deviceId) {
      fake.record('pressF1', deviceId);
    },
    async callGuard(deviceId) {
      fake.record('callGuard', deviceId);
    },
    async setPhotoCaller(deviceId, enabled) {
      fake.record('setPhotoCaller', deviceId, enabled);
      fake.info[deviceId].photocaller = enabled;
    },
  };
  return fake;
}

/**
 * A fake `fetch` answering from a route table: `'METHOD /path'` → a
 * function `(url, init) => { status, body }` or an object `{ status, body }`.
 * Every request is recorded in `fetch.requests`.
 */
export function createFakeFetch(routes) {
  const requests = [];
  async function fetch(url, init = {}) {
    const parsed = new URL(url);
    const key = `${init.method ?? 'GET'} ${parsed.origin}${parsed.pathname}`;
    const shortKey = `${init.method ?? 'GET'} ${parsed.pathname}`;
    requests.push({
      url: parsed,
      method: init.method ?? 'GET',
      headers: init.headers,
      body: init.body,
    });
    const route = routes[key] ?? routes[shortKey];
    if (!route) {
      return response({ status: 404, body: { error: 'not found' } });
    }
    return response(typeof route === 'function' ? route(parsed, init, requests) : route);
  }
  fetch.requests = requests;
  return fetch;
}

function response({ status = 200, body }) {
  const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  return {
    status,
    ok: status >= 200 && status < 300,
    async json() {
      return JSON.parse(text);
    },
    async text() {
      return text;
    },
  };
}
