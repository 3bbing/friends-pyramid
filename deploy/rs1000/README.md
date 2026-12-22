# Friends Pyramid auf rs1000

Das Spiel läuft auf rs1000 (`duogo.de`) als Container hinter Caddy unter
<https://pyramid.duogo.de>. Es läuft nicht dauerhaft. Vor dem Spieleabend starten,
danach stoppen. Der Container startet nach einem Neustart des Servers nicht von selbst.

## Einmalig einrichten

```bash
ssh rs1000
git clone https://github.com/3bbing/friends-pyramid.git ~/git/friends-pyramid
cd ~/git/friends-pyramid
./deploy/rs1000/deploy.sh up
./deploy/rs1000/deploy.sh caddy
```

`caddy` hängt den Block aus `deploy/rs1000/Caddyfile` an `/etc/caddy/Caddyfile` an, legt
vorher eine Sicherung an, prüft die Konfiguration und lädt Caddy neu. Ein DNS-Eintrag ist
nicht nötig, `*.duogo.de` zeigt schon auf rs1000. Quelle der Wahrheit für das Caddyfile ist
das Cockpit (`deploy/rs1000/Caddyfile` dort). Den Block also auch dort eintragen.

## Spieleabend

```bash
ssh rs1000 '~/git/friends-pyramid/deploy/rs1000/deploy.sh up'     # holt den Stand, baut, startet
ssh rs1000 '~/git/friends-pyramid/deploy/rs1000/deploy.sh down'   # danach
```

Weitere Befehle: `status`, `logs [n]`. Der Branch ist per `BRANCH=...` wählbar, Standard ist
`feat/rewrite`. Der Container bindet nur `127.0.0.1:8750` (`PYRAMID_PORT` ändert das).

Die Partien liegen im Docker-Volume `friends-pyramid_pyramid-data` und überstehen `down`.
Neue Fragen: Datei nach `questions/` legen, committen, `up` ausführen. Keine neue APK nötig.

## APK für diesen Server

Auf dem Mac, mit dem JDK aus Android Studio:

```bash
export VITE_API_BASE_URL=https://pyramid.duogo.de
npm run build -w app
cd app && npx cap sync android && cd android
JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" \
ANDROID_HOME="$HOME/Library/Android/sdk" ./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```
