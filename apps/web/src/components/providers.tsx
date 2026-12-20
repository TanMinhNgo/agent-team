"use client";

import { MotionConfig } from "motion/react";

// "user": Motion drops transform/layout animation when the OS asks for reduced motion.
export function Providers({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
