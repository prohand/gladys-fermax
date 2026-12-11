# Fermax

Fermax Blue video intercoms in Gladys Assistant: open the doors, press F1, call the guard, toggle the visitor photo, follow the connection and the door openings — with scene triggers, scene actions and a dashboard widget.

_Interphones vidéo Fermax Blue dans Gladys Assistant : ouverture des portes, F1, gardien, photo du visiteur, connexion et historique d'ouverture._

The integration talks to the Fermax Blue cloud (the private API of the mobile app, as documented by the community projects [fermax-blue-hass](https://github.com/bvis/fermax-blue-hass) and [fermax-blue-intercom](https://github.com/marcosav/fermax-blue-intercom)). The OAuth client credentials of the app are not shipped: users provide them in the configuration.

An external integration for [Gladys Assistant](https://gladysassistant.com), built with the official SDK [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js) (`^0.16.1`), from the [official JavaScript template](https://github.com/GladysAssistant/integration-template-js).

> Status: in development. Follow the progress in the [issues](https://github.com/prohand/gladys-fermax/issues).

## Install

From Gladys: **Integrations** → external integrations store → **Fermax** → **Install**.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) · [Deutsch](docs/de.md) · [Español](docs/es.md).

## Code layout

```
index.js            entry point: SDK client, shutdown, connect()
src/app.js          every Gladys handler, wired to the service
src/service.js      state of the integration: discovery, polls, triggers, commands
src/fermax.js       Fermax Blue cloud client (OAuth, pairings, doors, history)
src/devices/        the intercom device (features, states) and the poll pacer
src/scenes.js       scene actions
src/widgets.js      the `intercom` dashboard widget
test/               node --test, against the SDK's fake Gladys and a fake Fermax cloud
```

## Develop

```bash
npm install
npm test
npm run lint
npm run format:check
```

Edit in the browser: https://github.dev/prohand/gladys-fermax · Open in a codespace: https://codespaces.new/prohand/gladys-fermax

The Docker image is published by the **Release** workflow as `ghcr.io/prohand/gladys-fermax:1.0.0`. SDK reference: [SDK README](https://github.com/GladysAssistant/integration-sdk-js#readme). Manifest and release process: [template README](https://github.com/GladysAssistant/integration-template-js#readme).

## License

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)
