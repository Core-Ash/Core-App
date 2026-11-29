/**
 * Approximates Discord's idle detection from what a browser can observe: input in
 * this tab and returning to it. A page cannot see OS-wide activity, so someone
 * busy in another application reads as idle here. Incoming messages and socket
 * heartbeats are never activity. Only idle/active *transitions* are reported, so
 * mouse movement and typing produce no network traffic.
 */
const ACTIVITY_EVENTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "focus"] as const;

export function trackIdle({ timeoutMs, onChange, target = window, now = () => Date.now() }: {
  timeoutMs: number;
  onChange: (idle: boolean) => void;
  target?: Window;
  now?: () => number;
}) {
  let last = now();
  let idle = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = (delay: number) => {
    clearTimeout(timer);
    timer = setTimeout(check, Math.max(1000, delay));
  };
  function check() {
    const quiet = now() - last;
    if (quiet >= timeoutMs) {
      if (!idle) { idle = true; onChange(true); }
    } else arm(timeoutMs - quiet);
  }
  function activity() {
    const t = now();
    // pointermove fires constantly; only the first event after a second matters.
    if (!idle && t - last < 1000) return;
    last = t;
    if (idle) { idle = false; onChange(false); }
    arm(timeoutMs);
  }
  const visibility = () => { if (target.document.visibilityState === "visible") activity(); };
  for (const type of ACTIVITY_EVENTS) target.addEventListener(type, activity, { passive: true, capture: true });
  target.document.addEventListener("visibilitychange", visibility);
  arm(timeoutMs);
  return {
    isIdle: () => idle,
    stop() {
      clearTimeout(timer);
      for (const type of ACTIVITY_EVENTS) target.removeEventListener(type, activity, { capture: true });
      target.document.removeEventListener("visibilitychange", visibility);
    },
  };
}
