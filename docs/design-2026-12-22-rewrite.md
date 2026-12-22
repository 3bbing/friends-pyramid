> Stand: 2026-12-22 · Entscheidungen von Tobi in der Sitzung vom 22.12.2026
> Gegenstand: Neubau von Client und Server; Zielplattformen Web, Android, iOS aus einer Codebasis

# Friends Pyramid — Entwurf für den Neubau

## Worum es geht

Ein Partyspiel für eine Gruppe im selben Raum. Jeder hat sein eigenes Handy, eine Pyramide aus
A-oder-B-Fragen wird Karte für Karte aufgedeckt, und es geht darum, einzuschätzen, wie die
anderen geantwortet haben. Der Gastgeber steuert den Ablauf, alle anderen steigen über einen
Link ein.

Der heutige Stand ist eine PHP-Anwendung mit Dateispeicherung (`includes/utils.php`,
`api/action.php`, `api/state.php`). Sie funktioniert, hat aber einen Fehler, der sie in der
Praxis unbrauchbar macht, und sie lässt sich nicht als App ausliefern.

## Warum neu gebaut wird

**Der eigentliche Grund ist nicht die Technik, sondern ein Modellfehler.** Die Spieleridentität
liegt ausschließlich in der PHP-Session (`require_player()` prüft `$_SESSION['player_id']`).
PHP räumt Sessions nach etwa 24 Minuten ab. Wer sein Handy zwischen zwei Runden weglegt, ist
danach aus seinem eigenen Spiel ausgesperrt — der Server antwortet mit `403 "Not joined"`,
obwohl die Lobby noch existiert.

Das ist ausdrücklich **kein Web-Problem.** Eine native App mit demselben Modell wäre genauso
rausgeflogen, nur hätte man es dort auf die App geschoben. Diese Unterscheidung ist der Kern
des Entwurfs: Wer die Identität beim Server parkt, verliert den Spieler, sobald irgendetwas
den Faden abreißen lässt — Netzwechsel, Bildschirmsperre, App im Hintergrund, Browser-Neustart.

Der zweite Grund ist die Auslieferung: Tobi möchte eine APK weitergeben können, später auch
eine iOS-Fassung, und Gäste sollen weiterhin ohne Installation per Link mitspielen.

## Ziele

- Gäste spielen per Link mit, ohne irgendetwas zu installieren. Das bleibt der Hauptweg.
- Eine APK, die Tobi selbst verteilen kann; iOS später über denselben Code.
- **Ein Spieler, der wiederkommt, ist wieder drin** — nach Bildschirmsperre, Netzwechsel,
  geschlossenem Tab oder Neustart des Geräts.
- Mehrere Partien gleichzeitig, ohne dass sie sich gegenseitig stören.
- Neue Fragen hinzufügen, ohne eine neue App auszuliefern.

## Nicht-Ziele

- Kein Konto, kein Login, kein Passwort. Wer den Link hat, spielt mit; das ist bei einem
  Spiel im selben Raum das richtige Maß.
- Keine Bestenlisten über Abende hinweg, keine Profile, keine Freundeslisten.
- Kein App-Store-Vertrieb als Voraussetzung. Die APK wird von Hand weitergegeben.

## Anti-Ziele

Dinge, die das Ergebnis auch dann zum Misserfolg machen, wenn alles andere funktioniert:

- **Ein Spieler verliert mitten im Spiel seinen Platz.** Genau daran ist die heutige Fassung
  gescheitert. Jede Entscheidung im Neubau wird daran gemessen.
- **Der Gast muss etwas installieren, bevor er mitspielen kann.** Dann wird nicht gespielt.
- **Der Link braucht länger als ein paar Sekunden.** Ein Partyspiel überlebt keinen Ladebalken,
  während acht Leute auf ihr Handy starren.
- Eine neue Frage erfordert eine neue APK.

## Gewählter Weg

Entschieden von Tobi am 22.12.2026:

**Client: React mit Capacitor.** Eine React-Web-App; Capacitor verpackt denselben Code in eine
Android-APK und später in eine iOS-App. Kein zweiter Code, kein abweichendes Verhalten.
Der Link öffnet sofort, weil echtes HTML ausgeliefert wird.

**Server: neu in Node, Zustand in einer Datenbank, Aktualisierung über WebSocket.** Statt
sekündlichem Nachfragen schickt der Server Änderungen von sich aus. Das ersetzt die
Dateispeicherung, die bei gleichzeitigen Schreibzugriffen auf dieselbe Lobby-Datei ohnehin
fragil ist.

### Verworfene Alternativen

- **Flutter:** sauberste App-Ergebnisse, aber die Web-Ausgabe rendert auf eine Zeichenfläche,
  wiegt mehrere Megabyte und startet spürbar langsam. Das trifft genau den Gast, der den Link
  gerade bekommen hat — also den wichtigsten Fall.
- **Expo / React Native:** bekannte Werkzeugkette aus einem anderen Projekt, erstklassig für
  Android und iOS. Die Web-Ausgabe über `react-native-web` ist aber größer, langsamer und
  umständlicher zu gestalten als normales HTML. Für ein Spiel, das über Links lebt, ist das
  der falsche Kompromiss.
- **Nur die bestehende PHP-Fassung verpacken (TWA oder WebView):** am schnellsten fertig, aber
  es bliebe bei einer Codebasis ohne iOS-Weg und mit dem alten Zustandsmodell.

## Das Identitätsmodell — der eine Punkt, an dem alles hängt

Beim Beitreten erzeugt der Server ein **Spieler-Token** (mindestens 32 Byte Zufall,
URL-sicher). Der Server speichert nur dessen Hash. Der Spieler behält das Token an zwei Orten
gleichzeitig: im Rückkehr-Link und im lokalen Speicher des Geräts.

Jede Verbindung authentifiziert sich mit diesem Token, nicht mit einer Sitzung. Daraus folgt:

- Bildschirmsperre, Netzwechsel, geschlossener Tab, Neustart — der Client verbindet sich neu
  und ist derselbe Spieler.
- Derselbe Spieler kann von zwei Geräten aus verbunden sein, ohne dass eines das andere
  hinauswirft.
- Der Rückkehr-Link funktioniert auch auf einem anderen Gerät, etwa wenn das Handy leer ist.

Das Token ist ein Zugangsmittel: Wer es hat, ist dieser Spieler. Das ist gewollt und genau der
Grund, warum der Rückkehr-Link funktioniert. Es gehört deshalb nie in ein Protokoll, nie in
eine Fehlermeldung und nur als Hash in die Datenbank. Ein falsches Token und ein unbekannter
Spieler müssen dieselbe Antwort erzeugen, damit niemand durch Probieren herausfinden kann,
welche Spieler es gibt.

**Der Server ist die Wahrheit.** Clients schicken Absichten ("ich wähle A"), nicht Zustände.
Der Server rechnet, speichert und verteilt den neuen Stand an alle. Ein Client, der länger weg
war, bekommt beim Verbinden den vollständigen Stand, nicht eine Kette verpasster Ereignisse.

## Spielregeln, die erhalten bleiben

Sie sind heute im PHP-Code verstreut und gelten als Vorgabe für den Neubau:

- Eine Pyramide der Tiefe `d` hat `d(d+1)/2` Karten (`build_pyramid_from_cards`). Die Karten
  werden aus dem gewählten Fragenpool gezogen und gemischt; zu wenige Karten für die gewählte
  Tiefe sind ein Fehler, kein stilles Kürzen.
- Phasen: `LOBBY_WAITING` → `ROUND_ACTIVE` → `ROUND_REVEAL`, danach die nächste Karte.
- Eine Frage hat genau zwei Antworten (`optionA`, `optionB`). Format der Fragendateien:
  `{"question": "...", "optionA": "...", "optionB": "..."}`.
- Fragenpools: Standard, Spicy, Universität, Couples (`config.sample.php`). Pools bleiben
  getrennt und werden beim Anlegen der Partie gewählt.
- Der Gastgeber kann vorzeitig aufdecken (`force_reveal`) und die nächste Runde starten
  (`next_round`). Optional läuft ein Rundentimer (0, 60, 120, 180 Sekunden).
- Es gibt einen Admin-Bereich mit eigenem Passwort (`admin.php`) zum Pflegen von Fragen,
  samt einer Anbindung zum Erzeugen neuer Fragen.

## Betrieb

Gehostet wird öffentlich erreichbar mit HTTPS. Ohne HTTPS gibt es keine installierbare
Web-App und keine saubere App-Auslieferung.

Die Fragensammlungen bleiben serverseitig. Eine neue Frage ist damit eine Serveränderung und
keine neue APK — das ist eines der Ziele.

## Was offen bleibt

- Welche Datenbank: Für eine Partie unter Freunden auf einem Host reicht SQLite mit
  WAL-Modus. Das ist die Empfehlung, solange nicht viele Partien gleichzeitig laufen.
- Wo genau gehostet wird und unter welcher Adresse.
- Ob die iOS-Fassung kommt. Sie braucht ein Apple-Entwicklerkonto und einen Mac zum Bauen;
  der Code ist davon nicht betroffen.
- Ob der Admin-Bereich mitwandert oder vorerst in der PHP-Fassung bleibt.
