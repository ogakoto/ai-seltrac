import type { SwitchPosition } from "../network/trackNetwork";
import {
  DEFAULT_ROOM_ID,
  DEFAULT_SYNC_URL,
  parseSyncMessage,
  type ClientRole,
  type ClientToHub,
  type HubToClient,
  type TrainPosePayload,
} from "./protocol";

export interface SyncClientOptions {
  role: ClientRole;
  url?: string;
  roomId?: string;
  clientId?: string;
}

export interface SyncStatus {
  connected: boolean;
  peerCount: number;
  roomId: string;
}

export type SyncHandlers = {
  onStatus?: (status: SyncStatus) => void;
  onWelcome?: (msg: Extract<HubToClient, { type: "welcome" }>) => void;
  onSwitchSet?: (
    msg: Extract<HubToClient, { type: "switch:set" }>,
  ) => void;
  onTrainPose?: (
    msg: Extract<HubToClient, { type: "train:pose" }>,
  ) => void;
  onTrainLeave?: (
    msg: Extract<HubToClient, { type: "train:leave" }>,
  ) => void;
};

function newClientId(role: ClientRole): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${role}-${rand}`;
}

/**
 * Browser WebSocket client for the tml-sync hub.
 * Ignores messages tagged with our own `from` (anti-echo).
 */
export class SyncClient {
  readonly clientId: string;
  readonly role: ClientRole;
  readonly roomId: string;
  readonly url: string;

  private ws: WebSocket | null = null;
  private handlers: SyncHandlers = {};
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  private peerCount = 0;
  private lastSwitchSeq = 0;

  constructor(opts: SyncClientOptions) {
    this.role = opts.role;
    this.url = opts.url ?? DEFAULT_SYNC_URL;
    this.roomId = opts.roomId ?? DEFAULT_ROOM_ID;
    this.clientId = opts.clientId ?? newClientId(opts.role);
  }

  get connected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  get status(): SyncStatus {
    return {
      connected: this.connected,
      peerCount: this.peerCount,
      roomId: this.roomId,
    };
  }

  get switchSeq(): number {
    return this.lastSwitchSeq;
  }

  setHandlers(handlers: SyncHandlers): void {
    this.handlers = handlers;
  }

  connect(): void {
    this.closed = false;
    this.openSocket();
  }

  disconnect(): void {
    this.closed = true;
    if (this.reconnectTimer != null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
    this.emitStatus();
  }

  /** Local throw already applied; publish to peers via hub. */
  sendSwitchSet(switchId: string, position: SwitchPosition): void {
    this.send({
      type: "switch:set",
      switchId,
      position,
      from: this.clientId,
    });
  }

  sendTrainPose(pose: TrainPosePayload): void {
    this.send({
      type: "train:pose",
      ...pose,
      from: this.clientId,
    });
  }

  requestSync(): void {
    this.send({ type: "sync:request", from: this.clientId });
  }

  /** Returns true if this seq should be applied (LWW). */
  acceptSwitchSeq(seq: number): boolean {
    if (seq <= this.lastSwitchSeq) return false;
    this.lastSwitchSeq = seq;
    return true;
  }

  noteSwitchSeq(seq: number): void {
    if (seq > this.lastSwitchSeq) this.lastSwitchSeq = seq;
  }

  private openSocket(): void {
    if (this.closed) return;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    const ws = new WebSocket(this.url);
    this.ws = ws;

    ws.addEventListener("open", () => {
      this.send({
        type: "hello",
        clientId: this.clientId,
        role: this.role,
        roomId: this.roomId,
      });
      this.emitStatus();
    });

    ws.addEventListener("message", (ev) => {
      if (typeof ev.data !== "string") return;
      const msg = parseSyncMessage(ev.data);
      if (!msg) return;
      this.handleHubMessage(msg as HubToClient);
    });

    ws.addEventListener("close", () => {
      this.ws = null;
      this.emitStatus();
      this.scheduleReconnect();
    });

    ws.addEventListener("error", () => {
      // close handler schedules reconnect
      ws.close();
    });
  }

  private handleHubMessage(msg: HubToClient): void {
    if ("from" in msg && msg.from === this.clientId) return;

    switch (msg.type) {
      case "welcome":
        this.peerCount = msg.peerCount;
        this.noteSwitchSeq(msg.seq);
        this.emitStatus();
        this.handlers.onWelcome?.(msg);
        break;
      case "switch:set":
        if (!this.acceptSwitchSeq(msg.seq)) return;
        this.handlers.onSwitchSet?.(msg);
        break;
      case "train:pose":
        this.handlers.onTrainPose?.(msg);
        break;
      case "train:leave":
        this.handlers.onTrainLeave?.(msg);
        break;
      case "peers":
        this.peerCount = msg.peerCount;
        this.emitStatus();
        break;
      default:
        break;
    }
  }

  private send(msg: ClientToHub): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(msg));
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer != null) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, 1500);
  }

  private emitStatus(): void {
    this.handlers.onStatus?.(this.status);
  }
}
