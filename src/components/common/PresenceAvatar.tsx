import type { ReactNode } from "react";
import { StatusIndicator, type PresenceStatus } from "@/components/ui/status-indicator";
import { usePresence } from "@/lib/realtime/use-presence";
import { cn } from "@/lib/utils";

export type PresenceBadgeSize = "sm" | "md" | "lg";

/** Positions a status badge at the avatar's bottom-right; renders nothing while unknown. */
export function PresenceFrame({ status, size = "md", className, children }: {
  status: PresenceStatus | undefined;
  size?: PresenceBadgeSize;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={cn("presence-avatar", `presence-avatar-${size}`, className)}>
      {children}
      {status && <StatusIndicator status={status} className="presence-badge" />}
    </span>
  );
}

/** Avatar wrapper that watches and shows another user's *public* status. */
export function PresenceAvatar({ userId, size, className, children }: {
  userId: string;
  size?: PresenceBadgeSize;
  className?: string;
  children: ReactNode;
}) {
  const status = usePresence(userId);
  return <PresenceFrame status={status} size={size} className={className}>{children}</PresenceFrame>;
}
