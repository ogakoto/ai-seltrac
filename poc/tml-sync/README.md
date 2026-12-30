# TML Sync

Local WebSocket hub for linking **tml-track-sim** (2D map) and **tml-drive-3d**
(3D drive) across browser tabs. Caches switch positions and the last train pose
per room so late joiners catch up. Bound to `127.0.0.1` only (POC).

## Run

```bash
cd poc/tml-sync
npm install
npm run dev
```

Default URL: `ws://127.0.0.1:8787` (override with `TML_SYNC_PORT`).

Then start both apps:

```bash
# terminal 2
cd poc/tml-track-sim && npm run dev

# terminal 3
cd poc/tml-drive-3d && npm run dev
```

Throw a switch in either tab — both UIs update. Drive in 3D — the 2D map follows
the train when linked.

## Protocol (summary)

| Message | Direction | Purpose |
| --- | --- | --- |
| `hello` | client → hub | Register `clientId`, `role`, optional `roomId` |
| `welcome` | hub → client | Snapshot: `seq`, `positions`, optional `train` |
| `switch:set` | both ways | Throw a point (hub assigns `seq`, LWW) |
| `train:pose` | 3D → hub → peers | Per-client pose (~15 Hz); hub stores one entry per `clientId` |
| `train:leave` | hub → peers | Client disconnected; drop that train |
| `welcome.trains` | hub → client | Snapshot of all trains in the room |
| `peers` | hub → clients | Peer count updates |

Multiple `drive3d` tabs each own a train mesh (local + tinted remotes). Restart
`npm run dev` here after pulling so the hub serves multi-train messages.

Shared client types live in `../tml-track-sim/src/sync/`.
