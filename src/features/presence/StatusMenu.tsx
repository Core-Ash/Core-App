import { useRef } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, LogOut, Settings } from "lucide-react";
import { useNavigate } from "react-router";
import { PresenceFrame } from "@/components/common/PresenceAvatar";
import { UserAvatar } from "@/components/common/UserAvatar";
import { StatusIndicator } from "@/components/ui/status-indicator";
import { STATUS_LABELS } from "@/components/ui/status-labels";
import { useSignOut } from "@/features/auth/use-sign-out";
import { useOptionalSettingsModal } from "@/features/settings/settings-context";
import type { PublicProfile } from "@/lib/api/types";
import { displayName, fullUsername } from "@/lib/display-name";
import { isStatusPreference, type StatusPreference } from "@/lib/realtime/presence";
import { useOwnStatus, useSetStatus } from "./api";

const OPTIONS: { value: StatusPreference; hint?: string }[] = [
  { value: "online" },
  { value: "away", hint: "Shown as idle. Becomes automatic after inactivity." },
  { value: "busy", hint: "You will not receive desktop notifications or sounds." },
  { value: "invisible", hint: "You will appear offline, but have full access to Core." },
];

/** Bottom-left account trigger and menu: identity, status choice, settings, sign out. */
export function StatusMenu({ profile, onNavigate }: { profile: PublicProfile; onNavigate?: () => void }) {
  const { preference, badge } = useOwnStatus();
  const setStatus = useSetStatus();
  const { signOut, busy: signingOut, error: signOutError } = useSignOut();
  const settingsModal = useOptionalSettingsModal();
  const navigate = useNavigate();
  const trigger = useRef<HTMLButtonElement>(null);
  const name = displayName(profile);
  const tag = fullUsername(profile);
  const avatar = <UserAvatar user={{ name, email: "", image: profile.avatar_url }} className="profile-avatar" />;
  const ownLabel = badge ? `${STATUS_LABELS[badge]}${badge === "invisible" ? " · others see you as offline" : ""}` : undefined;

  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button ref={trigger} type="button" className="user-panel-trigger" aria-label={`Account and status menu for ${name}${ownLabel ? `, ${ownLabel}` : ""}`}>
          <PresenceFrame status={badge}>{avatar}</PresenceFrame>
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-medium text-foreground">{name}</span>
            <span className="user-panel-status" aria-live="polite">{setStatus.isError ? "Status not updated" : badge ? STATUS_LABELS[badge] : tag}</span>
          </span>
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="status-menu" side="top" align="start" sideOffset={10} collisionPadding={12} aria-label="Account and status" aria-labelledby={undefined}>
          <div className="status-menu-header">
            <PresenceFrame status={badge} size="md">{avatar}</PresenceFrame>
            <div className="min-w-0">
              <strong>{name}</strong>
              {tag && <span>{tag}</span>}
            </div>
          </div>
          <DropdownMenu.Separator className="status-menu-separator" />
          <DropdownMenu.Label className="status-menu-label">Set status</DropdownMenu.Label>
          <DropdownMenu.RadioGroup
            value={preference ?? ""}
            onValueChange={(value) => { if (isStatusPreference(value) && value !== preference) setStatus.mutate(value); }}
          >
            {OPTIONS.map(({ value, hint }) => (
              <DropdownMenu.RadioItem key={value} value={value} className="status-menu-item">
                <StatusIndicator status={value} decorative />
                <span className="min-w-0">
                  {STATUS_LABELS[value]}
                  {hint && <small>{hint}</small>}
                </span>
                <DropdownMenu.ItemIndicator className="status-menu-check"><Check size={16} aria-hidden="true" /></DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          {setStatus.isError && <p role="alert" className="status-menu-error">Couldn't update your status. Try again.</p>}
          <DropdownMenu.Separator className="status-menu-separator" />
          <DropdownMenu.Item
            className="status-menu-item"
            onSelect={() => {
              onNavigate?.();
              if (settingsModal) settingsModal.openSettings("my-account", trigger.current);
              else navigate("/app/settings");
            }}
          >
            <Settings size={16} aria-hidden="true" />User Settings
          </DropdownMenu.Item>
          <DropdownMenu.Item className="status-menu-item status-menu-item-danger" disabled={signingOut} onSelect={(event) => { event.preventDefault(); void signOut(); }}>
            <LogOut size={16} aria-hidden="true" />{signingOut ? "Signing out…" : "Sign Out"}
          </DropdownMenu.Item>
          {signOutError && <p role="alert" className="status-menu-error">{signOutError}</p>}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
