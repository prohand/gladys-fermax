# Fermax

Steuern Sie Ihre **Fermax-Blue**-Videosprechanlagen (DUOX PLUS, WLAN-Monitore VEO-XS / VEO-XL und jede Sprechanlage, die mit der mobilen App Fermax Blue / DuoxMe funktioniert) aus Gladys: Türen öffnen, die F1-Taste drücken, den Hausmeister anrufen, das Besucherfoto ein- oder ausschalten und die Verbindung der Sprechanlage sowie die Türöffnungen verfolgen.

Die Integration spricht wie die mobile App mit der **Fermax-Cloud**: Die Sprechanlage braucht eine Internetverbindung, nichts läuft über Ihr lokales Netzwerk.

## Installation

1. Öffnen Sie in Gladys **Integrationen** und dann den Store der externen Integrationen.
2. Suchen Sie **Fermax** und klicken Sie auf **Installieren**.
3. Warten Sie, bis der Container startet: Die Integration erscheint in der Liste.

## Konfiguration

Öffnen Sie den Reiter **Konfiguration** der Integration:

- **E-Mail** und **Passwort**: die Ihres Fermax-Blue-Kontos (der mobilen App).
- **OAuth-Zugangsdaten der App**: Fermax veröffentlicht keine öffentliche API. Gladys tritt daher als Fermax-Blue-App auf und benötigt die OAuth-Client-Zugangsdaten dieser App. Sie werden nicht mit der Integration ausgeliefert: Lesen Sie sie selbst aus dem Android-Paket der App aus, nach der [Anleitung der Home-Assistant-Integration](https://github.com/bvis/fermax-blue-hass#api-credentials) (deren Wert `fermax_auth_basic`). Das Feld akzeptiert den vollständigen Header `Basic ...`, nur seinen Base64-Wert oder `client_id:client_secret`.
- **Aktualisierungsintervall**: wie oft die Sprechanlagen aus der Cloud gelesen werden (standardmäßig 5 Minuten, mindestens eine Minute).
- **Erweitert**: die Produktionsserver von Fermax Blue (`oauth-pro-duoxme.fermax.io` und `pro-duoxme.fermax.io`). Nur ändern, wenn Fermax seine API verlegt.

Speichern Sie und klicken Sie dann auf **Verbindung testen**: Die Schaltfläche listet die im Konto gefundenen Sprechanlagen auf. Passwort und Zugangsdaten bleiben in Gladys und werden nie in die Protokolle geschrieben.

## Geräte

Jede dem Konto zugeordnete Sprechanlage erscheint im Reiter **Erkennung**; fügen Sie die gewünschten hinzu. Eine Sprechanlage bietet (Funktionsnamen auf Englisch, in Gladys umbenennbar):

- eine Schaltfläche **Open ...** pro Tür, die in der App angezeigt wird;
- **F1 button** (die F1-Taste; ihre Wirkung hängt von der Anlage ab: eine zweite Tür, eine Beleuchtung...);
- **Visitor photo**: schaltet das automatische Foto der Besucher ein oder aus;
- **Connection**: der von der Fermax-Cloud gemeldete Zustand (`Connected`, `Disconnected`);
- **Wi-Fi signal**: das Signal des Monitors, in Balken;
- **Last door opening**: Zeit, Tür und Konto der letzten Öffnung.

Die Zustände werden im Aktualisierungsintervall gelesen, nur für die in Gladys hinzugefügten Sprechanlagen.

## Szenen und Dashboards

**Auslöser**

- **Tür geöffnet**: Eine Tür wurde geöffnet (über die App oder von einem anderen Mitglied der Anlage). Filter nach Sprechanlage. Variablen: die Tür, wer sie geöffnet hat und wann. Die Öffnung wird im Öffnungsverlauf bei der nächsten Aktualisierung erkannt: Der Auslöser folgt dem Aktualisierungsintervall. Von Gladys selbst angeforderte Öffnungen werden nicht gemeldet, eine Szene kann sich also nicht endlos wiederholen.
- **Verbindung der Sprechanlage geändert**: Eine Sprechanlage ist in der Fermax-Cloud online oder offline gegangen. Filter nach Sprechanlage und neuem Zustand. Variable: der neue Zustand (`connected` oder `disconnected`).

**Aktionen**

- **Fermax-Tür öffnen**: öffnet eine Tür der gewählten Sprechanlage; geben Sie den Namen der Tür an (wie in der App) oder lassen Sie ihn leer für die erste. Ausgaben: `opened` (falsch, wenn die Cloud fehlschlug) und die geöffnete Tür (`door`).
- **F1-Taste drücken**: Ausgabe `pressed`.
- **Hausmeister anrufen**: ruft die Hausmeisterstation des Gebäudes an; Ausgabe `called`.
- **Status der Sprechanlage lesen**: liest die Sprechanlage sofort. Ausgaben: `connected`, `wifi_signal`, `last_opening_at`, `last_opened_by`.

**Widget**

Das Widget **Fermax-Sprechanlage** zeigt eine Sprechanlage (die in seinen Einstellungen gewählte oder die erste des Kontos): die letzten Türöffnungen, die Verbindung, das WLAN-Signal und das Besucherfoto, mit Schaltflächen zum Öffnen der Türen (mit Bestätigung) und für F1.

## Grenzen

- Klingelrufe, Live-Video und Gegensprechen laufen über Firebase-Push-Benachrichtigungen und Videostreams, die nur die mobile App empfängt: Sie sind in Gladys nicht verfügbar.
- Fermax kann seine private API oder die Zugangsdaten seiner App jederzeit ändern; die Integration funktioniert dann bis zu ihrer Aktualisierung nicht mehr.

## Hilfe

Eine Frage oder ein Problem? Fragen Sie im [Forum der Gladys-Community](https://community.gladysassistant.com) oder eröffnen Sie ein Issue im [GitHub-Repository](https://github.com/prohand/gladys-fermax/issues).
