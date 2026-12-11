import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_AUTH_URL,
  DEFAULT_BASE_URL,
  FermaxApiError,
  FermaxAuthError,
  FermaxClient,
  buildBasicHeader,
  parseOpeningHistory,
  parsePairing,
  usableDoors,
} from '../src/fermax.js';
import { DEVICE_INFO, RAW_PAIRINGS, createFakeFetch } from './helpers.js';

const TOKEN = { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600 };

function client(routes, options = {}) {
  const fetch = createFakeFetch({ [`POST ${DEFAULT_AUTH_URL}`]: { body: TOKEN }, ...routes });
  return {
    fetch,
    client: new FermaxClient({
      username: 'jane@example.com',
      password: 'p@ss word',
      authBasic: 'Basic Y2xpZW50OnNlY3JldA==',
      fetch,
      ...options,
    }),
  };
}

test('buildBasicHeader accepts the header, its base64 value or client_id:client_secret', () => {
  assert.equal(buildBasicHeader('Basic abc='), 'Basic abc=');
  assert.equal(buildBasicHeader('  basic abc=  '), 'Basic abc=');
  assert.equal(buildBasicHeader('abc='), 'Basic abc=');
  assert.equal(buildBasicHeader('client:secret'), `Basic ${btoa('client:secret')}`);
  assert.equal(buildBasicHeader(''), '');
  assert.equal(buildBasicHeader(undefined), '');
});

test('parsePairing reads the Wi-Fi doors and the panel doors', () => {
  const home = parsePairing(RAW_PAIRINGS[0]);
  assert.equal(home.deviceId, 'dev1');
  assert.equal(home.name, 'Home');
  assert.equal(home.master, true);
  assert.deepEqual(
    home.doors.map((door) => [door.key, door.title, door.visible, door.panelId]),
    [
      ['GENERAL', 'Portal', true, null],
      ['ZERO', 'Garage', true, null],
      ['ONE', 'Hidden', false, null],
    ],
  );
  const office = parsePairing(RAW_PAIRINGS[1]);
  assert.equal(office.master, false);
  assert.deepEqual(office.doors, [
    {
      key: 'panel9_0_-1_0',
      title: 'Lobby',
      accessId: { block: 0, subblock: -1, number: 0 },
      panelId: 'panel9',
      visible: true,
    },
  ]);
});

test('a pairing without a tag is named after its device id', () => {
  assert.equal(parsePairing({ deviceId: 'abc' }).name, 'Fermax abc');
});

test('usableDoors keeps the visible doors, or all of them when none is flagged', () => {
  assert.deepEqual(
    usableDoors(parsePairing(RAW_PAIRINGS[0])).map((door) => door.key),
    ['GENERAL', 'ZERO'],
  );
  const hidden = parsePairing({
    deviceId: 'x',
    accessDoorMap: { A: { title: 'A', accessId: { block: 1, subblock: 0, number: 0 } } },
  });
  assert.deepEqual(
    usableDoors(hidden).map((door) => door.key),
    ['A'],
  );
});

test('parseOpeningHistory sorts the openings newest first', () => {
  const history = parseOpeningHistory({
    openDoorRegistry: [
      { id: 'a', instant: '2024-01-01T10:00:00Z', email: 'a@x.com', accessName: 'G' },
      { id: 'b', instant: '2024-01-01T11:00:00Z', email: 'b@x.com', accessType: 'GENERAL' },
      { id: 'c' },
    ],
  });
  assert.deepEqual(
    history.map((entry) => [entry.id, entry.user, entry.door]),
    [
      ['b', 'b@x.com', 'GENERAL'],
      ['a', 'a@x.com', 'G'],
    ],
  );
  assert.deepEqual(parseOpeningHistory(null), []);
});

test('the client logs in with the password grant and the app headers', async () => {
  const { client: fermax, fetch } = client({
    'GET /pairing/api/v4/pairings/me': { body: RAW_PAIRINGS },
  });
  const pairings = await fermax.getPairings();
  assert.equal(pairings.length, 2);

  const [login, call] = fetch.requests;
  assert.equal(login.url.href, DEFAULT_AUTH_URL);
  assert.equal(login.headers.Authorization, 'Basic Y2xpZW50OnNlY3JldA==');
  const form = new URLSearchParams(login.body);
  assert.equal(form.get('grant_type'), 'password');
  assert.equal(form.get('username'), 'jane@example.com');
  assert.equal(form.get('password'), 'p@ss word');

  assert.equal(call.url.origin, DEFAULT_BASE_URL);
  assert.equal(call.headers.Authorization, 'Bearer access-1');
  assert.ok(call.headers['app-version'], 'the API expects the app headers');
});

test('the token is reused until it expires, then refreshed', async () => {
  let now = 0;
  let logins = 0;
  const { client: fermax, fetch } = client(
    {
      [`POST ${DEFAULT_AUTH_URL}`]: (url, init) => {
        logins += 1;
        const grant = new URLSearchParams(init.body).get('grant_type');
        return { body: { ...TOKEN, access_token: `${grant}-${logins}` } };
      },
      'GET /deviceaction/api/v1/device/dev1': { body: DEVICE_INFO },
    },
    { now: () => now },
  );
  await fermax.getDeviceInfo('dev1');
  await fermax.getDeviceInfo('dev1');
  assert.equal(logins, 1);
  now = 3600 * 1000;
  await fermax.getDeviceInfo('dev1');
  assert.equal(logins, 2);
  assert.equal(fetch.requests.at(-1).headers.Authorization, 'Bearer refresh_token-2');
});

test('a refused refresh token falls back to the password', async () => {
  const grants = [];
  const { client: fermax } = client({
    [`POST ${DEFAULT_AUTH_URL}`]: (url, init) => {
      const grant = new URLSearchParams(init.body).get('grant_type');
      grants.push(grant);
      return grant === 'refresh_token'
        ? { status: 400, body: { error: 'invalid_grant' } }
        : { body: TOKEN };
    },
  });
  fermax.refreshToken = 'stale';
  await fermax.authenticate();
  assert.deepEqual(grants, ['refresh_token', 'password']);
});

test('concurrent calls share one login', async () => {
  let logins = 0;
  const { client: fermax } = client({
    [`POST ${DEFAULT_AUTH_URL}`]: () => {
      logins += 1;
      return { body: TOKEN };
    },
    'GET /deviceaction/api/v1/device/dev1': { body: DEVICE_INFO },
  });
  await Promise.all([fermax.getDeviceInfo('dev1'), fermax.getDeviceInfo('dev1')]);
  assert.equal(logins, 1);
});

test('wrong credentials raise a FermaxAuthError, a server failure a FermaxApiError', async () => {
  const refused = client({
    [`POST ${DEFAULT_AUTH_URL}`]: { status: 401, body: { error: 'unauthorized' } },
  }).client;
  await assert.rejects(refused.getPairings(), FermaxAuthError);

  const broken = client({ [`POST ${DEFAULT_AUTH_URL}`]: { status: 503, body: 'down' } }).client;
  await assert.rejects(broken.getPairings(), FermaxApiError);
});

test('missing credentials never reach the network', async () => {
  const { client: fermax, fetch } = client({}, { password: '' });
  await assert.rejects(fermax.getPairings(), FermaxAuthError);
  assert.equal(fetch.requests.length, 0);
});

test('a 401 renews the token once and retries', async () => {
  let calls = 0;
  const { client: fermax } = client({
    'GET /deviceaction/api/v1/device/dev1': () => {
      calls += 1;
      return calls === 1 ? { status: 401 } : { body: DEVICE_INFO };
    },
  });
  const info = await fermax.getDeviceInfo('dev1');
  assert.equal(info.connected, true);
  assert.equal(info.wirelessSignal, 4);
  assert.equal(info.photocaller, true);
  assert.equal(calls, 2);
});

test('an API error carries its HTTP status', async () => {
  const { client: fermax } = client({
    'POST /deviceaction/api/v1/device/dev1/f1': { status: 409 },
  });
  await assert.rejects(
    fermax.pressF1('dev1'),
    (err) => err instanceof FermaxApiError && err.status === 409,
  );
});

test('openDoor sends the access id to the intercom', async () => {
  const { client: fermax, fetch } = client({
    'POST /deviceaction/api/v1/device/dev1/directed-opendoor': { body: 'OK' },
  });
  const [home] = RAW_PAIRINGS.map(parsePairing);
  await fermax.openDoor('dev1', home.doors[0]);
  const request = fetch.requests.at(-1);
  assert.deepEqual(JSON.parse(request.body), { block: 100, subblock: -1, number: 0 });
  assert.equal(request.url.searchParams.get('unitId'), null);
});

test('openDoor addresses a panel door to the panel, on behalf of the unit', async () => {
  const { client: fermax, fetch } = client({
    'POST /deviceaction/api/v1/device/panel9/directed-opendoor': { body: '' },
  });
  const office = parsePairing(RAW_PAIRINGS[1]);
  await fermax.openDoor('unit2', office.doors[0]);
  assert.equal(fetch.requests.at(-1).url.searchParams.get('unitId'), 'unit2');
});

test('setPhotoCaller, callGuard and pressF1 reach their endpoints', async () => {
  const { client: fermax, fetch } = client({
    'PUT /deviceaction/api/v1/dev1/photocaller': { body: '' },
    'POST /deviceaction/api/v1/device/dev1/callguard': { body: '' },
    'POST /deviceaction/api/v1/device/dev1/f1': { body: '' },
  });
  await fermax.setPhotoCaller('dev1', false);
  assert.equal(fetch.requests.at(-1).url.searchParams.get('value'), 'false');
  await fermax.callGuard('dev1');
  await fermax.pressF1('dev1');
  assert.deepEqual(JSON.parse(fetch.requests.at(-1).body), { deviceID: 'dev1' });
});

test('a guest pairing names itself to read the opening history', async () => {
  const { client: fermax, fetch } = client({
    'GET /rexistro/api/v1/opendoorregistry': {
      body: { openDoorRegistry: [{ id: 'a', instant: '2024-01-01T10:00:00Z', email: 'x' }] },
    },
  });
  await fermax.getOpeningHistory('dev1', { master: false });
  const query = fetch.requests.at(-1).url.searchParams;
  assert.equal(query.get('deviceId'), 'dev1');
  assert.equal(query.get('guestEmail'), 'jane@example.com');
  await fermax.getOpeningHistory('dev1', { master: true });
  assert.equal(fetch.requests.at(-1).url.searchParams.get('guestEmail'), null);
});

test('a custom base URL is used without its trailing slash', async () => {
  const { client: fermax, fetch } = client(
    { 'GET /pairing/api/v4/pairings/me': { body: [] } },
    { baseUrl: 'https://blue.example.com/' },
  );
  await fermax.getPairings();
  assert.equal(fetch.requests.at(-1).url.origin, 'https://blue.example.com');
});
