/**
 * Tiny WebSocket relay for TML 2D↔3D (+ multiplayer) sync.
 * Binds localhost only. Caches switch positions + per-client train poses.
 */
import { createServer } from "node:http";
import { WebSocketServer } from "ws";

const HOST = "127.0.0.1";
const PORT = Number(process.env.TML_SYNC_PORT || 8787);
const DEFAULT_ROOM = "tml";

/** @typedef {"normal" | "reverse"} SwitchPosition */

/**
 * @typedef {{
 *   trackId: string,
 *   chainage: number,
 *   speed: number,
 *   throttle?: number,
 * }} TrainPose
 */

/**
 * @typedef {{
 *   positions: Record<string, SwitchPosition>,
 *   trains: Record<string, TrainPose>,
 *   seq: number,
 *   clients: Set<import("ws").WebSocket>,
 * }} Room
 */

/** @type {Map<string, Room>} */
const rooms = new Map();

function getRoom(roomId) {
  let room = rooms.get(roomId);
  if (!room) {
    room = {
      positions: Object.create(null),
      trains: Object.create(null),
      seq: 0,
      clients: new Set(),
    };
    rooms.set(roomId, room);
  }
  return room;
}

function peerCount(room) {
  return room.clients.size;
}

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function broadcast(room, msg, except = null) {
  const raw = JSON.stringify(msg);
  for (const peer of room.clients) {
    if (peer === except) continue;
    if (peer.readyState === 1) peer.send(raw);
  }
}

function broadcastPeers(room) {
  broadcast(room, { type: "peers", peerCount: peerCount(room) });
}

function firstTrain(trains) {
  for (const [from, pose] of Object.entries(trains)) {
    return { ...pose, from };
  }
  return undefined;
}

function welcomePayload(room, clientId, roomId) {
  return {
    type: "welcome",
    clientId,
    seq: room.seq,
    positions: { ...room.positions },
    trains: { ...room.trains },
    train: firstTrain(room.trains),
    peerCount: peerCount(room),
    roomId,
  };
}

const httpServer = createServer((_req, res) => {
  res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
  res.end("tml-sync ok\n");
});

const wss = new WebSocketServer({ server: httpServer });

wss.on("connection", (ws) => {
  /** @type {{ clientId: string, role: string, roomId: string } | null} */
  let meta = null;

  ws.on("message", (data) => {
    let msg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== "string") return;

    if (msg.type === "hello") {
      const clientId =
        typeof msg.clientId === "string" && msg.clientId
          ? msg.clientId
          : `anon-${Math.random().toString(36).slice(2, 8)}`;
      const role = typeof msg.role === "string" ? msg.role : "unknown";
      const roomId =
        typeof msg.roomId === "string" && msg.roomId
          ? msg.roomId
          : DEFAULT_ROOM;

      if (meta) {
        const prev = getRoom(meta.roomId);
        prev.clients.delete(ws);
        if (prev.trains[meta.clientId]) {
          delete prev.trains[meta.clientId];
          broadcast(prev, { type: "train:leave", clientId: meta.clientId });
        }
        broadcastPeers(prev);
      }

      meta = { clientId, role, roomId };
      ws.clientId = clientId;
      const room = getRoom(roomId);
      room.clients.add(ws);
      send(ws, welcomePayload(room, clientId, roomId));
      broadcastPeers(room);
      console.info(
        `[join] ${clientId} role=${role} room=${roomId} peers=${peerCount(room)}`,
      );
      return;
    }

    if (!meta) return;
    const room = getRoom(meta.roomId);

    if (msg.type === "switch:set") {
      if (typeof msg.switchId !== "string") return;
      if (msg.position !== "normal" && msg.position !== "reverse") return;
      room.seq += 1;
      room.positions[msg.switchId] = msg.position;
      broadcast(
        room,
        {
          type: "switch:set",
          switchId: msg.switchId,
          position: msg.position,
          seq: room.seq,
          from: meta.clientId,
        },
        ws,
      );
      return;
    }

    if (msg.type === "train:pose") {
      if (typeof msg.trackId !== "string") return;
      if (typeof msg.chainage !== "number") return;
      if (typeof msg.speed !== "number") return;
      const pose = {
        trackId: msg.trackId,
        chainage: msg.chainage,
        speed: msg.speed,
        throttle: typeof msg.throttle === "number" ? msg.throttle : undefined,
      };
      room.trains[meta.clientId] = pose;
      broadcast(
        room,
        {
          type: "train:pose",
          ...pose,
          from: meta.clientId,
        },
        ws,
      );
      return;
    }

    if (msg.type === "sync:request") {
      send(ws, welcomePayload(room, meta.clientId, meta.roomId));
    }
  });

  ws.on("close", () => {
    if (!meta) return;
    const room = getRoom(meta.roomId);
    room.clients.delete(ws);
    if (room.trains[meta.clientId]) {
      delete room.trains[meta.clientId];
      broadcast(room, { type: "train:leave", clientId: meta.clientId });
    }
    broadcastPeers(room);
    console.info(
      `[leave] ${meta.clientId} room=${meta.roomId} peers=${peerCount(room)}`,
    );
    if (
      room.clients.size === 0 &&
      room.seq === 0 &&
      Object.keys(room.trains).length === 0
    ) {
      rooms.delete(meta.roomId);
    }
  });
});

httpServer.listen(PORT, HOST, () => {
  console.info(
    `tml-sync listening on ws://${HOST}:${PORT} (room default="${DEFAULT_ROOM}")`,
  );
});
