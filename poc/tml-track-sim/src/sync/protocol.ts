import type { SwitchPosition } from "../network/trackNetwork";

export type ClientRole = "map2d" | "drive3d";

export const DEFAULT_SYNC_URL = "ws://127.0.0.1:8787";
export const DEFAULT_ROOM_ID = "tml";

export interface TrainPosePayload {
  trackId: string;
  chainage: number;
  speed: number;
  throttle?: number;
}

/** Messages sent by browser clients to the hub. */
export type ClientToHub =
  | {
      type: "hello";
      clientId: string;
      role: ClientRole;
      roomId?: string;
    }
  | {
      type: "switch:set";
      switchId: string;
      position: SwitchPosition;
      from: string;
    }
  | (TrainPosePayload & {
      type: "train:pose";
      from: string;
    })
  | {
      type: "sync:request";
      from: string;
    };

/** Messages sent by the hub to browser clients. */
export type HubToClient =
  | {
      type: "welcome";
      clientId: string;
      seq: number;
      positions: Record<string, SwitchPosition>;
      /** @deprecated prefer `trains` — kept for older clients */
      train?: TrainPosePayload & { from?: string };
      /** All known trains keyed by owning clientId. */
      trains: Record<string, TrainPosePayload>;
      peerCount: number;
      roomId: string;
    }
  | {
      type: "switch:set";
      switchId: string;
      position: SwitchPosition;
      seq: number;
      from: string;
    }
  | (TrainPosePayload & {
      type: "train:pose";
      from: string;
    })
  | {
      type: "train:leave";
      clientId: string;
    }
  | {
      type: "peers";
      peerCount: number;
    };

export type SyncMessage = ClientToHub | HubToClient;

export function parseSyncMessage(raw: string): SyncMessage | null {
  try {
    const msg = JSON.parse(raw) as SyncMessage;
    if (!msg || typeof msg !== "object" || typeof msg.type !== "string") {
      return null;
    }
    return msg;
  } catch {
    return null;
  }
}
