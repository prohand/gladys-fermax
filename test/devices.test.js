import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { buildDiscoveredDevices, createPoller } from '../src/devices/index.js';
import {
  FEATURE,
  buildIntercomStates,
  doorFeatureKey,
  findDoor,
  intercomIds,
  resolveFeature,
} from '../src/devices/intercom.js';
import { parsePairing } from '../src/fermax.js';
import { RAW_PAIRINGS } from './helpers.js';

const gladys = createFakeGladys();
const pairings = RAW_PAIRINGS.map(parsePairing);
const [home, office] = pairings;

test('one device per pairing, keyed by the Fermax device id', () => {
  const devices = buildDiscoveredDevices(gladys, pairings);
  assert.deepEqual(
    devices.map((device) => [device.name, device.external_id]),
    [
      ['Home', 'ext:test-integration:intercom:dev1'],
      ['Office', 'ext:test-integration:intercom:unit2'],
    ],
  );
});

test('Gladys accepts the discovery payload', async () => {
  // The SDK fake checks the payload like the host API does: external_id
  // prefix, known category/type/unit, poll_frequency, feature columns.
  const fresh = createFakeGladys();
  await fresh.publishDiscoveredDevices(buildDiscoveredDevices(fresh, pairings));
  assert.equal(fresh.fake.discoveredDevices.length, 2);
});

test('every feature carries the columns Gladys needs to create it', () => {
  for (const device of buildDiscoveredDevices(gladys, pairings)) {
    for (const feature of device.features) {
      const where = `${device.name} / ${feature.name ?? feature.external_id}`;
      assert.ok(typeof feature.name === 'string' && feature.name.length > 0, `${where}: name`);
      assert.ok(Number.isFinite(feature.min), `${where}: min must be a finite number`);
      assert.ok(Number.isFinite(feature.max), `${where}: max must be a finite number`);
      assert.ok(feature.min <= feature.max, `${where}: min must not exceed max`);
      assert.equal(typeof feature.read_only, 'boolean', `${where}: read_only`);
      assert.equal(typeof feature.has_feedback, 'boolean', `${where}: has_feedback`);
    }
  }
});

test('feature external_ids are unique and stable', () => {
  const [device] = buildDiscoveredDevices(gladys, [home]);
  const ids = device.features.map((feature) => feature.external_id);
  assert.equal(new Set(ids).size, ids.length);
  // External ids are forever: these exact strings are stored by Gladys.
  assert.deepEqual(ids, [
    'ext:test-integration:intercom:dev1:door-general',
    'ext:test-integration:intercom:dev1:door-zero',
    'ext:test-integration:intercom:dev1:f1',
    'ext:test-integration:intercom:dev1:photocaller',
    'ext:test-integration:intercom:dev1:connection',
    'ext:test-integration:intercom:dev1:wifi-signal',
    'ext:test-integration:intercom:dev1:last-opening',
  ]);
});

test('the doors and F1 are push buttons, the visitor photo a switch', () => {
  const [device] = buildDiscoveredDevices(gladys, [home]);
  const byKey = (key) => device.features.find((f) => f.external_id.endsWith(`:${key}`));
  for (const key of ['door-general', FEATURE.F1]) {
    assert.equal(byKey(key).category, DEVICE_FEATURE_CATEGORIES.BUTTON);
    assert.equal(byKey(key).type, DEVICE_FEATURE_TYPES.BUTTON.PUSH);
    assert.equal(byKey(key).read_only, false);
  }
  assert.equal(byKey(FEATURE.PHOTOCALLER).category, DEVICE_FEATURE_CATEGORIES.SWITCH);
  assert.equal(byKey(FEATURE.PHOTOCALLER).read_only, false);
  assert.equal(byKey(FEATURE.WIFI_SIGNAL).category, DEVICE_FEATURE_CATEGORIES.SIGNAL);
  assert.equal(byKey(FEATURE.CONNECTION).type, DEVICE_FEATURE_TYPES.TEXT.TEXT);
});

test('hidden doors get no button', () => {
  const [device] = buildDiscoveredDevices(gladys, [home]);
  assert.ok(!device.features.some((f) => f.external_id.endsWith(':door-one')));
});

test('the intercoms are polled once a minute', () => {
  for (const device of buildDiscoveredDevices(gladys, pairings)) {
    assert.equal(device.should_poll, true);
    assert.equal(device.poll_frequency, DEVICE_POLL_FREQUENCIES.EVERY_MINUTES);
  }
});

test('door feature keys never collide on a minus sign', () => {
  assert.equal(doorFeatureKey({ key: 'GENERAL' }), 'door-general');
  assert.equal(doorFeatureKey({ key: 'panel9_0_-1_0' }), 'door-panel9-0-n1-0');
  assert.notEqual(doorFeatureKey({ key: 'p_0_-1_0' }), doorFeatureKey({ key: 'p_0_1_0' }));
});

test('resolveFeature maps a feature back to what it controls', () => {
  const ids = intercomIds(gladys, 'dev1');
  assert.deepEqual(resolveFeature(gladys, home, ids.feature(FEATURE.F1)), { kind: 'f1' });
  assert.deepEqual(resolveFeature(gladys, home, ids.feature(FEATURE.PHOTOCALLER)), {
    kind: 'photocaller',
  });
  const door = resolveFeature(gladys, home, ids.feature('door-zero'));
  assert.equal(door.kind, 'door');
  assert.equal(door.door.title, 'Garage');
  assert.equal(resolveFeature(gladys, home, ids.feature(FEATURE.CONNECTION)), null);
  assert.equal(resolveFeature(gladys, home, ids.feature('door-nope')), null);
  assert.equal(resolveFeature(gladys, home, intercomIds(gladys, 'other').feature('f1')), null);
});

test('findDoor accepts a key or a title, and defaults to the first usable door', () => {
  assert.equal(findDoor(home, '').key, 'GENERAL');
  assert.equal(findDoor(home, undefined).key, 'GENERAL');
  assert.equal(findDoor(home, 'garage').key, 'ZERO');
  assert.equal(findDoor(home, 'ZERO').key, 'ZERO');
  assert.equal(findDoor(home, 'hidden').key, 'ONE');
  assert.equal(findDoor(home, 'cellar'), null);
  assert.equal(findDoor(office, '').title, 'Lobby');
});

test('buildIntercomStates publishes what the cloud reported', async () => {
  const fresh = createFakeGladys();
  const states = buildIntercomStates(fresh, home, {
    info: { connectionState: 'Connected', photocaller: false, wirelessSignal: 3 },
    lastOpening: { instant: '2024-01-01T10:00:00Z', door: 'Portal', user: 'john@example.com' },
  });
  await fresh.publishStates(states);
  const ids = intercomIds(fresh, 'dev1');
  assert.equal(fresh.fake.lastState(ids.feature(FEATURE.WIFI_SIGNAL)), 3);
  assert.equal(fresh.fake.lastState(ids.feature(FEATURE.PHOTOCALLER)), 0);
  assert.deepEqual(
    states.find((s) => s.device_feature_external_id === ids.feature(FEATURE.LAST_OPENING)).text,
    '2024-01-01T10:00:00Z · Portal · john@example.com',
  );
});

test('the poller reads a device at the refresh interval of the config', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const pollDevice = createPoller();
  let reads = 0;
  const read = async () => {
    reads += 1;
  };
  assert.equal(await pollDevice('a', 300, read), true, 'the first poll reads');
  for (let minute = 1; minute < 5; minute += 1) {
    t.mock.timers.tick(DEVICE_POLL_FREQUENCIES.EVERY_MINUTES);
    assert.equal(await pollDevice('a', 300, read), false, `skipped at ${minute} min`);
  }
  // Gladys' tick may land a little early: the read is still due.
  t.mock.timers.tick(DEVICE_POLL_FREQUENCIES.EVERY_MINUTES - 50);
  assert.equal(await pollDevice('a', 300, read), true, 'read again at 5 min');
  assert.equal(reads, 2);
});

test('the poller retries a failed read at the next poll', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const pollDevice = createPoller();
  await assert.rejects(
    pollDevice('a', 300, async () => {
      throw new Error('network down');
    }),
    /network down/,
  );
  t.mock.timers.tick(DEVICE_POLL_FREQUENCIES.EVERY_MINUTES);
  assert.equal(await pollDevice('a', 300, async () => {}), true, 'not delayed by the failure');
});
