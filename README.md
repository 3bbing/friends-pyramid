# Friends Pyramid

**Wie gut kennt ihr euch?** Ein deutschsprachiges Spiel für 2–12 Freunde. Ein Raum, ein Link, kein Account. Browser auf, losspielen. Für den gemeinsamen Spielstand braucht jede Person Internet.

## Spielen

1. Der Host eröffnet einen Raum und teilt den Einladungslink (oder den Raumcode). Alle treten vor Runde 1 mit Spitznamen bei.
2. Der Host wählt Fragenstapel, Pyramidentiefe (2–6) und optional einen Timer. Eigene Fragen gelten nur in diesem Raum.
3. Pro Runde steht eine Person im Fokus. Sie antwortet für sich. Alle anderen tippen, was sie wählen würde. Links und rechts führen zu unterschiedlichen Karten in der nächsten Ebene. Die einzelnen Wege bleiben während der Runde verdeckt.
4. Eine gleiche Links-/Rechts-Wahl auf derselben Ebene bringt einen Punkt. Der exakt gleiche Weg bringt zusätzlich einen Bonus in Höhe der Tiefe. Beispiel bei drei Ebenen: LRL zu LRR = 2 Punkte, LRL zu LRL = 6 Punkte. Kein Tipp = 0 Punkte. Ohne Antwort der Fokusperson bleibt die Runde ohne Wertung.
5. Sind alle fertig, wird automatisch aufgelöst. Mit Timer wird auch bei Zeitablauf aufgelöst; der Host kann abkürzen, sobald die Fokusperson abgegeben hat. Der Fokus rotiert, die Punkte laufen weiter. Der Host kann den Raum samt Spielstand löschen.

## Lokal ausprobieren

Benötigt **Node.js 24 LTS**, keine npm-Pakete und keinen Build.

```sh
npm test
npm start
# http://localhost:8080
```

Ein zusätzlicher UI-Test läuft bei gestartetem Server mit `python3 test/browser.py` (Python Playwright mit installiertem Chromium). Er nutzt zwei unabhängige mobile Browserprofile.

Zum Testen mit zwei Personen: Fenster plus Inkognito-Fenster (oder zwei Browserprofile). Ein zweiter Tab im selben Profil hat absichtlich denselben Platz. Nach Neuladen bleibt der Platz im gleichen Profil erhalten. Auf einem HTTPS-Host lässt sich die App über das Browsermenü als App zum Startbildschirm hinzufügen.

## Hosting

V2 ersetzt die PHP-Webseiten. Sie läuft als einzelner Node-Prozess mit SQLite statt auf reinem PHP-Webspace. Die alten PHP-Dateien und Regeln bleiben in der Git-Historie; alte Spielstände/Links werden nicht in V2 übernommen. Die vier vorhandenen Fragenstapel sind weiter enthalten. Der frühere globale Editor und die KI-Generierung sind nicht Teil von V2.

- Eigene HTTPS-(Sub-)Domain benutzen; V2 erwartet den Wurzelpfad dieser Domain. Der Node-Port bleibt intern hinter einem Reverse Proxy.
- Ein für den App-Benutzer beschreibbares, persistentes Verzeichnis für SQLite, **nicht** das öffentliche Verzeichnis. Datenbank, WAL und SHM zusammen behandeln; bei laufendem Betrieb die SQLite-Backup-Funktion nutzen statt die Hauptdatei einzeln zu kopieren.
- Beispiel: `NODE_ENV=production PUBLIC_ORIGIN=https://spiel.example.org DATA_FILE=/srv/friends-pyramid/data/game.sqlite HOST=127.0.0.1 PORT=8080 npm start`. Webzugriff und Neustarts zuerst in einer Testumgebung prüfen.
- Optional `TRUST_PROXY=1` nur wenn der Node-Port nicht öffentlich erreichbar ist und der Proxy eingehendes `X-Real-IP` **überschreibt** (z. B. Nginx mit `proxy_set_header X-Real-IP $remote_addr;`). Sonst bleibt der Zugriffsschutz am Proxy-IP gemeinsam für alle Nutzer. Für einen öffentlichen Betrieb Zugriffs-/Log-Einstellungen, Datenschutzkontakt, Aufbewahrung und Abuse-Handling des tatsächlichen Hosters ergänzen. Einladungslinks sind Zugangsdaten, keine öffentlichen Posts. Host und Gäste sind über zufällige Cookies getrennt.
- Bei Offline-Start kann der Browser die App-Oberfläche laden, aber keine Spielstände abrufen. Keine privaten Spielstände im Service-Worker-Cache.

[Android und Play Store](docs/android.md)
