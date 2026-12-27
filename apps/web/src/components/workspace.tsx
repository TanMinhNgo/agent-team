"use client";

import { MotionConfig } from "motion/react";
import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import { refresh, useProjectDetails, type ApiError } from "@/lib/api";
import { toProject, type Project } from "@/lib/view";

type Workspace = { projects?: Project[]; error?: ApiError };
const EMPTY: Workspace = {};
const Context = createContext(EMPTY);
const never = () => () => {};

/** All projects, loaded once for the shell and the screens that look across projects. */
export function useWorkspace() {
  const value = useContext(Context);
  // Data can arrive before a Suspense boundary hydrates; that boundary must still render what the server sent.
  return useSyncExternalStore(never, () => true, () => false) ? value : EMPTY;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const { data, error } = useProjectDetails();
  const value = useMemo(() => ({ projects: data?.map(toProject), error }), [data, error]);
  // Only an open project has a live stream; everything else catches up on this timer.
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, 15_000);
    return () => clearInterval(timer);
  }, []);
  // "user": Motion drops transform/layout animation when the OS asks for reduced motion.
  return <Context value={value}><MotionConfig reducedMotion="user">{children}</MotionConfig></Context>;
}
