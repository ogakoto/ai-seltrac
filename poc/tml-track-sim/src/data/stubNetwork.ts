import { hydrateAlignment } from "../geometry/alignment";
import type { TrackElement } from "../geometry/types";
import type { TrackNetwork } from "../network/trackNetwork";

/**
 * Non-proprietary demo network for public / redistributable builds.
 * Straight dual track + one xover — no real TML geometry.
 */
export function createStubTrackNetwork(): TrackNetwork {
  const mkStraight = (
    name: string,
    y: number,
    s0: number,
    length: number,
  ) => {
    const elements: TrackElement[] = [
      {
        kind: "straight",
        s0,
        s1: s0 + length,
        start: { x: 0, y, heading: 0, kappa: 0, chainage: s0 },
        radius: Infinity,
        length,
        label: "straight",
      },
    ];
    const step = 5;
    const samples = [];
    for (let s = s0; s <= s0 + length + 1e-9; s += step) {
      samples.push({
        x: s - s0,
        y,
        heading: 0,
        kappa: 0,
        chainage: s,
        elementIndex: 0,
        label: "straight",
      });
    }
    return hydrateAlignment({
      name,
      originEasting: 0,
      originNorthing: 0,
      sMin: s0,
      sMax: s0 + length,
      elements,
      samples,
      controlLocal: [
        { type: "POB", x: 0, y, chainage: s0 },
        { type: "POE", x: length, y, chainage: s0 + length },
      ],
      residuals: [],
    });
  };

  const down = mkStraight("DEMO_Down", 0, 0, 400);
  const up = mkStraight("DEMO_Up", 4.5, 0, 400);

  const viaHeading = Math.atan2(4.5, 80);
  const viaElements: TrackElement[] = [
    {
      kind: "straight",
      s0: 0,
      s1: 80,
      start: {
        x: 100,
        y: 0,
        heading: viaHeading,
        kappa: 0,
        chainage: 0,
      },
      radius: Infinity,
      length: 80,
      label: "xover",
    },
  ];
  const viaSamples = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    viaSamples.push({
      x: 100 + t * 80,
      y: t * 4.5,
      heading: viaHeading,
      kappa: 0,
      chainage: t * 80,
      elementIndex: 0,
      label: "xover",
    });
  }
  const via = hydrateAlignment({
    name: "DEMO_XOVER",
    originEasting: 0,
    originNorthing: 0,
    sMin: 0,
    sMax: 80,
    elements: viaElements,
    samples: viaSamples,
    controlLocal: [
      { type: "POB", x: 100, y: 0, chainage: 0 },
      { type: "POE", x: 180, y: 4.5, chainage: 80 },
    ],
    residuals: [],
  });
  return {
    originEasting: 0,
    originNorthing: 0,
    tracks: {
      DEMO_Down: down,
      DEMO_Up: up,
      DEMO_XOVER: via,
    },
    trackOrder: ["DEMO_Down", "DEMO_Up", "DEMO_XOVER"],
    switches: [
      {
        id: "demo_xover_a",
        name: "Demo Xover A",
        trackId: "DEMO_Down",
        chainage: 100,
        x: 100,
        y: 0,
        normalLabel: "Stay Down",
        reverseLabel: "Via xover → Up",
      },
      {
        id: "demo_xover_b",
        name: "Demo Xover B",
        trackId: "DEMO_Up",
        chainage: 180,
        x: 180,
        y: 4.5,
        normalLabel: "Stay Up",
        reverseLabel: "Via xover → Down",
      },
    ],
    transfers: [
      {
        id: "demo_enter",
        fromTrack: "DEMO_Down",
        fromS: 100,
        fromDir: 1,
        toTrack: "DEMO_XOVER",
        toS: 0,
        toDir: 1,
        switchId: "demo_xover_a",
        when: "reverse",
        label: "enter",
      },
      {
        id: "demo_exit",
        fromTrack: "DEMO_XOVER",
        fromS: 80,
        fromDir: 1,
        toTrack: "DEMO_Up",
        toS: 180,
        toDir: 1,
        unconditional: true,
        label: "exit",
      },
      {
        id: "demo_enter_b",
        fromTrack: "DEMO_Up",
        fromS: 180,
        fromDir: -1,
        toTrack: "DEMO_XOVER",
        toS: 80,
        toDir: -1,
        switchId: "demo_xover_b",
        when: "reverse",
        label: "enter B",
      },
      {
        id: "demo_exit_b",
        fromTrack: "DEMO_XOVER",
        fromS: 0,
        fromDir: -1,
        toTrack: "DEMO_Down",
        toS: 100,
        toDir: -1,
        unconditional: true,
        label: "exit B",
      },
    ],
    positions: {
      demo_xover_a: "normal",
      demo_xover_b: "normal",
    },
    warnings: ["Public stub network — not real TML geometry"],
  };
}
