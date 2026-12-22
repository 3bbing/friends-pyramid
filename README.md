# Friends Pyramid

Neubau des Partyspiels mit React, Node, SQLite und WebSocket. Die alte PHP-Fassung bleibt vorerst im Repository.

## Entwicklung

Node 22 oder neuer wird benötigt.

```sh
npm install
npm run dev
```

Der Vite-Client läuft unter `http://localhost:5173`, der Server unter `http://localhost:3000`. `npm test` prüft beide Arbeitsbereiche.

## Build

```sh
npm run build
npm run start -w server
```

Weitere Hinweise zum Spielen im LAN und zum Android-Build folgen mit der Implementierung.
