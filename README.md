# Friends Pyramid

Friends Pyramid ist ein Partyspiel für mehrere Handys. Der neue React-Client läuft im Browser und später in einer Android-Hülle. Der Node-Server hält Partien in SQLite und verteilt Änderungen per WebSocket. Die alte PHP-Fassung bleibt vorerst im Repository.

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

## Tests

```sh
npm test
```

Der Befehl prüft beide Arbeitsbereiche. Die Fragenpools liegen unter `questions/*.json` und werden beim Serverstart eingelesen. Neue Dateien brauchen keinen Client-Build.

## Android

Der Android-Build wird in Aufgabe 11 eingerichtet. Es wird kein Signierschlüssel ins Repository gelegt.
