import type { Transition } from "motion/react";

// Critically damped by default (no overshoot); bounce only where a gesture carried momentum.
export const spring: Transition = { type: "spring", bounce: 0, duration: 0.4 };
export const snappy: Transition = { type: "spring", bounce: 0, duration: 0.3 };
export const fade: Transition = { duration: 0.18, ease: "easeOut" };
