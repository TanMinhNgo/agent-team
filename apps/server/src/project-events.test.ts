import { expect, it, vi } from "vitest";
import { ProjectEvents } from "./project-events.js";

it("sends project-specific messages and heartbeats, then clears the timer on disconnect", () => {
  vi.useFakeTimers();
  try {
    const bus = new ProjectEvents();
    const receive = vi.fn();
    const subscription = bus.stream("project-a").subscribe(receive);
    expect(receive).toHaveBeenCalledWith({ data: { type: "connected", projectId: "project-a" } });
    bus.publish({ type: "project.updated", projectId: "project-b" });
    expect(receive).toHaveBeenCalledTimes(1);
    bus.publish({ type: "project.updated", projectId: "project-a" });
    vi.advanceTimersByTime(15_000);
    expect(receive).toHaveBeenCalledTimes(3);
    expect(receive).toHaveBeenLastCalledWith({ data: { type: "heartbeat", ts: expect.any(String) } });
    subscription.unsubscribe();
    expect(vi.getTimerCount()).toBe(0);
    bus.publish({ type: "project.updated", projectId: "project-a" });
    expect(receive).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});
