/// <reference types="vite/client" />

declare module "*.csv?raw" {
  const content: string;
  export default content;
}

declare module "@tml-network-json" {
  import type { SerializedTrackNetwork } from "@tml/network/serializeNetwork";
  const data: SerializedTrackNetwork;
  export default data;
}

interface ImportMetaEnv {
  readonly VITE_TML_DATA?: "live" | "prebuilt" | "stub";
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
