import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Bell, BellOff, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { apiErrorMessage } from "@/lib/api/errors";
import {
  useConversationNotificationSettings,
  useUpdateConversationNotificationSettings,
} from "./api";
import { MUTE_DURATION_OPTIONS, type ScopedNotificationMode } from "./types";

const DM_MODES: ReadonlyArray<{
  value: ScopedNotificationMode;
  label: string;
  description: string;
}> = [
  {
    value: "all",
    label: "All Messages",
    description: "Notify on every new message in this conversation.",
  },
  {
    value: "mentions",
    label: "Only @mentions",
    description: "Notify only when you are mentioned or replied to.",
  },
  {
    value: "nothing",
    label: "Nothing",
    description: "Do not send desktop popups or sounds for this conversation.",
  },
];

export function ConversationNotificationDialog({
  conversationId,
  title,
  open,
  onOpenChange,
}: {
  conversationId: string;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const settingsQuery = useConversationNotificationSettings(open ? conversationId : undefined);
  const updateSettings = useUpdateConversationNotificationSettings(conversationId);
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
        <Dialog.Content className="standard-dialog max-w-md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="flex items-center gap-2 text-lg font-semibold">
                <Bell className="size-4 text-primary" aria-hidden="true" />
                Conversation Notifications
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-xs text-muted-foreground">
                Notification settings for <strong>{title}</strong>.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="icon-button"
                aria-label="Close conversation notification settings"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          {settingsQuery.isPending && (
            <p role="status" className="my-5 text-sm text-muted-foreground">
              Loading notification settings...
            </p>
          )}

          {settingsQuery.isError && (
            <p role="alert" className="my-4 text-sm text-destructive">
              {apiErrorMessage(settingsQuery.error)}
            </p>
          )}

          {data && (
            <div className="mt-4 space-y-4">
              <div className="rounded-lg border border-border bg-card/60 p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <BellOff className="size-4 text-muted-foreground" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-medium">Mute Conversation</p>
                      <p className="text-xs text-muted-foreground">
                        {data.is_muted
                          ? data.muted_until
                            ? `Muted until ${new Date(data.muted_until).toLocaleString()}`
                            : "Muted until you turn it back on"
                          : "Suppress popups and sounds for this conversation."}
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={data.is_muted}
                    disabled={updateSettings.isPending}
                    aria-label={`Mute ${title}`}
                    onCheckedChange={handleMuteToggle}
                  />
                </div>

                {!data.is_muted && (
                  <div className="mt-3 flex items-center gap-2">
                    <select
                      aria-label="Mute duration"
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

              <div className="space-y-1.5" role="radiogroup" aria-label="Conversation notification mode">
                {DM_MODES.map((opt) => {
                  const selected = data.notification_mode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={updateSettings.isPending}
                      onClick={() => updateSettings.mutate({ notification_mode: opt.value })}
                      className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left transition-colors ${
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
