/**
 * Emit ops schematic canvas embedding .local/track_ops_schematic.svg
 *   npx tsx scripts/emit_ops_schematic_canvas.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const svg = readFileSync(
  new URL("../.local/track_ops_schematic.svg", import.meta.url),
  "utf8",
);
const dataUri =
  "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);

const meta = JSON.parse(
  readFileSync(
    new URL("../.local/track_ops_schematic.json", import.meta.url),
    "utf8",
  ),
);

const out = join(
  "C:/Users/Timo/.cursor/projects/e-Workspace-Github-ai-seltrac/canvases",
  "tml-ops-schematic.canvas.tsx",
);

const both = meta.stations.filter((s) => s.kind === "both").length;
const one = meta.stations.filter((s) => s.kind === "one").length;
const none = meta.stations.filter((s) => s.kind === "none").length;

const src = `/** TML ops / signalling-style track schematic (not to scale). */
import { Card, CardBody, CardHeader, H1, Row, Stack, Stat, Text } from "cursor/canvas";

const DATA_URI = ${JSON.stringify(dataUri)};

export default function TmlOpsSchematic() {
  return (
    <Stack gap={16} style={{ padding: 16, maxWidth: 1200 }}>
      <Stack gap={4}>
        <H1>Tuen Ma Line — ops schematic</H1>
        <Text tone="secondary">
          Not to geographic scale. Equal station spacing; Up/Down lanes;
          scissors from live network tip joins. Grey boxes = interpolated
          stops without scissors in the package.
        </Text>
      </Stack>

      <Row gap={12} style={{ flexWrap: "wrap" }}>
        <Stat value={String(${meta.stations.length})} label="Nodes" />
        <Stat value={String(${both})} label="Both-way short-turn" />
        <Stat value={String(${one})} label="One-way / pocket" />
        <Stat value={String(${none})} label="No scissors" />
      </Row>

      <Card>
        <CardHeader title="Track schematic" />
        <CardBody style={{ padding: 8, overflowX: "auto" }}>
          <img
            src={DATA_URI}
            alt="Tuen Ma Line ops track schematic, not to scale"
            style={{ width: "100%", height: "auto", display: "block" }}
          />
        </CardBody>
      </Card>

      <Text tone="tertiary" size="small">
        Source SVG: poc/tml-track-sim/.local/track_ops_schematic.svg · regenerate
        with npx tsx scripts/plot_ops_schematic.mjs
      </Text>
    </Stack>
  );
}
`;

writeFileSync(out, src);
console.log("wrote", out, "bytes", Buffer.byteLength(src));
