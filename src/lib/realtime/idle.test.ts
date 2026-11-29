import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { trackIdle } from "./idle";

describe("browser idle tracking", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("reports only idle/active transitions after the configured inactivity", () => {
    const onChange = vi.fn();
    const tracker = trackIdle({ timeoutMs: 300_000, onChange });
    vi.advanceTimersByTime(299_000);
    expect(onChange).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2_000);
    expect(onChange).toHaveBeenLastCalledWith(true);
    expect(tracker.isIdle()).toBe(true);
    window.dispatchEvent(new Event("keydown"));
    expect(onChange).toHaveBeenLastCalledWith(false);
    // Continued activity sends nothing more.
    for (let i = 0; i < 50; i++) { vi.advanceTimersByTime(100); window.dispatchEvent(new Event("pointermove")); }
    expect(onChange).toHaveBeenCalledTimes(2);
    tracker.stop();
  });

  it("activity postpones idleness and stop removes listeners", () => {
    const onChange = vi.fn();
    const tracker = trackIdle({ timeoutMs: 120_000, onChange });
    vi.advanceTimersByTime(100_000);
    window.dispatchEvent(new Event("pointerdown"));
    vi.advanceTimersByTime(100_000);
    expect(onChange).not.toHaveBeenCalled();
    vi.advanceTimersByTime(30_000);
    expect(onChange).toHaveBeenCalledWith(true);
    tracker.stop();
    window.dispatchEvent(new Event("keydown"));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("returning to a visible tab counts as activity", () => {
    const onChange = vi.fn();
    const tracker = trackIdle({ timeoutMs: 60_000, onChange });
    vi.advanceTimersByTime(61_000);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(onChange).toHaveBeenLastCalledWith(false);
    tracker.stop();
  });
});
