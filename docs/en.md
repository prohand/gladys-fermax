# Fermax

Control your **Fermax Blue** video intercoms (DUOX PLUS, VEO-XS / VEO-XL Wi-Fi monitors, and any intercom that works with the Fermax Blue / DuoxMe mobile app) from Gladys: open the doors, press the F1 button, call the guard, turn the visitor photo on or off, and follow the connection of the intercom and who opened the door.

The integration talks to the **Fermax cloud**, like the mobile app: the intercom needs an internet connection, and nothing goes through your local network.

## Installation

1. In Gladys, open **Integrations**, then the external integrations store.
2. Search for **Fermax** and click **Install**.
3. Wait for the container to start: the integration shows up in the list.

## Configuration

Open the **Configuration** tab of the integration:

- **E-mail** and **Password**: those of your Fermax Blue account (the mobile app).
- **App OAuth credentials**: Fermax publishes no public API, so Gladys acts as the Fermax Blue app and needs the OAuth client credentials of that app. They are not shipped with the integration: extract them from the Android app package yourself, following the [guide of the Home Assistant integration](https://github.com/bvis/fermax-blue-hass#api-credentials) (its `fermax_auth_basic` value). The field accepts the whole `Basic ...` header, its base64 value alone, or `client_id:client_secret`.
- **Refresh interval**: how often the intercoms are read from the cloud (5 minutes by default, one minute minimum).
- **Advanced**: the Fermax Blue production servers (`oauth-pro-duoxme.fermax.io` and `pro-duoxme.fermax.io`). Change them only if Fermax moves its API.

Save, then click **Test the connection**: the button lists the intercoms found on the account. The password and the credentials stay in Gladys and are never written to the logs.

## Devices

Each intercom paired to the account shows up in the **Discovery** tab; add the ones you want. An intercom offers:

- one **Open ...** button per door shown in the app;
- the **F1 button** (its effect depends on the installation: a second door, a light...);
- **Visitor photo**: turns the automatic photo of the visitors on or off;
- **Connection**: the state reported by the Fermax cloud (`Connected`, `Disconnected`);
- **Wi-Fi signal**: the signal of the monitor, in bars;
- **Last door opening**: time, door and account of the last opening.

The states are read at the refresh interval, only for the intercoms added to Gladys.

## Scenes and dashboards

**Triggers**

- **Door opened**: a door was opened (from the app or by another member of the installation). Filter by intercom. Variables: the door, who opened it, and when. The opening is seen in the opening history, at the next refresh: the trigger follows the refresh interval. The openings Gladys asks for itself are not reported, so a scene cannot loop.
- **Intercom connection changed**: an intercom went online or offline in the Fermax cloud. Filter by intercom and new state. Variable: the new state (`connected` or `disconnected`).

**Actions**

- **Open a Fermax door**: opens a door of the chosen intercom; give the name of the door (as shown in the app), or leave it empty for the first one. Outputs: `opened` (false when the cloud failed) and the `door` opened.
- **Press the F1 button**: output `pressed`.
- **Call the guard**: calls the guard unit of the building; output `called`.
- **Read the intercom status**: reads the intercom now. Outputs: `connected`, `wifi_signal`, `last_opening_at`, `last_opened_by`.

**Widget**

The **Fermax intercom** widget shows an intercom (the one chosen in its settings, or the first of the account): the last door openings, the connection, the Wi-Fi signal and the visitor photo setting, with buttons to open the doors (a confirmation is asked) and to press F1.

## Limits

- The doorbell calls, the live video and the talk-back go through Firebase push notifications and video streams that only the mobile app receives: they are not available in Gladys.
- Fermax may change its private API or the credentials of its app at any time; the integration then stops working until it is updated.

## Help

A question or a problem? Ask on the [Gladys community forum](https://community.gladysassistant.com) or open an issue on the [GitHub repository](https://github.com/prohand/gladys-fermax/issues).
