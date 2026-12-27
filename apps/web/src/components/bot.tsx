import type { StatusView } from "@agent-team/shared";
import { Check, Code, Pause, ScanSearch, Sparkles, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

export type BotKind = StatusView["queues"][number]["cli"];
export type BotState = "idle" | "planning" | "coding" | "reviewing" | "paused" | "happy" | "alert";

type Shape = { hd: string; sh: string; dk?: string; gold?: string; ln?: string; lt?: string };
const SHAPES: Record<BotKind, Shape> = {
  claude: { hd: "M42 25h12a21 21 0 0 1 0 43H42a21 21 0 0 1 0-43z", sh: "M21.5 51A21 21 0 0 0 42 68h12a21 21 0 0 0 20.5-17A21 21 0 0 1 54 61H42a21 21 0 0 1-20.5-10z", gold: "M48 3c1 6.5 3 8.5 9.5 9.5C51 13.5 49 15.5 48 22c-1-6.5-3-8.5-9.5-9.5C45 11.5 47 9.5 48 3z", ln: "M15 37 7 46.5 15 56M81 37l8 9.5L81 56" },
  codex: { hd: "M35 23h26a6 6 0 0 1 5 2.6l9 13a6 6 0 0 1 1 3.4v9a6 6 0 0 1-1 3.3l-7 11a6 6 0 0 1-5 2.7H33a6 6 0 0 1-5-2.7l-7-11a6 6 0 0 1-1-3.3v-9a6 6 0 0 1 1-3.4l9-13a6 6 0 0 1 5-2.6z", sh: "M20 50v1a6 6 0 0 0 1 3.3l7 11a6 6 0 0 0 5 2.7h30a6 6 0 0 0 5-2.7l7-11a6 6 0 0 0 1-3.3v-1l-7 9a6 6 0 0 1-5 2.3H33a6 6 0 0 1-5-2.3z", dk: "M12 36h8v6h-8zM10 44h10v6H10zM12 52h8v6h-8zM76 36h8v6h-8zM76 44h10v6H76zM76 52h8v6h-8z", gold: "M36 14a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0M44.5 11a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0M53 14a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0", lt: "M37 19h22v4H37z" },
  cursor: { hd: "M48 20a25 25 0 1 1 0 50 25 25 0 0 1 0-50z", sh: "M23.5 50A25 25 0 0 0 48 70a25 25 0 0 0 24.5-20A27 27 0 0 1 48 62a27 27 0 0 1-24.5-12z", gold: "M57 3.5A11 11 0 1 0 65 21 9 9 0 0 1 57 3.5z", lt: "M19 40a5.5 5.5 0 0 0 0 11 6 6 0 0 0 5-2v-7a6 6 0 0 0-5-2zM77 40a5.5 5.5 0 0 1 0 11 6 6 0 0 1-5-2v-7a6 6 0 0 1 5-2z" },
  agy: { hd: "M38 24h20a17 17 0 0 1 17 17v10a17 17 0 0 1-17 17H38a17 17 0 0 1-17-17V41a17 17 0 0 1 17-17z", sh: "M21 50v1a17 17 0 0 0 17 17h20a17 17 0 0 0 17-17v-1a17 17 0 0 1-17 11H38a17 17 0 0 1-17-11z", dk: "M15 36h5a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4h-5a7 7 0 0 1-7-7v-8a7 7 0 0 1 7-7zM81 36h-5a4 4 0 0 0-4 4v14a4 4 0 0 0 4 4h5a7 7 0 0 0 7-7v-8a7 7 0 0 0-7-7z", ln: "M16 38c0-17 13-27 32-27s32 10 32 27" },
  verify: { hd: "M32 30h32a10 10 0 0 1 10 9l2 16a12 12 0 0 1-12 13H32a12 12 0 0 1-12-13l2-16a10 10 0 0 1 10-9z", sh: "M20 53v2a12 12 0 0 0 12 13h32a12 12 0 0 0 12-13v-2a13 13 0 0 1-12 8H32a13 13 0 0 1-12-8z", gold: "M26 30c0-12 9-20 22-20s22 8 22 20zM19 30h58a2.5 2.5 0 0 1 0 5H19a2.5 2.5 0 0 1 0-5z", lt: "M13 46h7v10h-6a3 3 0 0 1-3-3v-5a2 2 0 0 1 2-2zM83 46h-7v10h6a3 3 0 0 0 3-3v-5a2 2 0 0 0-2-2z" },
};
const ROUND = "M32.5 46a4.5 5.5 0 1 0 9 0 4.5 5.5 0 1 0-9 0M54.5 46a4.5 5.5 0 1 0 9 0 4.5 5.5 0 1 0-9 0";
/** Eye shape, then the drawn line of the face. */
const FACE: Record<BotState, [string, string]> = {
  idle: [ROUND, "M44 53q4 2.5 8 0"],
  planning: ["M34 42.5a4.5 5 0 1 0 9 0 4.5 5 0 1 0-9 0M56 42.5a4.5 5 0 1 0 9 0 4.5 5 0 1 0-9 0", ""],
  coding: ["M32 45h10v3a5 4 0 0 1-10 0zM54 45h10v3a5 4 0 0 1-10 0z", ""],
  reviewing: ["M31.5 46a5.5 6.5 0 1 0 11 0 5.5 6.5 0 1 0-11 0M55.5 47a3.5 4 0 1 0 7 0 3.5 4 0 1 0-7 0", ""],
  paused: ["", "M32 47h9M55 47h9"],
  happy: ["", "M32 48q5-8 10 0M54 48q5-8 10 0M43 53q5 4 10 0"],
  alert: ["M33 48a4 4.5 0 1 0 8 0 4 4.5 0 1 0-8 0M55 48a4 4.5 0 1 0 8 0 4 4.5 0 1 0-8 0", "M32 41l8-3M64 41l-8-3M44 55q4-3 8 0"],
};
const BADGE = { idle: null, planning: Sparkles, coding: Code, reviewing: ScanSearch, paused: Pause, happy: Check, alert: TriangleAlert };

/** The face of one CLI. Decorative: the name and state are always written next to it. */
export function Bot({ kind, state = "idle", size, still }: { kind: BotKind; state?: BotState; size: number; still?: boolean }) {
  const s = SHAPES[kind];
  const Badge = still ? null : BADGE[state];
  return (
    <span aria-hidden className={cn("bot", `c-${kind} s-${state}`, !still && "mv")} style={{ fontSize: size }}>
      <svg viewBox="0 0 96 96">
        <path className="fd" d="M26 96c0-14 8-22 22-22s22 8 22 22z" />
        <path className="fc" d="M30 96c0-13 7-20 18-20s18 7 18 20z" />
        <circle cx="48" cy="86" r="5" fill="#fff" opacity=".85" /><circle className="fc" cx="48" cy="86" r="2.5" />
        <path className="fd" d="M42 66h12v11H42z" />
        <g className="hd">
          <path className="sd" d={s.ln} /><path className="fd" d={s.dk} /><path className="fl" d={s.lt} /><path fill="#ffc93c" d={s.gold} />
          <path className="fc" d={s.hd} /><path className="fd" opacity=".45" d={s.sh} />
          <path d="M29 33q6-6 15-6" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" opacity=".55" />
          <path className="fv" d="M37 35h22a11 11 0 0 1 11 11 12 12 0 0 1-12 12H38a12 12 0 0 1-12-12 11 11 0 0 1 11-11z" />
          <g className="bl"><path className="ey" d={FACE[state][0]} /><path className="es" d={FACE[state][1]} /></g>
        </g>
      </svg>
      {Badge && <span className="fx"><Badge strokeWidth={2.6} /></span>}
    </span>
  );
}

/** Small robot portrait for lists. */
export function BotAvatar({ kind, state, size = 32 }: { kind: BotKind; state?: BotState; size?: number }) {
  return (
    <span className={cn("grid shrink-0 place-items-end justify-center overflow-hidden rounded-[30%] bg-(--cs)", `c-${kind}`)} style={{ width: size, height: size }}>
      <Bot kind={kind} state={state} size={Math.round(size * 0.9)} still />
    </span>
  );
}
