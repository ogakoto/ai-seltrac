import type { AlignmentModel } from "../geometry/alignment";
import { leftNormal } from "../geometry/math";
import type { TrackNetwork } from "../network/trackNetwork";
import type { TrainState } from "../sim/train";

const GAUGE = 1.435;
const RAIL_HALF = GAUGE / 2;

export interface Camera {
  x: number;
  y: number;
  scale: number; // px per metre
}

export function fitCamera(
  alignment: AlignmentModel,
  width: number,
  height: number,
  pad = 48,
): Camera {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of alignment.samples) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const w = Math.max(maxX - minX, 1);
  const h = Math.max(maxY - minY, 1);
  const scale = Math.min((width - pad * 2) / w, (height - pad * 2) / h);
  return {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
    scale,
  };
}

function worldToScreen(
  cam: Camera,
  width: number,
  height: number,
  x: number,
  y: number,
): { sx: number; sy: number } {
  return {
    sx: width / 2 + (x - cam.x) * cam.scale,
    sy: height / 2 - (y - cam.y) * cam.scale,
  };
}

export function screenToWorld(
  cam: Camera,
  width: number,
  height: number,
  sx: number,
  sy: number,
): { x: number; y: number } {
  return {
    x: cam.x + (sx - width / 2) / cam.scale,
    y: cam.y - (sy - height / 2) / cam.scale,
  };
}

const TRACK_STYLE: Record<
  string,
  { center: string; ballast: string; dim: string }
> = {
  TML_Down: { center: "#1f6f8b", ballast: "rgba(31,111,139,0.22)", dim: "rgba(31,111,139,0.35)" },
  TML_Up: { center: "#c45c26", ballast: "rgba(196,92,38,0.18)", dim: "rgba(196,92,38,0.32)" },
};

function styleFor(id: string) {
  return (
    TRACK_STYLE[id] ?? {
      center: "#6b7280",
      ballast: "rgba(72,68,62,0.2)",
      dim: "rgba(107,114,128,0.35)",
    }
  );
}

export type ChainageLabelMode = "internal" | "raw";

/** Visual weight for a track: highlight = selected in legend, dim = filtered out. */
export type TrackEmphasis = "highlight" | "active" | "normal" | "dim";

export function trackColor(id: string): string {
  return styleFor(id).center;
}

export function drawScene(
  ctx: CanvasRenderingContext2D,
  network: TrackNetwork,
  train: TrainState,
  cam: Camera,
  opts: {
    showLabels: boolean;
    t: number;
    chainageMode?: ChainageLabelMode;
    /** When non-empty, only these tracks are emphasized; others are dimmed. */
    highlightedTracks?: ReadonlySet<string>;
    /** Sheet points (incl. EQN) keyed by alignment name — used in raw mode. */
    sheetPointsByTrack?: Record<
      string,
      {
        type: string;
        chainage: number;
        rawChainage?: number;
        chainagePrefix?: string;
      }[]
    >;
    /** Other players' trains (multiplayer). */
    remoteTrains?: ReadonlyArray<TrainState & { id?: string }>;
    /** When true, skip drawing the local `train` (map follows remotes only). */
    hideLocalTrain?: boolean;
  },
): void {
  const { width, height } = ctx.canvas;
  ctx.clearRect(0, 0, width, height);

  const g = ctx.createLinearGradient(0, 0, width, height);
  g.addColorStop(0, "#e7e2d6");
  g.addColorStop(0.55, "#d9e0e4");
  g.addColorStop(1, "#cfd8de");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);

  drawGrid(ctx, cam, width, height);

  const filter = opts.highlightedTracks;
  const filtering = !!filter && filter.size > 0;

  // Train occupancy does not restyle tracks (multiplayer remotes would flicker).
  const emphasisOf = (id: string): TrackEmphasis => {
    if (filtering) return filter!.has(id) ? "highlight" : "dim";
    return "normal";
  };

  // Dim first, then highlighted on top when filtering
  const order = [...network.trackOrder].sort((a, b) => {
    const rank = (id: string) => (emphasisOf(id) === "highlight" ? 1 : 0);
    return rank(a) - rank(b);
  });
  for (const id of order) {
    drawTrack(ctx, network.tracks[id], cam, width, height, emphasisOf(id));
  }

  drawSwitches(ctx, network, train, cam, width, height, opts.t);

  const mode = opts.chainageMode ?? "internal";
  if (opts.showLabels && cam.scale > 0.35) {
    for (const id of order) {
      const emph = emphasisOf(id);
      if (emph === "dim") continue;
      const strong = emph === "highlight" || emph === "active";
      drawControlPoints(
        ctx,
        network.tracks[id],
        cam,
        width,
        height,
        strong,
        mode,
      );
      if (mode === "raw" && opts.sheetPointsByTrack?.[id]) {
        drawEqnPoints(
          ctx,
          network.tracks[id],
          opts.sheetPointsByTrack[id],
          cam,
          width,
          height,
          strong,
        );
      }
    }
  }

  if (!opts.hideLocalTrain && (!filtering || filter!.has(train.trackId))) {
    drawTrain(
      ctx,
      network.tracks[train.trackId],
      train,
      cam,
      width,
      height,
      opts.t,
    );
  }
  if (opts.remoteTrains?.length) {
    for (const rt of opts.remoteTrains) {
      if (filtering && !filter!.has(rt.trackId)) continue;
      drawTrain(
        ctx,
        network.tracks[rt.trackId],
        rt,
        cam,
        width,
        height,
        opts.t,
        "#3d8bfd",
      );
    }
  }
  drawCompass(ctx, width, height);
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  width: number,
  height: number,
): void {
  const step = cam.scale > 4 ? 10 : cam.scale > 1.5 ? 25 : 50;
  ctx.save();
  ctx.strokeStyle = "rgba(40, 55, 65, 0.08)";
  ctx.lineWidth = 1;

  const topLeft = screenToWorld(cam, width, height, 0, 0);
  const botRight = screenToWorld(cam, width, height, width, height);
  const x0 = Math.floor(topLeft.x / step) * step;
  const y0 = Math.floor(botRight.y / step) * step;

  for (let x = x0; x <= botRight.x + step; x += step) {
    const a = worldToScreen(cam, width, height, x, botRight.y);
    const b = worldToScreen(cam, width, height, x, topLeft.y);
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy);
    ctx.lineTo(b.sx, b.sy);
    ctx.stroke();
  }
  for (let y = y0; y <= topLeft.y + step; y += step) {
    const a = worldToScreen(cam, width, height, topLeft.x, y);
    const b = worldToScreen(cam, width, height, botRight.x, y);
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy);
    ctx.lineTo(b.sx, b.sy);
    ctx.stroke();
  }
  ctx.restore();
}

function drawTrack(
  ctx: CanvasRenderingContext2D,
  alignment: AlignmentModel,
  cam: Camera,
  width: number,
  height: number,
  emphasis: TrackEmphasis,
): void {
  if (!alignment?.samples.length) return;
  const style = styleFor(alignment.name);
  const strong = emphasis === "highlight" || emphasis === "active";
  const dimmed = emphasis === "dim";
  const alpha = emphasis === "highlight" ? 1 : strong ? 1 : dimmed ? 0.12 : 0.55;

  // Ballast
  const half =
    emphasis === "highlight" ? 2.4 : strong ? 2.0 : dimmed ? 1.0 : 1.4;
  ctx.beginPath();
  for (let i = 0; i < alignment.samples.length; i++) {
    const p = alignment.samples[i];
    const n = leftNormal(p.heading);
    const s = worldToScreen(cam, width, height, p.x + n.x * half, p.y + n.y * half);
    if (i === 0) ctx.moveTo(s.sx, s.sy);
    else ctx.lineTo(s.sx, s.sy);
  }
  for (let i = alignment.samples.length - 1; i >= 0; i--) {
    const p = alignment.samples[i];
    const n = leftNormal(p.heading);
    const s = worldToScreen(cam, width, height, p.x - n.x * half, p.y - n.y * half);
    ctx.lineTo(s.sx, s.sy);
  }
  ctx.closePath();
  ctx.fillStyle = style.ballast;
  ctx.globalAlpha = alpha;
  ctx.fill();
  ctx.globalAlpha = 1;

  // Halo behind highlighted centerline for tracing
  if (emphasis === "highlight") {
    ctx.beginPath();
    for (let k = 0; k < alignment.samples.length; k++) {
      const p = alignment.samples[k];
      const s = worldToScreen(cam, width, height, p.x, p.y);
      if (k === 0) ctx.moveTo(s.sx, s.sy);
      else ctx.lineTo(s.sx, s.sy);
    }
    ctx.strokeStyle = "rgba(255, 252, 247, 0.9)";
    ctx.lineWidth = Math.max(6, cam.scale * 0.9);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();
  }

  // Centerline
  ctx.beginPath();
  for (let k = 0; k < alignment.samples.length; k++) {
    const p = alignment.samples[k];
    const s = worldToScreen(cam, width, height, p.x, p.y);
    if (k === 0) ctx.moveTo(s.sx, s.sy);
    else ctx.lineTo(s.sx, s.sy);
  }
  ctx.strokeStyle = strong ? style.center : style.dim;
  ctx.globalAlpha = dimmed ? 0.35 : 1;
  const lw =
    emphasis === "highlight"
      ? Math.max(3.2, cam.scale * 0.55)
      : strong
        ? Math.max(2.2, cam.scale * 0.4)
        : dimmed
          ? Math.max(1, cam.scale * 0.12)
          : Math.max(1.4, cam.scale * 0.22);
  ctx.lineWidth = lw;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.globalAlpha = 1;

  if ((strong || cam.scale > 0.8) && !dimmed) {
    for (const side of [-RAIL_HALF, RAIL_HALF]) {
      ctx.beginPath();
      for (let k = 0; k < alignment.samples.length; k++) {
        const p = alignment.samples[k];
        const n = leftNormal(p.heading);
        const s = worldToScreen(
          cam,
          width,
          height,
          p.x + n.x * side,
          p.y + n.y * side,
        );
        if (k === 0) ctx.moveTo(s.sx, s.sy);
        else ctx.lineTo(s.sx, s.sy);
      }
      ctx.strokeStyle = strong
        ? "rgba(28, 32, 36, 0.85)"
        : "rgba(28, 32, 36, 0.35)";
      ctx.lineWidth = Math.max(1, cam.scale * 0.1);
      ctx.stroke();
    }
  }
}

function drawSwitches(
  ctx: CanvasRenderingContext2D,
  network: TrackNetwork,
  train: TrainState,
  cam: Camera,
  width: number,
  height: number,
  t: number,
): void {
  ctx.save();
  ctx.font = "700 10px 'IBM Plex Mono', monospace";
  for (const sw of network.switches) {
    const pos = network.positions[sw.id] ?? "normal";
    const reversed = pos === "reverse";
    const s = worldToScreen(cam, width, height, sw.x, sw.y);
    const r = Math.max(6, Math.min(14, cam.scale * 2.5));

    const nearTrain =
      hypotScreen(s.sx, s.sy, width, height, network, train, cam) < 90;
    const pulse = nearTrain ? 0.55 + 0.25 * Math.sin(t * 4) : 0.9;

    ctx.beginPath();
    ctx.arc(s.sx, s.sy, r + 3, 0, Math.PI * 2);
    ctx.fillStyle = reversed
      ? `rgba(196, 92, 38, ${0.25 * pulse})`
      : `rgba(31, 111, 139, ${0.2 * pulse})`;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(s.sx, s.sy, r, 0, Math.PI * 2);
    ctx.fillStyle = reversed ? "#c45c26" : "#1f6f8b";
    ctx.fill();
    ctx.strokeStyle = "#f7f3ec";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#f7f3ec";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(reversed ? "R" : "N", s.sx, s.sy + 0.5);

    if (cam.scale > 0.25) {
      ctx.fillStyle = "rgba(26,31,36,0.85)";
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      const label = sw.name.replace(/^TML_/, "");
      ctx.fillText(label, s.sx + r + 5, s.sy - 2);
      ctx.fillStyle = reversed ? "#c45c26" : "#1f6f8b";
      ctx.textBaseline = "top";
      ctx.fillText(reversed ? "REVERSE" : "NORMAL", s.sx + r + 5, s.sy + 2);
    }
  }
  ctx.restore();
}

function hypotScreen(
  sx: number,
  sy: number,
  width: number,
  height: number,
  network: TrackNetwork,
  train: TrainState,
  cam: Camera,
): number {
  const track = network.tracks[train.trackId];
  if (!track) return Infinity;
  const pose = track.poseAt(train.chainage);
  const p = worldToScreen(cam, width, height, pose.x, pose.y);
  return Math.hypot(p.sx - sx, p.sy - sy);
}

function formatPointChainage(
  p: {
    chainage: number;
    rawChainage?: number;
    chainagePrefix?: string;
  },
  mode: ChainageLabelMode,
): string {
  if (mode === "internal") return p.chainage.toFixed(2);
  const raw = p.rawChainage ?? p.chainage;
  const pref = (p.chainagePrefix ?? "").trim();
  return pref ? `${pref} ${raw.toFixed(2)}` : raw.toFixed(2);
}

function drawControlPoints(
  ctx: CanvasRenderingContext2D,
  alignment: AlignmentModel | undefined,
  cam: Camera,
  width: number,
  height: number,
  active = true,
  mode: ChainageLabelMode = "internal",
): void {
  if (!alignment) return;
  ctx.save();
  ctx.font = "600 10px 'IBM Plex Mono', monospace";
  for (const p of alignment.controlLocal) {
    const s = worldToScreen(cam, width, height, p.x, p.y);
    ctx.fillStyle = active ? "#1a1f24" : "rgba(26, 31, 36, 0.45)";
    ctx.beginPath();
    ctx.arc(s.sx, s.sy, active ? 3 : 2, 0, Math.PI * 2);
    ctx.fill();
    if (cam.scale > (active ? 0.9 : 2.5)) {
      ctx.fillStyle = active
        ? "rgba(26, 31, 36, 0.85)"
        : "rgba(26, 31, 36, 0.45)";
      const label = `${p.type} ${formatPointChainage(p, mode)}`;
      ctx.fillText(label, s.sx + 6, s.sy - 5);
    }
  }
  ctx.restore();
}

/** EQNBK / EQNAHD markers placed on the track at the continuous seam. */
function drawEqnPoints(
  ctx: CanvasRenderingContext2D,
  alignment: AlignmentModel | undefined,
  sheetPoints: {
    type: string;
    chainage: number;
    rawChainage?: number;
    chainagePrefix?: string;
  }[],
  cam: Camera,
  width: number,
  height: number,
  active: boolean,
): void {
  if (!alignment) return;
  ctx.save();
  ctx.font = "600 10px 'IBM Plex Mono', monospace";
  for (const p of sheetPoints) {
    if (p.type !== "EQNBK" && p.type !== "EQNAHD") continue;
    const pose = alignment.poseAt(p.chainage);
    const s = worldToScreen(cam, width, height, pose.x, pose.y);
    const r = active ? 5 : 4;
    ctx.fillStyle = p.type === "EQNBK" ? "#8a4b1a" : "#1f6f8b";
    ctx.beginPath();
    ctx.moveTo(s.sx, s.sy - r);
    ctx.lineTo(s.sx + r, s.sy);
    ctx.lineTo(s.sx, s.sy + r);
    ctx.lineTo(s.sx - r, s.sy);
    ctx.closePath();
    ctx.fill();
    if (cam.scale > (active ? 0.7 : 2)) {
      ctx.fillStyle = active
        ? "rgba(26, 31, 36, 0.9)"
        : "rgba(26, 31, 36, 0.5)";
      const label = `${p.type} ${formatPointChainage(p, "raw")}`;
      ctx.fillText(label, s.sx + 7, s.sy - 6);
    }
  }
  ctx.restore();
}

function drawTrain(
  ctx: CanvasRenderingContext2D,
  alignment: AlignmentModel,
  train: TrainState,
  cam: Camera,
  width: number,
  height: number,
  t: number,
  glow = "#c45c26",
): void {
  if (!alignment) return;
  const pose = alignment.poseAt(train.chainage);
  const s = worldToScreen(cam, width, height, pose.x, pose.y);
  const len = Math.max(18, cam.scale * 8);
  const wid = Math.max(8, cam.scale * 2.6);

  ctx.save();
  ctx.translate(s.sx, s.sy);
  ctx.rotate(-pose.heading);

  const pulse = 0.35 + 0.15 * Math.sin(t * 3);
  ctx.fillStyle = hexToRgba(glow, pulse);
  ctx.beginPath();
  ctx.ellipse(0, 0, len * 0.7, wid * 1.1, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#1f2a32";
  ctx.strokeStyle = "#f0ebe3";
  ctx.lineWidth = 1.5;
  roundRect(ctx, -len / 2, -wid / 2, len, wid, 3);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = glow;
  ctx.fillRect(len / 2 - len * 0.22, -wid * 0.28, len * 0.16, wid * 0.56);

  ctx.restore();
}

function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.replace(/(.)/g, "$1$1") : h, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Fit camera to one or more alignments (union bounds). */
export function fitCameraToTracks(
  tracks: AlignmentModel[],
  width: number,
  height: number,
  pad = 48,
): Camera | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let any = false;
  for (const alignment of tracks) {
    if (!alignment?.samples.length) continue;
    any = true;
    for (const p of alignment.samples) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  if (!any) return null;
  const w = Math.max(maxX - minX, 1);
  const h = Math.max(maxY - minY, 1);
  const scale = Math.min((width - pad * 2) / w, (height - pad * 2) / h);
  return {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
    scale: Math.min(40, Math.max(0.02, scale)),
  };
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawCompass(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  const x = width - 52;
  const y = height - 52;
  ctx.save();
  ctx.strokeStyle = "rgba(26, 31, 36, 0.45)";
  ctx.fillStyle = "rgba(26, 31, 36, 0.7)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, 18, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y + 12);
  ctx.lineTo(x, y - 14);
  ctx.stroke();
  ctx.font = "700 10px Manrope, sans-serif";
  ctx.fillText("N", x - 4, y - 18);
  ctx.restore();
}

/** Hit-test switches in screen space; returns switch id or null. */
export function hitSwitch(
  network: TrackNetwork,
  cam: Camera,
  width: number,
  height: number,
  sx: number,
  sy: number,
  radiusPx = 16,
): string | null {
  let best: { id: string; d: number } | null = null;
  for (const sw of network.switches) {
    const p = worldToScreen(cam, width, height, sw.x, sw.y);
    const d = Math.hypot(p.sx - sx, p.sy - sy);
    if (d <= radiusPx && (!best || d < best.d)) best = { id: sw.id, d };
  }
  return best?.id ?? null;
}
