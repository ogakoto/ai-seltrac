/**
 * Emit interactive canvas from .local/track_schematic_paths.json
 *   npx tsx scripts/emit_schematic_canvas.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const data = JSON.parse(
  readFileSync(
    new URL("../.local/track_schematic_paths.json", import.meta.url),
    "utf8",
  ),
);

const payload = {
  generatedAt: data.generatedAt,
  stepM: data.stepM,
  tracks: data.tracks,
  switches: data.switches,
  families: data.families,
  polylines: data.polylines,
  switchPts: data.switches.map((s) => [s[1], s[2]]),
};

const canvasDir =
  "C:/Users/Timo/.cursor/projects/e-Workspace-Github-ai-seltrac/canvases";
const out = join(canvasDir, "tml-track-schematic.canvas.tsx");
const familyOrder = [
  "TML_Up",
  "TML_Down",
  "TMC",
  "PHD",
  "HHS",
  "AUS",
  "Other",
];

const src = `/** TML plan-view track schematic from prepared alignments. */
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  H1,
  Pill,
  Row,
  Spacer,
  Stack,
  Stat,
  Text,
  useCanvasState,
  useHostTheme,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "cursor/canvas";

type Pt = [number, number];
type Poly = { n: string; f: string; d: Pt[] };

const DATA = ${JSON.stringify(payload)} as {
  generatedAt: string;
  stepM: number;
  tracks: number;
  switches: number;
  families: Record<string, number>;
  polylines: Poly[];
  switchPts: Pt[];
};

const FAMILY_ORDER = ${JSON.stringify(familyOrder)} as string[];

function familyColor(
  theme: ReturnType<typeof useHostTheme>,
  family: string,
  i: number,
): string {
  const seq = theme.chart.sequence;
  if (family === "TML_Up") return theme.accent.primary;
  if (family === "TML_Down") return theme.text.link;
  return seq[i % seq.length]!;
}

function bbox(polys: Poly[]) {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const pl of polys) {
    for (const [x, y] of pl.d) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return { minX, minY, maxX, maxY };
}

function pathD(pts: Pt[]): string {
  if (!pts.length) return "";
  let d = "M" + pts[0]![0]!.toFixed(1) + " " + (-pts[0]![1]!).toFixed(1);
  for (let i = 1; i < pts.length; i++) {
    d += "L" + pts[i]![0]!.toFixed(1) + " " + (-pts[i]![1]!).toFixed(1);
  }
  return d;
}

type ViewMode = "full" | "tmc";

export default function TmlTrackSchematic() {
  const theme = useHostTheme();
  const [mode, setMode] = useCanvasState<ViewMode>("view", "full");
  const [hover, setHover] = useState<string | null>(null);
  const [hidden, setHidden] = useCanvasState<string[]>("hiddenFamilies", []);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(
    null,
  );
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);

  const visible = useMemo(() => {
    const hide = new Set(hidden);
    let polys = DATA.polylines.filter((p) => !hide.has(p.f));
    if (mode === "tmc") {
      const tmc = DATA.polylines.filter((p) => p.f === "TMC");
      const b = bbox(tmc);
      const m = 80;
      const box = {
        minX: b.minX - m,
        minY: b.minY - m,
        maxX: b.maxX + m,
        maxY: b.maxY + m,
      };
      polys = polys
        .map((p) => ({
          ...p,
          d: p.d.filter(
            ([x, y]) =>
              x >= box.minX - 20 &&
              x <= box.maxX + 20 &&
              y >= box.minY - 20 &&
              y <= box.maxY + 20,
          ),
        }))
        .filter((p) => p.d.length >= 2);
    }
    return polys;
  }, [mode, hidden]);

  const bb = useMemo(() => bbox(visible), [visible]);
  const pad = mode === "tmc" ? 40 : 120;
  const vbX = bb.minX - pad;
  const vbY = -(bb.maxY + pad);
  const vbW = bb.maxX - bb.minX + pad * 2;
  const vbH = bb.maxY - bb.minY + pad * 2;

  const famIndex = useMemo(() => {
    const m = new Map<string, number>();
    FAMILY_ORDER.forEach((f, i) => m.set(f, i));
    return m;
  }, []);

  const toggleFam = (f: string) => {
    setHidden((prev) =>
      prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f],
    );
  };

  const onWheel = (e: {
    preventDefault: () => void;
    deltaY: number;
  }) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 0.9 : 1.1;
    setZoom((z) => Math.min(8, Math.max(0.4, z * factor)));
  };

  const svgStyle: CSSProperties = {
    width: "100%",
    height: 520,
    background: theme.bg.editor,
    border: "1px solid " + theme.stroke.tertiary,
    borderRadius: 6,
    cursor: drag.current ? "grabbing" : "grab",
    touchAction: "none",
  };

  const midX = (bb.minX + bb.maxX) / 2;
  const midY = -((bb.minY + bb.maxY) / 2);
  const tx = midX + pan.x - midX * zoom;
  const ty = midY + pan.y - midY * zoom;

  return (
    <Stack gap={16} style={{ padding: 16, maxWidth: 1100 }}>
      <Stack gap={4}>
        <H1>TML track schematic</H1>
        <Text tone="secondary">
          Plan view from prepared alignments (north up). Downsample{" "}
          {DATA.stepM} m. Source: tml_alignment.csv ·{" "}
          {DATA.generatedAt.slice(0, 10)}
        </Text>
      </Stack>

      <Row gap={12} style={{ flexWrap: "wrap" }}>
        <Stat value={String(DATA.tracks)} label="Tracks" />
        <Stat value={String(DATA.switches)} label="Switches" />
        <Stat
          value={String(Object.keys(DATA.families).length)}
          label="Families"
        />
      </Row>

      <Row gap={8} style={{ flexWrap: "wrap", alignItems: "center" }}>
        <Button
          variant={mode === "full" ? "primary" : "secondary"}
          onClick={() => {
            setMode("full");
            setPan({ x: 0, y: 0 });
            setZoom(1);
          }}
        >
          Full network
        </Button>
        <Button
          variant={mode === "tmc" ? "primary" : "secondary"}
          onClick={() => {
            setMode("tmc");
            setPan({ x: 0, y: 0 });
            setZoom(1);
          }}
        >
          Tai Wai Depot
        </Button>
        <Spacer />
        <Text tone="tertiary" size="small">
          Drag to pan · wheel to zoom · click legend to hide
        </Text>
      </Row>

      <Row gap={6} style={{ flexWrap: "wrap" }}>
        {FAMILY_ORDER.filter((f) => DATA.families[f]).map((f) => {
          const on = !hidden.includes(f);
          return (
            <Pill
              key={f}
              tone={on ? "info" : "neutral"}
              active={on}
              onClick={() => toggleFam(f)}
            >
              {f} ({DATA.families[f]})
            </Pill>
          );
        })}
      </Row>

      <Card>
        <CardHeader
          title={mode === "tmc" ? "Tai Wai Depot focus" : "Full network plan"}
          trailing={
            hover ? (
              <Text weight="medium">{hover}</Text>
            ) : (
              <Text tone="tertiary" size="small">
                Hover a track
              </Text>
            )
          }
        />
        <CardBody style={{ padding: 0 }}>
          <svg
            style={svgStyle}
            viewBox={vbX + " " + vbY + " " + vbW + " " + vbH}
            onWheel={onWheel as never}
            onPointerDown={(e) => {
              (e.target as Element).setPointerCapture?.(e.pointerId);
              drag.current = {
                x: e.clientX,
                y: e.clientY,
                ox: pan.x,
                oy: pan.y,
              };
            }}
            onPointerMove={(e) => {
              if (!drag.current) return;
              const dx =
                ((e.clientX - drag.current.x) * (vbW / 900)) / zoom;
              const dy =
                ((e.clientY - drag.current.y) * (vbH / 520)) / zoom;
              setPan({
                x: drag.current.ox + dx,
                y: drag.current.oy + dy,
              });
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
            role="img"
            aria-label="TML track plan schematic"
          >
            <g
              transform={
                "translate(" + tx + " " + ty + ") scale(" + zoom + ")"
              }
            >
              {visible.map((pl) => {
                const i = famIndex.get(pl.f) ?? 0;
                const stroke = familyColor(theme, pl.f, i);
                const main = pl.f === "TML_Up" || pl.f === "TML_Down";
                const active = hover === pl.n;
                return (
                  <path
                    key={pl.n}
                    d={pathD(pl.d)}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={(main ? 3.2 : 1.5) / zoom}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={hover && !active ? 0.28 : 1}
                    onPointerEnter={() => setHover(pl.n)}
                    onPointerLeave={() =>
                      setHover((h) => (h === pl.n ? null : h))
                    }
                  >
                    <title>{pl.n}</title>
                  </path>
                );
              })}
              {DATA.switchPts.map(([x, y], idx) => (
                <circle
                  key={idx}
                  cx={x}
                  cy={-y}
                  r={2.0 / zoom}
                  fill={theme.text.quaternary}
                />
              ))}
            </g>
          </svg>
        </CardBody>
      </Card>

      <Text tone="tertiary" size="small">
        Offline SVGs: poc/tml-track-sim/.local/track_schematic.svg and
        track_schematic_tmc.svg
      </Text>
    </Stack>
  );
}
`;

writeFileSync(out, src);
console.log("wrote", out, "bytes", Buffer.byteLength(src));
