// -----------------------------------------------------------------------------
// Scene actions (SDK v0.14+, Gladys 5.1+).
//
// Each action is declared in the manifest `scene_actions` field (key, label,
// `fields`, scalar `outputs`) and handled here, keyed by that same `key`;
// index.js registers every entry with `gladys.onSceneAction(key, ...)`.
//
// Scene TRIGGERS go the other way ("this happened"): the service fires them
// when a read of the cloud shows a change (src/service.js).
//
// The rules that matter:
//   - `fields` arrive RESOLVED; the `"source": "devices"` field `device` is the
//     chosen intercom external_id;
//   - resolve the declared `outputs` (scalars only). A cloud failure resolves
//     `false` so the scene author can gate on it; a wrong field (unknown door)
//     throws, which fails this action only;
//   - never fire a scene event as a consequence of a received action: the
//     openings asked by a scene are not reported as `door_opened`.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { FermaxApiError } from './fermax.js';

const logger = createLogger({ name: 'scenes' });

/** A failure of the Fermax cloud becomes a `false` output, anything else throws. */
async function attempt(label, run) {
  try {
    await run();
    return true;
  } catch (err) {
    if (err instanceof FermaxApiError) {
      logger.error(`Scene action ${label} failed: ${err.message}`);
      return false;
    }
    throw err;
  }
}

export const SCENE_ACTIONS = {
  async open_door(service, { fields }) {
    logger.info(`Scene action open_door <- ${fields.device}`);
    let doorTitle = '';
    const opened = await attempt('open_door', async () => {
      const { door } = await service.openDoor(fields.device, fields.door);
      doorTitle = door.title;
    });
    return { opened, door: doorTitle };
  },

  async press_f1(service, { fields }) {
    logger.info(`Scene action press_f1 <- ${fields.device}`);
    return { pressed: await attempt('press_f1', () => service.pressF1(fields.device)) };
  },

  async call_guard(service, { fields }) {
    logger.info(`Scene action call_guard <- ${fields.device}`);
    return { called: await attempt('call_guard', () => service.callGuard(fields.device)) };
  },

  async refresh_status(service, { fields }) {
    logger.info(`Scene action refresh_status <- ${fields.device}`);
    const { info, lastOpening } = await service.refresh(fields.device);
    const outputs = { connected: info.connected };
    // Outputs are scalars: a value the cloud did not give is left out.
    if (info.wirelessSignal !== null) {
      outputs.wifi_signal = info.wirelessSignal;
    }
    if (lastOpening) {
      outputs.last_opening_at = lastOpening.instant;
      outputs.last_opened_by = lastOpening.user;
    }
    return outputs;
  },
};
