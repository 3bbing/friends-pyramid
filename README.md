# Friends Pyramid

Friends Pyramid ist ein Partyspiel für mehrere Handys. Der React-Client läuft im Browser und in einer Android-Hülle. Der Node-Server hält Partien in SQLite und verteilt Änderungen per WebSocket. Die alte PHP-Fassung bleibt vorerst im Repository.

## Entwicklung

Node 22 oder neuer wird benötigt.

```sh
npm install
npm run dev
```

Der Client läuft auf Port 5173, der API-Server auf Port 3000. Beide lauschen auf `0.0.0.0`. Für einen Test im selben WLAN kann ein Handy `http://<LAN-IP-des-Macs>:5173` öffnen. Vite leitet API und WebSocket an den Server weiter.

## Gebauten Client im LAN ausliefern

```sh
npm run build
npm run start -w server
```

Danach `http://<LAN-IP-des-Macs>:3000` auf dem Handy öffnen. Der Server liefert den gebauten Client, die API und WebSocket über denselben Port aus. Die IP des Macs lässt sich auf macOS mit `ifconfig en0` prüfen. `PORT` setzt den Server-Port, `DB_PATH` den Pfad zur SQLite-Datei. Standard ist `server/data/games.sqlite`. Die Datenbank liegt nicht im Webverzeichnis. Für Gäste außerhalb des LAN ist später HTTPS-Hosting nötig.

Im Spiel gibt es einen Einladungslink für Gäste und einen persönlichen Rückkehr-Link mit dem Spieler-Token. Der persönliche Link stellt denselben Spieler auch auf einem anderen Gerät wieder her. Gib ihn nicht an andere weiter.

## Tests

```sh
npm test
```

Der Befehl prüft beide Arbeitsbereiche. Die Fragenpools liegen unter `questions/*.json` und werden beim Serverstart eingelesen. Neue Dateien brauchen keinen Client-Build.

## Android-Debug-APK

Die Android-Hülle enthält den gebauten Client. Für einen LAN-Test muss die Serveradresse beim Build gesetzt werden. Ersetze die IP durch die aktuelle LAN-IP des Macs.

```sh
VITE_API_BASE_URL=http://192.168.0.167:3000 npm run build -w app
cd app
VITE_API_BASE_URL=http://192.168.0.167:3000 npx cap sync android
cd android
ANDROID_HOME="$HOME/Library/Android/sdk" ./gradlew assembleDebug
```

Für Gradle ist JDK 21 oder neuer nötig. Die Debug-APK liegt unter `app/android/app/build/outputs/apk/debug/app-debug.apk`. Das Android-Debug-Manifest erlaubt HTTP zum LAN-Server. Mit einer HTTPS-Serveradresse wird diese Ausnahme in der Capacitor-Konfiguration nicht aktiviert. Der Client wird lokal aus dem APK geladen; `server.url` ist nicht gesetzt. Es wurde keine Release-APK erstellt und kein Release-Signierschlüssel eingerichtet.
