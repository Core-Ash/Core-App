import { useState, type RefObject } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Bell, BellOff, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { apiErrorMessage } from "@/lib/api/errors";
import type { Community } from "@/lib/api/types";
import {
  useServerNotificationSettings,
  useUpdateServerNotificationSettings,
} from "./api";
import { MUTE_DURATION_OPTIONS, type NotificationMode } from "./types";

const MODE_OPTIONS: ReadonlyArray<{
  value: NotificationMode;
  label: string;
  description: string;
}> = [
  {
    value: "all",
    label: "All Messages",
    description: "Receive notifications for every eligible message in this server.",
  },
  {
    value: "mentions",
    label: "Only @mentions",
    description: "Notify only for direct @mentions, replies, roles, and mass mentions.",
  },
  {
    value: "nothing",
    label: "Nothing",
    description: "Suppress message alerts and mention counters for this server.",
  },
  {
    value: "default",
    label: "Use Global Default",
    description: "Inherit your account's default server notification mode.",
  },
];

function formatMuteUntil(mutedUntil: string | null): string {
  if (!mutedUntil) return "Muted until you turn it back on";
  const date = new Date(mutedUntil);
  if (Number.isNaN(date.getTime())) return "Muted";
  return `Muted until ${date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

export function ServerNotificationSettingsDialog({
  community,
  open,
  onOpenChange,
  returnFocusRef,
}: {
  community: Community;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusRef?: RefObject<HTMLButtonElement | null>;
}) {
  const settingsQuery = useServerNotificationSettings(open ? community.id : undefined);
  const updateSettings = useUpdateServerNotificationSettings(community.id);
  const [muteDuration, setMuteDuration] = useState<string>("indefinite");

  const data = settingsQuery.data;

  function handleMuteToggle(muted: boolean) {
    if (!muted) {
      updateSettings.mutate({ is_muted: false });
      return;
    }
    const mins = muteDuration === "indefinite" ? undefined : Number(muteDuration);
    updateSettings.mutate({ is_muted: true, duration_minutes: mins });
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className="standard-dialog max-w-lg"
          onCloseAutoFocus={(event) => {
            if (returnFocusRef?.current) {
              event.preventDefault();
              returnFocusRef.current.focus();
            }
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="flex items-center gap-2 text-lg font-semibold">
                <Bell className="size-4 text-primary" aria-hidden="true" />
                Notification Settings
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-xs text-muted-foreground">
                Configure notification preferences for <strong>{community.name}</strong>.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="icon-button"
                aria-label="Close notification settings"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          {settingsQuery.isPending && (
            <p role="status" className="my-6 text-sm text-muted-foreground">
              Loading server notification settings...
            </p>
          )}

          {settingsQuery.isError && (
            <p role="alert" className="my-4 text-sm text-destructive">
              {apiErrorMessage(settingsQuery.error)}
            </p>
          )}

          {data && (
            <div className="mt-4 space-y-5">
              {/* Mute Server */}
              <div className="rounded-lg border border-border bg-card/60 p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <BellOff className="size-4 text-muted-foreground" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-medium">Mute {community.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {data.is_muted
                          ? formatMuteUntil(data.muted_until)
                          : "Muting suppresses popups and sounds without blocking messages."}
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={data.is_muted}
                    disabled={updateSettings.isPending}
                    aria-label={`Mute ${community.name}`}
                    onCheckedChange={handleMuteToggle}
                  />
                </div>

                {!data.is_muted && (
                  <div className="mt-3 flex items-center gap-2">
                    <label
                      htmlFor="server-mute-duration"
                      className="text-xs text-muted-foreground whitespace-nowrap"
                    >
                      Mute duration:
                    </label>
                    <select
                      id="server-mute-duration"
                      className="flex-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs text-foreground"
                      value={muteDuration}
                      onChange={(e) => setMuteDuration(e.target.value)}
                    >
                      {MUTE_DURATION_OPTIONS.map((opt) => (
                        <option
                          key={opt.label}
                          value={opt.minutes ? String(opt.minutes) : "indefinite"}
                        >
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={updateSettings.isPending}
                      onClick={() => handleMuteToggle(true)}
                    >
                      Mute
                    </Button>
                  </div>
                )}
              </div>

              {/* Server Notification Mode */}
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Server Notification Settings
                </h4>
                <div className="space-y-1.5" role="radiogroup" aria-label="Server notification mode">
                  {MODE_OPTIONS.map((opt) => {
                    const selected = data.notification_mode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={updateSettings.isPending}
                        onClick={() =>
                          updateSettings.mutate({ notification_mode: opt.value })
                        }
                        className={`flex w-full items-center justify-between rounded-lg border px-3 py-2.5 text-left transition-colors ${
                          selected
                            ? "border-primary bg-primary/10 text-foreground"
                            : "border-border bg-card/40 text-foreground hover:bg-surface-hover"
                        }`}
                      >
                        <div>
                          <div className="text-sm font-medium">{opt.label}</div>
                          <div className="text-xs text-muted-foreground">{opt.description}</div>
                        </div>
                        {selected && (
                          <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Suppression toggles */}
              <div className="space-y-3 border-t border-border pt-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">Suppress @everyone and @here</p>
                    <p className="text-xs text-muted-foreground">
                      Prevent mass mentions in this server from alerting you.
                    </p>
                  </div>
                  <Switch
                    checked={data.suppress_everyone}
                    disabled={updateSettings.isPending}
                    aria-label="Suppress @everyone and @here"
                    onCheckedChange={(checked) =>
                      updateSettings.mutate({ suppress_everyone: checked })
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">Suppress All Role @mentions</p>
                    <p className="text-xs text-muted-foreground">
                      Prevent role mentions from triggering alerts or mention badges.
                    </p>
                  </div>
                  <Switch
                    checked={data.suppress_roles}
                    disabled={updateSettings.isPending}
                    aria-label="Suppress All Role @mentions"
                    onCheckedChange={(checked) =>
                      updateSettings.mutate({ suppress_roles: checked })
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">Hide Muted Channels</p>
                    <p className="text-xs text-muted-foreground">
                      Hide muted channels from the sidebar list for this server.
                    </p>
                  </div>
                  <Switch
                    checked={data.hide_muted_channels}
                    disabled={updateSettings.isPending}
                    aria-label="Hide Muted Channels"
                    onCheckedChange={(checked) =>
                      updateSettings.mutate({ hide_muted_channels: checked })
                    }
                  />
                </div>
              </div>

              {updateSettings.isError && (
                <p role="alert" className="text-xs text-destructive">
                  {apiErrorMessage(updateSettings.error)}
                </p>
              )}
            </div>
          )}

          <div className="mt-5 flex justify-end">
            <Button type="button" onClick={() => onOpenChange(false)}>
              Done
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
