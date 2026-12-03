import { useState, type RefObject } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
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
}> = [
  { value: "all", label: "All Messages" },
  { value: "mentions", label: "Only @mentions" },
  { value: "nothing", label: "Nothing" },
  { value: "default", label: "Use Global Default" },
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
          className="standard-dialog flex max-h-[85vh] max-w-[460px] flex-col p-0 overflow-hidden"
          onCloseAutoFocus={(event) => {
            if (returnFocusRef?.current) {
              event.preventDefault();
              returnFocusRef.current.focus();
            }
          }}
        >
          <div className="flex items-center justify-between gap-3 border-b border-border/60 px-5 py-4 shrink-0">
            <div>
              <Dialog.Title className="text-[17px] font-semibold tracking-tight text-foreground">
                Notification Settings
              </Dialog.Title>
              <Dialog.Description className="sr-only">
                Configure notification preferences for {community.name}.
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

          <div className="flex-1 overflow-y-auto px-5 py-4">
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
              <div className="divide-y divide-border/60">
                {/* Mute Server */}
                <div className="pb-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-[14.5px] font-semibold text-foreground">
                        Mute {community.name}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {data.is_muted
                          ? formatMuteUntil(data.muted_until)
                          : "Muting a server prevents unread indicators and notifications from appearing unless you are mentioned."}
                      </p>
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
                        className="h-8 flex-1 rounded-md border border-border bg-background px-2.5 text-xs text-foreground outline-none focus:border-ring"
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
                        className="h-8 px-3 text-xs"
                        disabled={updateSettings.isPending}
                        onClick={() => handleMuteToggle(true)}
                      >
                        Mute
                      </Button>
                    </div>
                  )}
                </div>

                {/* Server Notification Mode */}
                <div className="py-4">
                  <h4 className="mb-2.5 text-[14.5px] font-semibold text-foreground">
                    Server Notification Settings
                  </h4>
                  <div
                    className="space-y-1"
                    role="radiogroup"
                    aria-label="Server notification mode"
                  >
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
                          className="flex w-full items-center gap-3 rounded-md px-1.5 py-2 text-left transition-colors hover:bg-white/[0.03] focus-visible:outline-2 focus-visible:outline-ring"
                        >
                          <span
                            aria-hidden="true"
                            className={`flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                              selected
                                ? "border-primary bg-primary"
                                : "border-muted-foreground/50 bg-transparent"
                            }`}
                          >
                            {selected && (
                              <span className="size-2 rounded-full bg-white" />
                            )}
                          </span>
                          <span
                            className={`text-sm ${
                              selected
                                ? "font-medium text-foreground"
                                : "text-foreground/85"
                            }`}
                          >
                            {opt.value === "mentions" ? (
                              <>
                                Only <strong className="font-semibold">@mentions</strong>
                              </>
                            ) : (
                              opt.label
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Suppression toggles */}
                <div className="space-y-4 pt-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-[14.5px] font-semibold text-foreground">
                        Suppress @everyone and @here
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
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

                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-[14.5px] font-semibold text-foreground">
                        Suppress All Role @mentions
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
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

                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-[14.5px] font-semibold text-foreground">
                        Hide Muted Channels
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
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
                  <p role="alert" className="pt-3 text-xs text-destructive">
                    {apiErrorMessage(updateSettings.error)}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="border-t border-border/60 bg-background/40 px-5 py-3.5 shrink-0">
            <Button
              type="button"
              className="w-full"
              onClick={() => onOpenChange(false)}
            >
              Done
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
