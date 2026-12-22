# blindspot

## Running

Needs Node 26 (see `.nvmrc`).

- `npm install && npm start` builds everything and serves Blindspot on port 8888: the Host Console at `http://127.0.0.1:8888/host`, the Board at `http://127.0.0.1:8888/board`, and the Player Controller at `/play` on the laptop's LAN IP.
- `npm run dev` runs the Angular dev server with live reload at `http://127.0.0.1:4200`, proxying `/api` and `/socket.io` to the server on port 8888.
- `npm test`, `npm run typecheck`, `npm run lint` and `npm run format:check` run from the root.
