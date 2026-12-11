import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, isConfigured, normalizeConfig } from '../src/config.js';
import { DEFAULT_AUTH_URL, DEFAULT_BASE_URL } from '../src/fermax.js';

test('normalizeConfig returns the defaults when called with no argument', () => {
  assert.deepEqual(normalizeConfig(), DEFAULT_CONFIG);
});

test('the default servers are the Fermax Blue production ones', () => {
  assert.equal(DEFAULT_CONFIG.auth_url, DEFAULT_AUTH_URL);
  assert.equal(DEFAULT_CONFIG.base_url, DEFAULT_BASE_URL);
});

test('normalizeConfig trims the texts but never the password', () => {
  const config = normalizeConfig({
    username: ' jane@example.com ',
    password: ' pass ',
    auth_basic: ' x ',
  });
  assert.equal(config.username, 'jane@example.com');
  assert.equal(config.password, ' pass ');
  assert.equal(config.auth_basic, 'x');
});

test('an emptied server field falls back to the production server', () => {
  const config = normalizeConfig({ auth_url: '  ', base_url: '' });
  assert.equal(config.auth_url, DEFAULT_AUTH_URL);
  assert.equal(config.base_url, DEFAULT_BASE_URL);
});

test('normalizeConfig coerces the refresh interval and keeps it in range', () => {
  assert.equal(normalizeConfig({ poll_frequency: '600' }).poll_frequency, 600);
  assert.equal(normalizeConfig({ poll_frequency: 5 }).poll_frequency, 60);
  assert.equal(normalizeConfig({ poll_frequency: 99999 }).poll_frequency, 1800);
  assert.equal(normalizeConfig({ poll_frequency: 'abc' }).poll_frequency, 300);
});

test('isConfigured needs the e-mail, the password and the app credentials', () => {
  assert.equal(isConfigured(normalizeConfig()), false);
  assert.equal(isConfigured(normalizeConfig({ username: 'a', password: 'b' })), false);
  assert.equal(
    isConfigured(normalizeConfig({ username: 'a', password: 'b', auth_basic: 'c' })),
    true,
  );
});
