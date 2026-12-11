import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../src/app.js';
import { intercomIds } from '../src/devices/intercom.js';
import { FermaxApiError } from '../src/fermax.js';
import { MESSAGES } from '../src/service.js';
import { INTERCOM_WIDGET, refreshWidgets } from '../src/widgets.js';
import { CONFIG, createFakeFermax, opening } from './helpers.js';

async function setup(config = CONFIG) {
  const fermax = createFakeFermax();
  const gladys = createFakeGladys({ config });
  registerHandlers(gladys, { createClient: () => fermax });
  await gladys.connect();
  return { gladys, fermax };
}

async function content(gladys, settings = {}) {
  const ack = await gladys.fake.widgetGet(INTERCOM_WIDGET, { settings });
  assert.equal(ack.success, true);
  return ack.data.content;
}

test('the intercom content is rendered exactly as sent', async () => {
  const { gladys, fermax } = await setup();
  fermax.openings.dev1 = [opening('2024-01-01T11:00:00Z'), opening('2024-01-01T10:00:00Z')];
  const widget = await content(gladys);
  assert.deepEqual(validateWidgetContent(widget), []);
  const types = widget.components.map((c) => c.type);
  assert.deepEqual(types, ['text', 'card-list', 'status', 'button', 'button', 'button']);
  assert.equal(widget.components[0].text, 'Home', 'the first intercom by default');
  assert.deepEqual(
    widget.components[1].items.map((item) => item.date),
    ['2024-01-01T11:00:00Z', '2024-01-01T10:00:00Z'],
  );
});

test('the widget shows the intercom chosen in its settings', async () => {
  const { gladys } = await setup();
  const widget = await content(gladys, { device: intercomIds(gladys, 'unit2').device });
  assert.deepEqual(validateWidgetContent(widget), []);
  assert.equal(widget.components[0].text, 'Office');
  const status = widget.components.find((c) => c.type === 'status');
  assert.equal(status.items[0].color, 'danger', 'the Office intercom is disconnected');
  assert.ok(
    widget.components.some((c) => c.type === 'text' && c.variant === 'caption'),
    'no opening yet',
  );
});

test('every text of the widget exists in the four languages', async () => {
  const { gladys } = await setup();
  const widget = await content(gladys);
  const status = widget.components.find((c) => c.type === 'status');
  for (const item of status.items) {
    for (const lang of ['en', 'fr', 'de', 'es']) {
      assert.ok(item.label[lang], `${item.label.en} in ${lang}`);
    }
  }
});

test('the door buttons open their door and answer a short toast', async () => {
  const { gladys, fermax } = await setup();
  const widget = await content(gladys);
  const doorButtons = widget.components.filter(
    (c) => c.type === 'button' && c.action.key.startsWith('open_door'),
  );
  assert.equal(doorButtons.length, 2);
  assert.ok(
    doorButtons.every((b) => b.action.confirm === true),
    'opening a door is confirmed',
  );
  const garage = doorButtons[1];
  const ack = await gladys.fake.widgetAction(
    INTERCOM_WIDGET,
    garage.action.key,
    garage.action.params,
  );
  assert.equal(ack.success, true);
  assert.ok(ack.data.message.en.length <= 200);
  assert.match(ack.data.message.en, /Garage/);
  assert.deepEqual(fermax.calls.at(-1), ['openDoor', 'dev1', 'ZERO']);
});

test('the F1 button presses F1', async () => {
  const { gladys, fermax } = await setup();
  const widget = await content(gladys);
  const f1 = widget.components.find((c) => c.type === 'button' && c.action.key === 'press_f1');
  const ack = await gladys.fake.widgetAction(INTERCOM_WIDGET, f1.action.key, f1.action.params);
  assert.equal(ack.success, true);
  assert.deepEqual(fermax.calls.at(-1), ['pressF1', 'dev1']);
});

test('an unknown widget action fails, so the user sees the error', async () => {
  const { gladys } = await setup();
  const ack = await gladys.fake.widgetAction(INTERCOM_WIDGET, 'nope', {});
  assert.equal(ack.success, false);
});

test('an unconfigured integration says what to do', async () => {
  const { gladys } = await setup({});
  const widget = await content(gladys);
  assert.deepEqual(validateWidgetContent(widget), []);
  assert.deepEqual(widget.components[0].text, MESSAGES.notConfigured);
});

test('an unreachable cloud is a message, not a failure', async () => {
  const { gladys, fermax } = await setup();
  fermax.failWith = new FermaxApiError('down', 503);
  const widget = await content(gladys);
  assert.deepEqual(widget.components[0].text, MESSAGES.unreachable);
});

test('refreshWidgets nudges every widget', () => {
  const gladys = createFakeGladys();
  refreshWidgets(gladys);
  assert.deepEqual(gladys.fake.widgetRefreshes, [INTERCOM_WIDGET]);
});
