import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../src/app.js';
import { intercomIds } from '../src/devices/intercom.js';
import { FermaxApiError } from '../src/fermax.js';
import { CONFIG, createFakeFermax, opening } from './helpers.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);

async function setup() {
  const fermax = createFakeFermax();
  const gladys = createFakeGladys({ config: CONFIG });
  const service = registerHandlers(gladys, { createClient: () => fermax });
  await gladys.connect();
  return { gladys, service, fermax, device: intercomIds(gladys, 'dev1').device };
}

function declaredOutputs(key) {
  return manifest.scene_actions.find((action) => action.key === key).outputs.map((o) => o.key);
}

function assertDeclared(key, outputs) {
  for (const output of Object.keys(outputs)) {
    assert.ok(declaredOutputs(key).includes(output), `${key}: output "${output}" is not declared`);
  }
}

test('open_door opens the main door when no door is given', async () => {
  const { gladys, fermax, device } = await setup();
  const ack = await gladys.fake.sceneAction('open_door', { device });
  assert.deepEqual(ack.data.outputs, { opened: true, door: 'Portal' });
  assertDeclared('open_door', ack.data.outputs);
  assert.deepEqual(fermax.calls.at(-1), ['openDoor', 'dev1', 'GENERAL']);
});

test('open_door finds a door by its name', async () => {
  const { gladys, fermax, device } = await setup();
  const ack = await gladys.fake.sceneAction('open_door', { device, door: 'Garage' });
  assert.deepEqual(ack.data.outputs, { opened: true, door: 'Garage' });
  assert.deepEqual(fermax.calls.at(-1), ['openDoor', 'dev1', 'ZERO']);
});

test('open_door fails on an unknown door, so the scene log says why', async () => {
  const { gladys, device } = await setup();
  const ack = await gladys.fake.sceneAction('open_door', { device, door: 'Cellar' });
  assert.equal(ack.success, false);
  assert.match(ack.error, /Unknown door "Cellar"/);
});

test('a cloud failure resolves opened: false, for the scene to gate on', async () => {
  const { gladys, fermax, device } = await setup();
  fermax.failWith = new FermaxApiError('down', 503);
  const ack = await gladys.fake.sceneAction('open_door', { device });
  assert.equal(ack.success, true);
  assert.equal(ack.data.outputs.opened, false);
});

test('an opening asked by a scene never fires door_opened (no loop)', async () => {
  const { gladys, service, fermax, device } = await setup();
  await service.refresh(device);
  await gladys.fake.sceneAction('open_door', { device });
  fermax.openings.dev1 = [opening(new Date().toISOString(), { user: CONFIG.username })];
  await service.refresh(device);
  assert.deepEqual(gladys.fake.sceneEvents, []);
});

test('press_f1 and call_guard reach the intercom', async () => {
  const { gladys, fermax, device } = await setup();
  const f1 = await gladys.fake.sceneAction('press_f1', { device });
  assert.deepEqual(f1.data.outputs, { pressed: true });
  assertDeclared('press_f1', f1.data.outputs);
  const guard = await gladys.fake.sceneAction('call_guard', { device });
  assert.deepEqual(guard.data.outputs, { called: true });
  assertDeclared('call_guard', guard.data.outputs);
  assert.deepEqual(fermax.calls.slice(-2), [
    ['pressF1', 'dev1'],
    ['callGuard', 'dev1'],
  ]);
});

test('refresh_status returns the connection, the signal and the last opening', async () => {
  const { gladys, fermax, device } = await setup();
  fermax.openings.dev1 = [opening('2024-01-01T10:00:00Z')];
  const ack = await gladys.fake.sceneAction('refresh_status', { device });
  assert.deepEqual(ack.data.outputs, {
    connected: true,
    wifi_signal: 4,
    last_opening_at: '2024-01-01T10:00:00Z',
    last_opened_by: 'john@example.com',
  });
  assertDeclared('refresh_status', ack.data.outputs);
});

test('refresh_status leaves out what the cloud did not give', async () => {
  const { gladys, fermax, device } = await setup();
  fermax.info.dev1.wirelessSignal = undefined;
  const ack = await gladys.fake.sceneAction('refresh_status', { device });
  assert.deepEqual(ack.data.outputs, { connected: true });
});

test('a scene action on an unknown intercom fails', async () => {
  const { gladys } = await setup();
  const ack = await gladys.fake.sceneAction('press_f1', {
    device: 'ext:test-integration:intercom:nope',
  });
  assert.equal(ack.success, false);
});

test('the triggers only carry the keys they declare', async () => {
  const { gladys, service, fermax, device } = await setup();
  await service.refresh(device);
  fermax.openings.dev1 = [opening('2030-01-01T10:00:00Z')];
  fermax.info.dev1.connectionState = 'Disconnected';
  await service.refresh(device);
  assert.equal(gladys.fake.sceneEvents.length, 2);
  for (const event of gladys.fake.sceneEvents) {
    const trigger = manifest.scene_triggers.find((t) => t.key === event.key);
    assert.ok(trigger, `trigger "${event.key}" is declared`);
    const declared = [...trigger.fields, ...trigger.variables].map((f) => f.key);
    for (const key of Object.keys(event.data)) {
      assert.ok(declared.includes(key), `${event.key}: "${key}" is declared`);
    }
  }
});
