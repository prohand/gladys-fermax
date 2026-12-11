// -----------------------------------------------------------------------------
// Integration configuration.
//
// The configuration is filled in by the user in Gladys, from the `config_schema`
// declared in `gladys-assistant-integration.json`. The SDK fetches it for you
// (`gladys.getConfig()`) and notifies you of every change through
// `gladys.onConfigUpdated()`.
//
// This module only provides defaults and normalizes the received object, so the
// rest of the code never has to deal with `undefined`.
// -----------------------------------------------------------------------------

import { DEFAULT_AUTH_URL, DEFAULT_BASE_URL } from './fermax.js';

// Refresh interval bounds, in seconds (the manifest declares the same range).
export const MIN_POLL_FREQUENCY = 60;
export const MAX_POLL_FREQUENCY = 1800;

// Defaults: they MUST stay consistent with the `default` values declared in the
// `config_schema` of the manifest.
export const DEFAULT_CONFIG = {
  // Fermax Blue account (the one of the mobile app).
  username: '',
  password: '',
  // OAuth client credentials of the Fermax Blue app (see docs/en.md).
  auth_basic: '',
  // Production servers of Fermax Blue: only an advanced user changes them.
  auth_url: DEFAULT_AUTH_URL,
  base_url: DEFAULT_BASE_URL,
  // Seconds between two reads of an intercom (state, opening history). Gladys
  // polls at most once a minute: slower intervals are applied by skipping polls
  // (see createPoller in src/devices/index.js).
  poll_frequency: 300,
};

function text(value, fallback) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed === '' ? fallback : trimmed;
}

/**
 * Merge the user config with the defaults.
 * @param {Record<string, unknown>} raw config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const frequency = Number(raw.poll_frequency ?? DEFAULT_CONFIG.poll_frequency);
  return {
    ...DEFAULT_CONFIG,
    ...raw,
    username: text(raw.username, DEFAULT_CONFIG.username),
    // A password may legitimately start or end with a space: never trim it.
    password: typeof raw.password === 'string' ? raw.password : DEFAULT_CONFIG.password,
    auth_basic: text(raw.auth_basic, DEFAULT_CONFIG.auth_basic),
    auth_url: text(raw.auth_url, DEFAULT_CONFIG.auth_url),
    base_url: text(raw.base_url, DEFAULT_CONFIG.base_url),
    // Config may arrive as strings from a form; keep the declared range.
    poll_frequency: Number.isFinite(frequency)
      ? Math.min(MAX_POLL_FREQUENCY, Math.max(MIN_POLL_FREQUENCY, frequency))
      : DEFAULT_CONFIG.poll_frequency,
  };
}

/** The three values without which no call to the Fermax cloud can work. */
export function isConfigured(config) {
  return Boolean(config.username && config.password && config.auth_basic);
}
