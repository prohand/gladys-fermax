// End-to-end tests of the integration: the real handlers (src/app.js) on the
// SDK's fake Gladys, with a fake Fermax client in place of the cloud.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEVICE_POLL_FREQUENCIES } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../src/app.js';
import { FEATURE, intercomIds } from '../src/devices/intercom.js';
import { FermaxApiError, FermaxAuthError } from '../src/fermax.js';
import { MESSAGES, TRIGGERS } from '../src/service.js';
import { CONFIG, createFakeFermax, opening } from './helpers.js';

async function setup({ config = CONFIG, fermax = createFakeFermax() } = {}) {
  const gladys = createFakeGladys({ config });
  const clients = [];
  const service = registerHandlers(gladys, {
    createClient: (cfg) => {
      clients.push(cfg);
      return fermax;
    },
  });
  await gladys.connect();
  const home = intercomIds(gladys, 'dev1');
  const homeDevice = gladys.fake.discoveredDevices.find((d) => d.external_id === home.device);
  return { gladys, service, fermax, clients, home, homeDevice };
}

const feature = (device, key) => device.features.find((f) => f.external_id.endsWith(`:${key}`));

test('on connection, the intercoms of the account are published', async () => {
  const { gladys } = await setup();
  assert.deepEqual(
    gladys.fake.discoveredDevices.map((device) => device.name),
    ['Home', 'Office'],
  );
  assert.deepEqual(gladys.fake.connectionStatus, { connected: true });
});

test('without credentials, nothing is published and the user is told why', async () => {
  const { gladys, clients } = await setup({ config: { username: 'jane@example.com' } });
  assert.deepEqual(gladys.fake.discoveredDevices, []);
  assert.equal(clients.length, 0, 'no client without credentials');
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.deepEqual(gladys.fake.connectionStatus.message, MESSAGES.notConfigured);
});

test('refused credentials are reported in the Configuration screen', async () => {
  const fermax = createFakeFermax();
  fermax.failWith = new FermaxAuthError('refused');
  const { gladys } = await setup({ fermax });
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.deepEqual(gladys.fake.connectionStatus.message, MESSAGES.authFailed);
});

test('a poll publishes the state of the intercom', async () => {
  const { gladys, fermax, home, homeDevice } = await setup();
  fermax.openings.dev1 = [opening('2024-01-01T10:00:00Z')];
  assert.deepEqual(await gladys.fake.poll(homeDevice), { success: true });
  assert.equal(gladys.fake.lastState(home.feature(FEATURE.WIFI_SIGNAL)), 4);
  assert.equal(gladys.fake.lastState(home.feature(FEATURE.PHOTOCALLER)), 1);
  const texts = gladys.fake.states
    .filter((s) => s.text !== undefined)
    .map((s) => [s.device_feature_external_id, s.text]);
  assert.deepEqual(texts, [
    [home.feature(FEATURE.CONNECTION), 'Connected'],
    [home.feature(FEATURE.LAST_OPENING), '2024-01-01T10:00:00Z · Portal · john@example.com'],
  ]);
  assert.ok(gladys.fake.widgetRefreshes.includes('intercom'), 'the widget follows the read');
});

test('the polls follow the refresh interval of the config', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const { gladys, fermax, homeDevice } = await setup();
  await gladys.fake.poll(homeDevice);
  t.mock.timers.tick(DEVICE_POLL_FREQUENCIES.EVERY_MINUTES);
  await gladys.fake.poll(homeDevice);
  const reads = fermax.calls.filter(([name]) => name === 'getDeviceInfo').length;
  assert.equal(reads, 1, 'the second poll, one minute later, is skipped (300 s interval)');
});

test('a failed poll is acked as failed and reported', async () => {
  const { gladys, fermax, homeDevice } = await setup();
  fermax.failWith = new FermaxApiError('down', 503);
  const ack = await gladys.fake.poll(homeDevice);
  assert.equal(ack.success, false);
  assert.deepEqual(gladys.fake.connectionStatus.message, MESSAGES.unreachable);
});

test('the first read is a baseline: the existing history fires nothing', async () => {
  const { gladys, service, fermax, home } = await setup();
  fermax.openings.dev1 = [opening('2024-01-01T10:00:00Z')];
  await service.refresh(home.device);
  assert.deepEqual(gladys.fake.sceneEvents, []);
});

test('a new opening in the history fires door_opened with its details', async () => {
  const { gladys, service, fermax, home } = await setup();
  fermax.openings.dev1 = [opening('2024-01-01T10:00:00Z')];
  await service.refresh(home.device);
  fermax.openings.dev1 = [
    opening('2024-01-01T12:00:00Z', { door: 'Garage' }),
    opening('2024-01-01T11:00:00Z'),
    opening('2024-01-01T10:00:00Z'),
  ];
  await service.refresh(home.device);
  assert.deepEqual(gladys.fake.sceneEvents, [
    {
      key: TRIGGERS.DOOR_OPENED,
      data: {
        device: home.device,
        door: 'Portal',
        opened_by: 'john@example.com',
        opened_at: '2024-01-01T11:00:00Z',
      },
    },
    {
      key: TRIGGERS.DOOR_OPENED,
      data: {
        device: home.device,
        door: 'Garage',
        opened_by: 'john@example.com',
        opened_at: '2024-01-01T12:00:00Z',
      },
    },
  ]);
  // Read again: nothing new, nothing fired.
  await service.refresh(home.device);
  assert.equal(gladys.fake.sceneEvents.length, 2);
});

test('an opening asked by Gladys is not reported back as door_opened', async () => {
  const { gladys, service, fermax, home, homeDevice } = await setup();
  await service.refresh(home.device);
  await gladys.fake.setValue(homeDevice, feature(homeDevice, 'door-general'), 1);
  const now = new Date().toISOString();
  fermax.openings.dev1 = [
    // The integration's own opening, under the account e-mail.
    opening(now, { id: 'self', user: 'Jane@Example.com' }),
    // Someone else, at the same time: reported.
    opening(now, { id: 'other', user: 'john@example.com' }),
  ];
  await service.refresh(home.device);
  assert.deepEqual(
    gladys.fake.sceneEvents.map((event) => event.data.opened_by),
    ['john@example.com'],
  );
});

test('a connection change fires connection_changed, the first read does not', async () => {
  const { gladys, service, fermax, home } = await setup();
  await service.refresh(home.device);
  assert.deepEqual(gladys.fake.sceneEvents, []);
  fermax.info.dev1.connectionState = 'Disconnected';
  await service.refresh(home.device);
  fermax.info.dev1.connectionState = 'Connected';
  await service.refresh(home.device);
  assert.deepEqual(gladys.fake.sceneEvents, [
    { key: TRIGGERS.CONNECTION_CHANGED, data: { device: home.device, state: 'disconnected' } },
    { key: TRIGGERS.CONNECTION_CHANGED, data: { device: home.device, state: 'connected' } },
  ]);
});

test('a reconnection to Gladys keeps the baselines of the same account', async () => {
  const { gladys, service, fermax, home, clients } = await setup();
  await service.refresh(home.device);
  await gladys.disconnect();
  await gladys.connect();
  assert.equal(clients.length, 1, 'the session is kept');
  fermax.openings.dev1 = [opening('2030-01-01T10:00:00Z')];
  await service.refresh(home.device);
  assert.equal(gladys.fake.sceneEvents.length, 1, 'the opening made meanwhile is reported');
});

test('a new account in the config starts over', async () => {
  const { gladys, clients } = await setup();
  await gladys.fake.configUpdated({ ...CONFIG, username: 'other@example.com' });
  assert.equal(clients.length, 2);
  assert.equal(clients[1].username, 'other@example.com');
  assert.equal(gladys.fake.discoveredDevices.length, 2);
});

test('the door buttons open their door, a released button does nothing', async () => {
  const { gladys, fermax, homeDevice } = await setup();
  assert.deepEqual(await gladys.fake.setValue(homeDevice, feature(homeDevice, 'door-zero'), 1), {
    success: true,
  });
  await gladys.fake.setValue(homeDevice, feature(homeDevice, 'door-zero'), 0);
  assert.deepEqual(
    fermax.calls.filter(([name]) => name === 'openDoor'),
    [['openDoor', 'dev1', 'ZERO']],
  );
});

test('the F1 button and the visitor photo switch reach the intercom', async () => {
  const { gladys, fermax, home, homeDevice } = await setup();
  await gladys.fake.setValue(homeDevice, feature(homeDevice, FEATURE.F1), 1);
  await gladys.fake.setValue(homeDevice, feature(homeDevice, FEATURE.PHOTOCALLER), 0);
  assert.deepEqual(
    fermax.calls.filter(([name]) => name === 'pressF1' || name === 'setPhotoCaller'),
    [
      ['pressF1', 'dev1'],
      ['setPhotoCaller', 'dev1', false],
    ],
  );
  assert.equal(gladys.fake.lastState(home.feature(FEATURE.PHOTOCALLER)), 0);
});

test('a read-only feature refuses a command', async () => {
  const { gladys, homeDevice } = await setup();
  const ack = await gladys.fake.setValue(homeDevice, feature(homeDevice, FEATURE.CONNECTION), 1);
  assert.equal(ack.success, false);
});

test('an intercom paired after startup is found on first use', async () => {
  const { gladys, service, fermax } = await setup();
  fermax.pairings.push({ deviceId: 'new3', name: 'Cottage', master: true, doors: [] });
  fermax.info.new3 = { connectionState: 'Connected', photocaller: false, wirelessSignal: 2 };
  const status = await service.refresh(intercomIds(gladys, 'new3').device);
  assert.equal(status.info.connected, true);
});

test('the test_connection action lists the intercoms found', async () => {
  const { gladys } = await setup();
  const ack = await gladys.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.en, /2 intercom\(s\) found \(Home, Office\)/);
  for (const lang of ['fr', 'de', 'es']) {
    assert.ok(ack.data.message[lang], `message in ${lang}`);
  }
});

test('the test_connection action explains a refusal', async () => {
  const { gladys, fermax } = await setup();
  fermax.failWith = new FermaxAuthError('refused');
  const ack = await gladys.fake.action('test_connection', {});
  assert.deepEqual(ack.data.message, MESSAGES.authFailed);
});

test('a scan request discovers the intercoms again', async () => {
  const { gladys, fermax } = await setup();
  fermax.pairings.pop();
  await gladys.fake.scanRequest();
  assert.deepEqual(
    gladys.fake.discoveredDevices.map((device) => device.name),
    ['Home'],
  );
});
