// -----------------------------------------------------------------------------
// SDK wiring: every Gladys handler of the integration, registered on the
// client given (the real one in index.js, the SDK's fake Gladys in the tests).
// -----------------------------------------------------------------------------

import { logger } from '@gladysassistant/integration-sdk';
import { FermaxService } from './service.js';
import { SCENE_ACTIONS } from './scenes.js';
import { WIDGETS, refreshWidgets } from './widgets.js';

/**
 * Register the handlers. Must run before `gladys.connect()`.
 * @param {object} gladys the SDK client
 * @param {object} [options] passed to FermaxService (`createClient` in tests)
 * @returns {FermaxService}
 */
export function registerHandlers(gladys, options = {}) {
  const service = new FermaxService(gladys, {
    onStatusChanged: () => refreshWidgets(gladys),
    ...options,
  });

  // --- Discovery: Gladys asks for the list of devices ------------------------
  gladys.onScanRequest(async () => {
    logger.info('onScanRequest -> discovering the Fermax intercoms');
    await service.discover();
  });

  // --- Command: open a door, press F1, toggle the visitor photo --------------
  gladys.onSetValue(async (device, feature, value) => {
    logger.info(`onSetValue <- ${feature.external_id} = ${value}`);
    // Throwing sends a success:false acknowledgement to Gladys.
    await service.setValue(device, feature, value);
  });

  // --- Polling: Gladys polls every created intercom once a minute ------------
  gladys.onPoll(async (device) => {
    if (!(await service.poll(device))) {
      logger.debug(`onPoll skipped (not due) for ${device.external_id}`);
    }
  });

  // --- Manifest action: "Test the connection" button -------------------------
  gladys.onAction('test_connection', () => service.testConnection());

  // --- Scene actions ---------------------------------------------------------
  for (const [actionKey, handler] of Object.entries(SCENE_ACTIONS)) {
    gladys.onSceneAction(actionKey, (fields) => handler(service, { fields }));
  }

  // --- Dashboard widgets -----------------------------------------------------
  for (const [widgetKey, widget] of Object.entries(WIDGETS)) {
    gladys.onWidgetGet(widgetKey, (request) => widget.get(service, request));
    gladys.onWidgetAction(widgetKey, (actionKey, params, { settings }) =>
      widget.action(service, { actionKey, params, settings }),
    );
  }

  // --- Configuration updated by the user -------------------------------------
  gladys.onConfigUpdated(async (newConfig) => {
    logger.info('onConfigUpdated -> new configuration received');
    service.configure(newConfig);
    await service.discover();
    refreshWidgets(gladys);
  });

  // --- Connection lifecycle --------------------------------------------------
  // The SDK logs the WebSocket lifecycle itself; this only (re)initializes.
  gladys.on('connected', async () => {
    try {
      service.configure(await gladys.getConfig());
      await service.discover();
      // The nudges sent while the socket was down were dropped.
      refreshWidgets(gladys);
    } catch (err) {
      logger.error('Post-connection initialization failed', err);
      await gladys
        .setConnectionStatus(false, {
          en: 'Initialization failed, check the integration logs.',
          fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
          de: 'Initialisierung fehlgeschlagen, prüfen Sie die Protokolle der Integration.',
          es: 'La inicialización falló, revise los registros de la integración.',
        })
        .catch(() => {});
    }
  });

  return service;
}
