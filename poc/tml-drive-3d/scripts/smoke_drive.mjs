/**
 * Headless smoke: network boot + switch throw + step onto a via / through xover.
 *   npx tsx scripts/smoke_drive.mjs
 */
import { readFileSync } from "node:fs";
import { prepareTmlAlignments } from "../../tml-track-sim/src/data/prepareTmlAlignments.ts";
import {
  buildTrackNetwork,
  isTransferActive,
} from "../../tml-track-sim/src/network/trackNetwork.ts";
import { createTrain, stepTrain } from "../../tml-track-sim/src/sim/train.ts";

const csv = readFileSync(
  new URL("../../tml-track-sim/src/data/tml_alignment.csv", import.meta.url),
  "utf8",
);
const prepared = prepareTmlAlignments(csv);
const network = buildTrackNetwork(prepared.alignments, 2);

console.log(
  JSON.stringify({
    tracks: network.trackOrder.length,
    switches: network.switches.length,
    transfers: network.transfers.length,
  }),
);

// Main → xover enter (scissors reverse)
const enter = network.transfers.find(
  (t) =>
    t.fromTrack === "TML_Down" &&
    /XOVER/i.test(t.toTrack) &&
    t.switchId &&
    t.when === "reverse",
);
if (!enter?.switchId) {
  console.error("FAIL: no Down→XOVER reverse enter transfer");
  process.exit(1);
}

network.positions[enter.switchId] = "reverse";
if (!isTransferActive(network, enter)) {
  console.error("FAIL: enter transfer not active after throw");
  process.exit(1);
}

let train = createTrain(network, "TML_Down");
train = {
  ...train,
  chainage: enter.fromS - enter.fromDir * 8,
  speed: enter.fromDir * 10,
  throttle: 0.4,
};

let onVia = false;
for (let i = 0; i < 400; i++) {
  train = stepTrain(train, network, 0.05);
  if (train.trackId === enter.toTrack) {
    onVia = true;
    break;
  }
}

console.log(
  JSON.stringify({
    enter: enter.id,
    switchId: enter.switchId,
    onVia,
    finalTrack: train.trackId,
    finalCh: +train.chainage.toFixed(2),
  }),
);

if (!onVia) {
  console.error("FAIL: did not enter xover via");
  process.exit(1);
}

// True scissors diagonal: Up → TAW_XOVER_MX1A → Down
const scissorsEnter = network.transfers.find(
  (t) =>
    t.id === "taw_xover_mx1a_enter" ||
    t.id === "taw_xover_mx1a_enter_fwd" ||
    (t.fromTrack === "TML_Up" &&
      t.toTrack === "TAW_XOVER_MX1A" &&
      t.switchId &&
      t.when === "reverse"),
);
if (!scissorsEnter?.switchId) {
  console.error("FAIL: missing TAW_XOVER_MX1A Up enter");
  process.exit(1);
}
network.positions[scissorsEnter.switchId] = "reverse";
let t2 = createTrain(network, "TML_Up");
t2 = {
  ...t2,
  chainage: scissorsEnter.fromS - scissorsEnter.fromDir * 8,
  speed: scissorsEnter.fromDir * 10,
  throttle: 0.5,
};
let onDown = false;
const path = [];
for (let i = 0; i < 1500; i++) {
  t2 = stepTrain(t2, network, 0.05);
  if (path[path.length - 1] !== t2.trackId) path.push(t2.trackId);
  if (t2.trackId === "TML_Down") {
    onDown = true;
    break;
  }
}
console.log(
  JSON.stringify({
    scissors: scissorsEnter.id,
    path,
    onDown,
    finalTrack: t2.trackId,
  }),
);
if (!onDown) {
  console.error("FAIL: scissors did not reach TML_Down");
  process.exit(1);
}

const tmc = network.trackOrder.filter((n) => n.startsWith("TMC_"));
const tmcJoin = network.transfers.some(
  (t) => t.fromTrack.startsWith("TMC_") || t.toTrack.startsWith("TMC_"),
);
console.log(JSON.stringify({ tmcTracks: tmc.length, tmcJoin }));
if (!tmc.length || !tmcJoin) {
  console.error("FAIL: TMC network incomplete");
  process.exit(1);
}

console.log("OK smoke_drive");
