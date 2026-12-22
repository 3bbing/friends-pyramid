> **Für automatisierte Arbeit:** Dieser Plan wird Aufgabe für Aufgabe umgesetzt. Schritte tragen
> Kästchen (`- [ ]`) zum Abhaken.

# Friends Pyramid — Umsetzungsplan Neubau

**Ziel:** Ein Partyspiel, das aus einer Codebasis als Website, Android-APK und später als
iOS-App läuft, und bei dem ein Spieler seinen Platz nicht mehr verliert.

**Architektur:** React-Web-App (Vite, TypeScript), von Capacitor in native Hüllen verpackt.
Ein Node-Server hält den Zustand in SQLite und verteilt ihn über WebSocket. Der Server ist die
alleinige Wahrheit; Clients schicken Absichten, keine Zustände.

**Technik:** React 19, Vite, TypeScript, Capacitor 7, Node 22, `ws`, `better-sqlite3`, Zod,
Vitest. Gebaut wird auf dem Mac.

**Entwurf:** [design-2026-12-22-rewrite.md](design-2026-12-22-rewrite.md) — er ist die
verbindliche Grundlage; bei Widersprüchen gewinnt der Entwurf.

## Globale Vorgaben

Diese Regeln gelten in **jeder** Aufgabe und müssen nicht wiederholt werden:

- **Das Spieler-Token ist ein Zugangsmittel.** Mindestens 32 Byte aus einer kryptografischen
  Quelle, URL-sicher kodiert. In der Datenbank liegt nur der Hash. Es erscheint nie in einem
  Protokoll, nie in einer Fehlermeldung, nie in einer URL, die irgendwo mitgeschrieben wird.
  Vergleiche in konstanter Zeit.
- **Falsches Token und unbekannter Spieler erzeugen dieselbe Antwort.** Sonst ist durch
  Probieren herauszufinden, welche Spieler existieren.
- **Der Server rechnet, der Client zeigt an.** Der Client schickt „ich wähle A", nie „mein
  Punktestand ist 7". Jede Regel wird serverseitig durchgesetzt, auch wenn der Client sie
  ebenfalls kennt.
- **Beim Verbinden bekommt der Client den vollständigen Zustand**, nicht eine Kette verpasster
  Ereignisse. Ein Spieler, der zwanzig Minuten weg war, ist damit sofort wieder im Bild.
- Deutsch, Du-Form, keine Anrede nötig. Kein Konto, kein Login, kein Passwort — ausgenommen
  der Admin-Bereich.
- Fragen liegen auf dem Server. Eine neue Frage darf nie eine neue App erfordern.
- Jede Aufgabe endet mit laufenden Tests und einem Commit.

## Prüfschwerpunkte

Fälle, die der Entwurf voraussetzt, die aber keine einzelne Aufgabe von sich aus abdeckt.
Jeder bekommt seinen Test in der Aufgabe, die den Code besitzt:

1. **Ein Spieler verbindet sich mitten in `ROUND_REVEAL` neu** und muss dieselbe Ansicht
   sehen wie alle anderen — nicht die vorherige Phase und nicht einen leeren Bildschirm.
   (Aufgabe 4)
2. **Zwei Spieler antworten im selben Moment auf dieselbe Karte.** Beide Antworten müssen
   zählen; keine darf die andere überschreiben. (Aufgabe 5)
3. **Der Gastgeber verlässt das Spiel** oder sein Handy geht aus. Die Partie darf nicht
   einfrieren — entweder übernimmt jemand, oder das Aufdecken läuft nach Ablauf des Timers
   von selbst. (Aufgabe 5)
4. **Der gewählte Fragenpool hat weniger Karten, als die Pyramidentiefe braucht.** Das ist ein
   benannter Fehler beim Anlegen der Partie, kein stilles Kürzen der Pyramide. (Aufgabe 6)
5. **Zwei Partien laufen gleichzeitig** auf demselben Server, ohne sich zu sehen oder zu
   stören. (Aufgabe 3)

---

## Aufgabe 1: Gerüst und Werkzeugkette auf dem Mac

**Dateien:** neu `package.json` (Arbeitsbereiche `app/` und `server/`), `app/` (Vite + React +
TS), `server/` (Node + TS), `.gitignore`, `README.md` ergänzen.

- [x] **Schritt 1:** Auf dem Mac prüfen: `node --version` (>= 22), `npm --version`. Fehlt Node,
      über Homebrew installieren. Xcode-Befehlszeilenwerkzeuge für den späteren iOS-Weg:
      `xcode-select --install`.
- [x] **Schritt 2:** Arbeitsbereiche anlegen, `app` mit `npm create vite@latest app -- --template react-ts`.
- [x] **Schritt 3:** `server` anlegen mit TypeScript, `ws`, `better-sqlite3`, `zod`, `vitest`.
- [x] **Schritt 4:** `npm run dev` in beiden starten, leere Seite im Browser prüfen.
- [x] **Schritt 5:** Commit.

Hinweis: Xcode wurde auf ausdrücklichen Wunsch nicht angefasst.

Die PHP-Dateien bleiben vorerst liegen. Sie werden erst entfernt, wenn der Neubau spielbar ist
— bis dahin ist die alte Fassung der Rückweg.

## Aufgabe 2: Datenmodell

**Dateien:** neu `server/src/db.ts`, `server/src/schema.sql`, Test `server/test/db.test.ts`

Tabellen: `games` (Id, Pool, Tiefe, Timer, Phase, Rundenindex, Gastgeber, erstellt_am),
`players` (Id, Spiel, Name, Token-Hash, beigetreten_am, zuletzt_gesehen),
`cards` (Id, Spiel, Position, Frage, Option A, Option B),
`answers` (Spiel, Karte, Spieler, Wahl) mit eindeutigem Schlüssel über die ersten drei.

- [x] **Schritt 1:** Test schreiben: Ein Spiel anlegen, zwei Spieler hinzufügen, eine Antwort
      zweimal für denselben Spieler und dieselbe Karte speichern — die zweite ersetzt die
      erste, es entstehen keine zwei Zeilen.
- [x] **Schritt 2:** Test laufen lassen, Fehlschlag sehen.
- [x] **Schritt 3:** Schema und Zugriffsschicht schreiben. SQLite im WAL-Modus.
- [x] **Schritt 4:** Tests grün.
- [x] **Schritt 5:** Commit.

**Liefert:** `openDb(path)`, `createGame(...)`, `addPlayer(...)`, `setAnswer(...)`,
`loadGameState(gameId)`.

## Aufgabe 3: Partie anlegen und beitreten

**Dateien:** neu `server/src/http.ts`, `server/src/identity.ts`, Test `server/test/join.test.ts`

- [x] **Schritt 1:** Tests schreiben: (a) Beitreten liefert ein Token; (b) dasselbe Token
      erkennt denselben Spieler wieder; (c) ein falsches Token und ein unbekannter Spieler
      liefern **dieselbe** Antwort; (d) zwei Partien gleichzeitig sehen einander nicht
      (Prüfschwerpunkt 5).
- [x] **Schritt 2:** Fehlschlag sehen.
- [x] **Schritt 3:** `POST /api/games` (anlegen, liefert Spiel-Id und Gastgeber-Token),
      `POST /api/games/:id/join` (Name, liefert Spieler-Token). Token erzeugen mit
      `crypto.randomBytes(32)`, Base64-URL; speichern als SHA-256; vergleichen mit
      `crypto.timingSafeEqual`.
- [x] **Schritt 4:** Tests grün.
- [x] **Schritt 5:** Commit.

## Aufgabe 4: WebSocket und Wiederverbinden

**Dateien:** neu `server/src/ws.ts`, Test `server/test/reconnect.test.ts`

- [x] **Schritt 1:** Tests schreiben: (a) Eine Verbindung mit gültigem Token bekommt sofort
      den vollständigen Zustand; (b) **ein Spieler verbindet sich während `ROUND_REVEAL` neu
      und sieht dieselbe Phase und dieselben aufgedeckten Antworten wie die anderen**
      (Prüfschwerpunkt 1); (c) eine Verbindung ohne gültiges Token wird geschlossen, ohne zu
      verraten, warum.
- [x] **Schritt 2:** Fehlschlag sehen.
- [x] **Schritt 3:** Umsetzen. Nachricht `hello {gameId, token}` → `state {...}`. Jede
      Zustandsänderung sendet `state` an alle Verbundenen der Partie. Ein Spieler darf
      mehrfach verbunden sein; alle seine Verbindungen bekommen denselben Stand.
- [x] **Schritt 4:** Tests grün.
- [x] **Schritt 5:** Commit.

**Liefert:** Nachrichtentypen `hello`, `state`, `intent`, `error` — in `shared/protocol.ts`
als Zod-Schemata, die Client und Server gemeinsam nutzen.

## Aufgabe 5: Spiellogik

**Dateien:** neu `server/src/game.ts`, Test `server/test/game.test.ts`

Phasen `LOBBY_WAITING` → `ROUND_ACTIVE` → `ROUND_REVEAL` → nächste Karte. Absichten:
`start`, `answer {cardId, choice}`, `force_reveal`, `next_round`.

- [x] **Schritt 1:** Tests schreiben: (a) **zwei Spieler antworten gleichzeitig auf dieselbe
      Karte, beide Antworten zählen** (Prüfschwerpunkt 2); (b) `answer` in falscher Phase wird
      abgewiesen; (c) `force_reveal` und `next_round` nur vom Gastgeber; (d) **ist der
      Gastgeber weg und läuft ein Timer, deckt der Server selbst auf** (Prüfschwerpunkt 3);
      (e) haben alle geantwortet, wird sofort aufgedeckt.
- [x] **Schritt 2:** Fehlschlag sehen.
- [x] **Schritt 3:** Umsetzen. Alle Übergänge serverseitig; der Client erzwingt nichts.
- [x] **Schritt 4:** Tests grün.
- [x] **Schritt 5:** Commit.

## Aufgabe 6: Fragenpools

**Dateien:** neu `server/src/questions.ts`, Test `server/test/questions.test.ts`;
vorhandene `questions/*.json` übernehmen.

Die Pools liegen schon im Repository und werden unverändert weiterverwendet:
`questions.json` (Standard), `spicy.json`, `university.json`, `couples.json`, dazu die neuen
später eventuell weitere `*.json`-Dateien. Aktuell existieren nur die vier oben genannten Dateien. Format je Eintrag:
`{"question": "...", "optionA": "...", "optionB": "..."}`.

- [x] **Schritt 1:** Tests schreiben: (a) jede Datei im Verzeichnis lädt und hat die drei
      Felder; (b) **ein Pool mit weniger Karten als `d(d+1)/2` wird beim Anlegen mit einer
      benannten Fehlermeldung abgewiesen, nicht stillschweigend gekürzt** (Prüfschwerpunkt 4);
      (c) die gezogenen Karten sind gemischt und ohne Wiederholung.
- [x] **Schritt 2:** Fehlschlag sehen.
- [x] **Schritt 3:** Umsetzen. Pools beim Start einlesen, Auswahl beim Anlegen der Partie.
- [x] **Schritt 4:** Tests grün.
- [x] **Schritt 5:** Commit.

## Aufgabe 7: Client — Verbindung, Token, Wiederkehr

**Dateien:** neu `app/src/net/connection.ts`, `app/src/net/identity.ts`,
Test `app/test/identity.test.ts`

**Das ist die Aufgabe, an der das alte Spiel gescheitert ist.** Sie verdient die meiste
Sorgfalt.

- [x] **Schritt 1:** Tests schreiben: (a) Token aus der URL wird gelesen und in den lokalen
      Speicher übernommen; (b) fehlt es in der URL, kommt es aus dem lokalen Speicher;
      (c) ist der lokale Speicher nicht verfügbar (privates Fenster), funktioniert das Spiel
      über die URL weiter; (d) nach einem Verbindungsabbruch wird mit wachsendem Abstand neu
      verbunden, und zwar unbegrenzt oft.
- [x] **Schritt 2:** Fehlschlag sehen.
- [x] **Schritt 3:** Umsetzen. Jeder Zugriff auf den lokalen Speicher in `try/catch` — er
      kann werfen oder leer zurückkommen, und das Spiel muss trotzdem laufen.
- [x] **Schritt 4:** Tests grün.
- [x] **Schritt 5:** Commit.

## Aufgabe 8: Client — Lobby

**Dateien:** neu `app/src/screens/Lobby.tsx`, `app/src/screens/Join.tsx`

- [x] **Schritt 1:** Partie anlegen: Pool wählen, Tiefe, Timer. Gastgeber sieht den Einladungs-
      link und einen QR-Code dazu — im selben Raum ist das der schnellste Weg.
- [x] **Schritt 2:** Beitreten: Name eingeben, fertig. Kein Konto, kein Passwort.
- [x] **Schritt 3:** Spielerliste, die sich von selbst aktualisiert.
- [ ] **Schritt 4:** Von Hand auf einem Handy prüfen, nicht nur im Schreibtischbrowser. Das angeschlossene Pixel ist derzeit gesperrt; Browser-Test nach Entsperrung nachholen.
- [x] **Schritt 5:** Commit.

## Aufgabe 9: Client — Spielbildschirm

**Dateien:** neu `app/src/screens/Game.tsx`, `app/src/components/Pyramid.tsx`

- [x] **Schritt 1:** Pyramide anzeigen, aufgedeckte und verdeckte Karten unterscheidbar.
- [x] **Schritt 2:** Aktuelle Frage mit zwei großen Schaltflächen. Mit dem Daumen bedienbar,
      im Halbdunkel lesbar — das Spiel wird abends gespielt.
- [x] **Schritt 3:** Wartezustand: wer hat schon geantwortet, wer fehlt noch. Keine Namen von
      Antworten vor dem Aufdecken.
- [x] **Schritt 4:** Aufdecken: wer hat was gewählt.
- [ ] **Schritt 5:** Auf einem echten Handy prüfen. Der Gerätetest ist noch offen; der Code ist committed.

## Aufgabe 10: Client — Gastgebersteuerung

**Dateien:** `app/src/screens/Game.tsx` erweitern

- [x] **Schritt 1:** Schaltflächen „Jetzt aufdecken" und „Nächste Karte", nur beim Gastgeber.
- [x] **Schritt 2:** Rundentimer sichtbar, wenn einer eingestellt ist.
- [x] **Schritt 3:** Die Steuerung ist zusätzlich serverseitig abgesichert (Aufgabe 5) — ein
      manipulierter Client gewinnt dadurch nichts.
- [x] **Schritt 4:** Commit.

## Aufgabe 11: Android-APK

**Dateien:** neu `app/capacitor.config.ts`, `app/android/` (von Capacitor erzeugt)

- [ ] **Schritt 1:** Auf dem Mac: Android Studio installieren (bringt SDK und `adb` mit).
- [x] **Schritt 2:** `npm i @capacitor/core @capacitor/cli`, `npx cap init`,
      `npx cap add android`.
- [x] **Schritt 3:** `server`-Adresse konfigurieren. **Die App zeigt nicht die Website in
      einem Fenster an** — sie enthält den gebauten Client und spricht über HTTPS mit dem
      Server. Das ist der Unterschied, der sie auch bei schlechtem Netz brauchbar macht.
- [ ] **Schritt 4:** `npx cap run android` auf dem angeschlossenen Pixel.
- [ ] **Schritt 5:** Signierte APK bauen. Den Signierschlüssel sichern — ohne ihn lässt sich
      später keine Aktualisierung derselben App ausliefern.
- [ ] **Schritt 6:** APK auf einem zweiten Gerät installieren und eine ganze Partie spielen.
- [ ] **Schritt 7:** Commit (ohne Schlüssel und ohne APK im Repository).

Zusatz dieses Laufs: Debug-APK mit `./gradlew assembleDebug` gebaut. Keine Installation auf einem Gerät, keine Release-APK.

## Aufgabe 12: Hosting

- [ ] **Schritt 1:** Server als Dienst aufsetzen, öffentlich erreichbar über HTTPS. Ohne
      HTTPS gibt es keine installierbare Web-App und keine saubere App-Verbindung.
- [ ] **Schritt 2:** Statischen Client ausliefern, WebSocket auf demselben Namen.
- [ ] **Schritt 3:** Datenbankdatei sichern. Alte Partien nach einigen Tagen aufräumen.
- [ ] **Schritt 4:** Eine vollständige Partie über das echte Netz spielen, mit mindestens
      einem Handy im Mobilfunknetz statt im WLAN.
- [ ] **Schritt 5:** **Abnahme am eigentlichen Ziel:** Ein Spieler sperrt sein Handy für
      dreißig Minuten, nimmt es wieder zur Hand — und ist ohne Zutun wieder im Spiel. Ist das
      nicht so, ist der Neubau gescheitert, egal was sonst funktioniert.

---

## Was in der Zwischenzeit gilt

Die PHP-Fassung bleibt bestehen und bekommt getrennt davon eine Notreparatur des
Identitätsproblems (Branch `fix/player-token`), damit vor dem Neubau gespielt werden kann.
Sie ist der Rückweg, bis Aufgabe 12 abgenommen ist.

## Offene Punkte

- Wo gehostet wird und unter welcher Adresse.
- Ob der Admin-Bereich (`admin.php`, Fragenpflege samt Erzeugung neuer Fragen) mitwandert
  oder vorerst in der PHP-Fassung bleibt. Für den ersten Spieleabend ist er entbehrlich.
- iOS: braucht ein Apple-Entwicklerkonto. Der Code ist davon nicht betroffen,
  `npx cap add ios` kommt, wenn es so weit ist.
