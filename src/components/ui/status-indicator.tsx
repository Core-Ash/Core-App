import { useId } from "react";
import { cn } from "@/lib/utils";
import { STATUS_LABELS, type PresenceStatus } from "./status-labels";

export type { PresenceStatus };


/**
 * One shape per status so colour is never the only cue: solid circle (online),
 * crescent (idle), circle with a bar (do not disturb), ring (offline/invisible).
 */
export function StatusIndicator({
  status,
  label,
  className,
  decorative = false,
}: {
  status: PresenceStatus;
  label?: string;
  className?: string;
  /** Hide from assistive technology when adjacent text already names the status. */
  decorative?: boolean;
}) {
  const mask = `status-mask-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const text = label ?? STATUS_LABELS[status];
  const cutout =
    status === "away" ? <circle cx="3" cy="3" r="3.75" fill="black" />
      : status === "busy" ? <rect x="2" y="4" width="6" height="2" rx="1" fill="black" />
        : status === "offline" || status === "invisible" ? <circle cx="5" cy="5" r="2.25" fill="black" />
          : null;
  return (
    <span {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": text, title: text })} className={cn("status-indicator", `status-${status}`, className)} data-status={status}>
      <svg viewBox="0 0 10 10" aria-hidden="true" focusable="false">
        {cutout && (
          <mask id={mask}>
            <rect width="10" height="10" fill="white" />
            {cutout}
          </mask>
        )}
        <circle cx="5" cy="5" r="5" fill="currentColor" mask={cutout ? `url(#${mask})` : undefined} />
      </svg>
    </span>
  );
}
