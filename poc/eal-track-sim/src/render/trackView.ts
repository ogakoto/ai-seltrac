import type { AlignmentModel } from "../geometry/alignment";
import { leftNormal } from "../geometry/math";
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
    sy: height / 2 - (y - cam.y) * cam.scale, // Y up in world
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

const ELEMENT_COLORS: Record<string, string> = {
  straight: "#6b7280",
  clothoid: "#c45c26",
  arc: "#1f6f8b",
};

export function drawScene(
  ctx: CanvasRenderingContext2D,
  alignment: AlignmentModel,
  train: TrainState,
  cam: Camera,
  opts: { showLabels: boolean; t: number },
): void {
  const { width, height } = ctx.canvas;
  ctx.clearRect(0, 0, width, height);

  // Atmospheric ground
  const g = ctx.createLinearGradient(0, 0, width, height);
  g.addColorStop(0, "#e7e2d6");
  g.addColorStop(0.55, "#d9e0e4");
  g.addColorStop(1, "#cfd8de");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);

  drawGrid(ctx, cam, width, height);
  drawBallast(ctx, alignment, cam, width, height);
  drawRails(ctx, alignment, cam, width, height);
  if (opts.showLabels) {
    drawControlPoints(ctx, alignment, cam, width, height);
  }
  drawTrain(ctx, alignment, train, cam, width, height, opts.t);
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

function drawBallast(
  ctx: CanvasRenderingContext2D,
  alignment: AlignmentModel,
  cam: Camera,
  width: number,
  height: number,
): void {
  const half = 2.2;
  ctx.beginPath();
  for (let i = 0; i < alignment.samples.length; i++) {
    const p = alignment.samples[i];
    const n = leftNormal(p.heading);
    const x = p.x + n.x * half;
    const y = p.y + n.y * half;
    const s = worldToScreen(cam, width, height, x, y);
    if (i === 0) ctx.moveTo(s.sx, s.sy);
    else ctx.lineTo(s.sx, s.sy);
  }
  for (let i = alignment.samples.length - 1; i >= 0; i--) {
    const p = alignment.samples[i];
    const n = leftNormal(p.heading);
    const x = p.x - n.x * half;
    const y = p.y - n.y * half;
    const s = worldToScreen(cam, width, height, x, y);
    ctx.lineTo(s.sx, s.sy);
  }
  ctx.closePath();
  ctx.fillStyle = "rgba(72, 68, 62, 0.35)";
  ctx.fill();
}

function drawRails(
  ctx: CanvasRenderingContext2D,
  alignment: AlignmentModel,
  cam: Camera,
  width: number,
  height: number,
): void {
  // Centerline colored by element
  let i = 0;
  while (i < alignment.samples.length - 1) {
    const el = alignment.elements[alignment.samples[i].elementIndex];
    const color = ELEMENT_COLORS[el.kind] ?? "#444";
    ctx.beginPath();
    const start = worldToScreen(
      cam,
      width,
      height,
      alignment.samples[i].x,
      alignment.samples[i].y,
    );
    ctx.moveTo(start.sx, start.sy);
    let j = i + 1;
    while (
      j < alignment.samples.length &&
      alignment.samples[j].elementIndex === alignment.samples[i].elementIndex
    ) {
      const s = worldToScreen(
        cam,
        width,
        height,
        alignment.samples[j].x,
        alignment.samples[j].y,
      );
      ctx.lineTo(s.sx, s.sy);
      j++;
    }
    // include first point of next element for continuity
    if (j < alignment.samples.length) {
      const s = worldToScreen(
        cam,
        width,
        height,
        alignment.samples[j].x,
        alignment.samples[j].y,
      );
      ctx.lineTo(s.sx, s.sy);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, cam.scale * 0.35);
    ctx.lineJoin = "round";
    ctx.stroke();
    i = Math.max(j, i + 1);
  }

  // Twin rails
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
    ctx.strokeStyle = "rgba(28, 32, 36, 0.85)";
    ctx.lineWidth = Math.max(1.2, cam.scale * 0.12);
    ctx.stroke();
  }
}

function drawControlPoints(
  ctx: CanvasRenderingContext2D,
  alignment: AlignmentModel,
  cam: Camera,
  width: number,
  height: number,
): void {
  ctx.save();
  ctx.font = "600 11px 'IBM Plex Mono', monospace";
  for (const p of alignment.controlLocal) {
    const s = worldToScreen(cam, width, height, p.x, p.y);
    ctx.fillStyle = "#1a1f24";
    ctx.beginPath();
    ctx.arc(s.sx, s.sy, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(26, 31, 36, 0.8)";
    ctx.fillText(p.type, s.sx + 8, s.sy - 6);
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
): void {
  const pose = alignment.poseAt(train.chainage);
  const s = worldToScreen(cam, width, height, pose.x, pose.y);
  const len = Math.max(18, cam.scale * 8);
  const wid = Math.max(8, cam.scale * 2.6);

  ctx.save();
  ctx.translate(s.sx, s.sy);
  // Screen rotation: world heading from +X, screen Y is flipped
  ctx.rotate(-pose.heading);

  // Soft pulse shadow
  const pulse = 0.35 + 0.15 * Math.sin(t * 3);
  ctx.fillStyle = `rgba(196, 92, 38, ${pulse})`;
  ctx.beginPath();
  ctx.ellipse(0, 0, len * 0.7, wid * 1.1, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#1f2a32";
  ctx.strokeStyle = "#f0ebe3";
  ctx.lineWidth = 1.5;
  roundRect(ctx, -len / 2, -wid / 2, len, wid, 3);
  ctx.fill();
  ctx.stroke();

  // Cab window toward +chainage (nose)
  ctx.fillStyle = "#f2b705";
  ctx.fillRect(len / 2 - len * 0.22, -wid * 0.28, len * 0.16, wid * 0.56);

  ctx.restore();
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
