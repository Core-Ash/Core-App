import { ProfileBanner } from "@/features/media/ProfileBanner";
import { AssetUpload } from "@/features/media/AssetUpload";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Accessibility,
  Bell,
  Headphones,
  Palette,
  Search,
  Shield,
  ShieldCheck,
  User,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { UserAvatar } from "@/components/common/UserAvatar";
import { ApiNotice } from "@/components/common/ApiNotice";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  useGlobalNotificationPreferences,
  useUpdateGlobalNotificationPreferences,
} from "@/features/notifications/api";
import { playNotificationSound } from "@/features/notifications/sound";
import {
  DEFAULT_GLOBAL_NOTIFICATION_PREFERENCES,
  type ScopedNotificationMode,
} from "@/features/notifications/types";
import { useOwnStatus } from "@/features/presence/api";
import { useAuth } from "@/features/auth/auth-context";
import { LogoutButton } from "@/features/auth/LogoutButton";
import { useOptionalAppData } from "@/app/app-data-context";
import { useCurrentUser } from "@/features/community/api/hooks";
import { ApplicationProfileState } from "@/features/community/components/ApplicationProfile";
import { MemberIdentity } from "@/features/community/members/MemberIdentity";
import { CopyUsername } from "@/features/friends/CopyUsername";
import { UsernameSettings } from "@/features/friends/UsernameSettings";
import { useFriendAction, useFriendCounts, useFriendList } from "@/features/friends/api";
import { VoiceAudioSettings } from "@/features/settings/VoiceAudioSettings";
import {
  useOptionalSettingsModal,
  usePreferences,
  type SettingsSection,
} from "@/features/settings/settings-context";
import { ApiError, apiErrorMessage } from "@/lib/api/errors";
import type { Profile } from "@/lib/api/types";
import {
  displayName,
  fullUsername,
  publicIdentityLabel,
  publicUsername,
} from "@/lib/display-name";

interface NavItem {
  id: SettingsSection;
  label: string;
  category: "USER SETTINGS" | "APP SETTINGS";
  keywords: string[];
  icon: typeof User;
}

const SETTINGS_NAV_ITEMS: readonly NavItem[] = [
  {
    id: "my-account",
    label: "My Account",
    category: "USER SETTINGS",
    keywords: ["account", "username", "discriminator", "tag", "email", "identity", "verified"],
    icon: User,
  },
  {
    id: "privacy-safety",
    label: "Privacy & Safety",
    category: "USER SETTINGS",
    keywords: ["privacy", "safety", "blocked", "unblock", "direct messages", "permissions"],
    icon: Shield,
  },
  {
    id: "friend-requests",
    label: "Friend Requests",
    category: "USER SETTINGS",
    keywords: ["friends", "friend requests", "who can send", "everyone", "user tag"],
    icon: UserCheck,
  },
  {
    id: "voice-audio",
    label: "Voice & Audio",
    category: "APP SETTINGS",
    keywords: ["voice", "audio", "microphone", "speaker", "headphone", "volume", "mic test", "push to talk", "echo", "noise"],
    icon: Headphones,
  },
  {
    id: "notifications",
    label: "Notifications",
    category: "APP SETTINGS",
    keywords: ["notifications", "alerts", "desktop", "sounds", "messages"],
    icon: Bell,
  },
  {
    id: "appearance",
    label: "Appearance",
    category: "APP SETTINGS",
    keywords: ["appearance", "theme", "dark", "font size", "compact", "cozy", "message display", "spacing"],
    icon: Palette,
  },
  {
    id: "accessibility",
    label: "Accessibility",
    category: "APP SETTINGS",
    keywords: ["accessibility", "motion", "reduced motion", "contrast", "zoom", "scaling"],
    icon: Accessibility,
  },
];

export function SettingsPage() {
  const { session } = useAuth();
  if (!session) return null;
  return (
    <div className="page-scroll">
      <div className="settings-standalone-shell">
        <SettingsWorkspace />
      </div>
    </div>
  );
}

export function SettingsModal({
  open,
  section,
  onSelectSection,
  onRequestClose,
  returnFocusRef,
}: {
  open: boolean;
  section: SettingsSection;
  onSelectSection: (next: SettingsSection) => void;
  onRequestClose: () => void;
  returnFocusRef: React.RefObject<HTMLElement | null>;
}) {
  const { session } = useAuth();
  const [hasUnsavedUsername, setHasUnsavedUsername] = useState(false);
  const [discardPrompt, setDiscardPrompt] = useState<
    { type: "close" } | { type: "section"; target: SettingsSection } | null
  >(null);

  if (!session) return null;

  function closeNow() {
    setHasUnsavedUsername(false);
    setDiscardPrompt(null);
    onRequestClose();
  }

  function attemptClose() {
    if (hasUnsavedUsername) {
      setDiscardPrompt({ type: "close" });
      return;
    }
    closeNow();
  }

  function attemptSelectSection(next: SettingsSection) {
    if (next === section) return;
    if (hasUnsavedUsername) {
      setDiscardPrompt({ type: "section", target: next });
      return;
    }
    setDiscardPrompt(null);
    onSelectSection(next);
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) attemptClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="settings-modal-backdrop" />
        <Dialog.Content
          className="settings-modal-dialog"
          onEscapeKeyDown={(event) => {
            if (hasUnsavedUsername) {
              event.preventDefault();
              setDiscardPrompt({ type: "close" });
            }
          }}
          onPointerDownOutside={(event) => {
            if (hasUnsavedUsername) {
              event.preventDefault();
              setDiscardPrompt({ type: "close" });
            }
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnFocusRef.current?.focus();
          }}
        >
          <Dialog.Title className="sr-only">User Settings</Dialog.Title>
          <Dialog.Description className="sr-only">
            Manage your Core account, profile, privacy, voice, appearance, and accessibility settings.
          </Dialog.Description>
          <SettingsWorkspace
            activeSection={section}
            onSelectSection={attemptSelectSection}
            onClose={attemptClose}
            onDirtyChange={setHasUnsavedUsername}
            isModal
          />
          {discardPrompt && (
            <div
              className="settings-unsaved-bar"
              role="alertdialog"
              aria-label="Unsaved changes"
            >
              <span>Careful — you have unsaved username changes!</span>
              <div className="settings-unsaved-actions">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setDiscardPrompt(null)}
                >
                  Keep Editing
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={() => {
                    const currentPrompt = discardPrompt;
                    setHasUnsavedUsername(false);
                    setDiscardPrompt(null);
                    if (currentPrompt.type === "close") {
                      closeNow();
                    } else {
                      onSelectSection(currentPrompt.target);
                    }
                  }}
                >
                  Discard Changes
                </Button>
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function SettingsWorkspace({
  activeSection: controlledSection,
  onSelectSection,
  onClose,
  onDirtyChange,
  isModal = false,
}: {
  activeSection?: SettingsSection;
  onSelectSection?: (next: SettingsSection) => void;
  onClose?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  isModal?: boolean;
}) {
  const modalContext = useOptionalSettingsModal();
  const [localSection, setLocalSection] = useState<SettingsSection>("my-account");
  const [search, setSearch] = useState("");
  const contentScrollRef = useRef<HTMLDivElement>(null);

  const section = controlledSection ?? modalContext?.section ?? localSection;
  const selectSection = (next: SettingsSection) => {
    if (onSelectSection) onSelectSection(next);
    else if (modalContext) modalContext.selectSection(next);
    else setLocalSection(next);
  };

  useEffect(() => {
    if (contentScrollRef.current) {
      contentScrollRef.current.scrollTop = 0;
    }
  }, [section]);

  const query = search.trim().toLowerCase();
  const filteredNav = useMemo(() => {
    if (!query) return SETTINGS_NAV_ITEMS;
    return SETTINGS_NAV_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(query) ||
        item.category.toLowerCase().includes(query) ||
        item.keywords.some((kw) => kw.includes(query)),
    );
  }, [query]);

  const userSettingsItems = filteredNav.filter((item) => item.category === "USER SETTINGS");
  const appSettingsItems = filteredNav.filter((item) => item.category === "APP SETTINGS");
  const activeMeta =
    SETTINGS_NAV_ITEMS.find((item) => item.id === section) ?? SETTINGS_NAV_ITEMS[0]!;

  return (
    <div className="settings-modal-layout">
      <aside className="settings-sidebar" aria-label="Settings navigation">
        <div className="settings-sidebar-profile">
          <div className="settings-sidebar-profile-card">
            <SidebarUserHeader />
          </div>
        </div>
        <div className="settings-sidebar-search">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            placeholder="Search Settings"
            aria-label="Search settings"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {search && (
            <button
              type="button"
              className="settings-search-clear"
              aria-label="Clear settings search"
              onClick={() => setSearch("")}
            >
              <X size={13} aria-hidden="true" />
            </button>
          )}
        </div>

        <nav className="settings-sidebar-nav" aria-label="Settings categories">
          {filteredNav.length === 0 ? (
            <p className="settings-nav-empty">No matching settings found.</p>
          ) : (
            <>
              {userSettingsItems.length > 0 && (
                <div className="settings-nav-group">
                  <h2 className="settings-nav-heading">User Settings</h2>
                  {userSettingsItems.map((item) => {
                    const Icon = item.icon;
                    const active = item.id === section;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-current={active ? "page" : undefined}
                        className={`settings-nav-item${active ? " is-active" : ""}`}
                        onClick={() => selectSection(item.id)}
                      >
                        <Icon size={17} aria-hidden="true" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {userSettingsItems.length > 0 && appSettingsItems.length > 0 && (
                <hr className="settings-sidebar-separator" />
              )}

              {appSettingsItems.length > 0 && (
                <div className="settings-nav-group">
                  <h2 className="settings-nav-heading">App Settings</h2>
                  {appSettingsItems.map((item) => {
                    const Icon = item.icon;
                    const active = item.id === section;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-current={active ? "page" : undefined}
                        className={`settings-nav-item${active ? " is-active" : ""}`}
                        onClick={() => selectSection(item.id)}
                      >
                        <Icon size={17} aria-hidden="true" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}

          <hr className="settings-sidebar-separator" />
          <div className="settings-nav-group settings-signout">
            <LogoutButton />
          </div>
        </nav>
      </aside>

      <div className="settings-main-column">
        <header className="settings-main-header">
          <div className="settings-main-title-group">
            <h1>{activeMeta.label}</h1>
          </div>
          {(isModal || onClose || modalContext) && (
            <div className="settings-close-cluster">
              <button
                type="button"
                className="settings-close-button"
                aria-label="Close settings"
                onClick={() => {
                  if (onClose) onClose();
                  else modalContext?.closeSettings();
                }}
              >
                <X size={18} aria-hidden="true" />
              </button>
              <span className="settings-close-hint" aria-hidden="true">
                ESC
              </span>
            </div>
          )}
        </header>

        <div
          ref={contentScrollRef}
          className="settings-main-scroll"
          role="region"
          aria-label={`${activeMeta.label} content`}
          tabIndex={-1}
        >
          <div className="settings-content">
            {section === "my-account" && (
              <MyAccountSection
                onDirtyChange={onDirtyChange}
              />
            )}
            {section === "privacy-safety" && <PrivacySafetySection />}
            {section === "friend-requests" && <FriendRequestsSection />}
            {section === "voice-audio" && <VoiceAudioSettings />}
            {section === "notifications" && <NotificationsSection />}
            {section === "appearance" && <AppearanceSection />}
            {section === "accessibility" && <AccessibilitySection />}
          </div>
        </div>
      </div>
    </div>
  );
}

function SidebarUserHeader() {
  const { session } = useAuth();
  const data = useOptionalAppData();
  const profile = useCurrentUser();
  const user = data?.configured && profile.isSuccess ? profile.data : undefined;

  const name = user
    ? displayName(user)
    : publicIdentityLabel(session?.user.name, session?.user.id) || "Core Member";
  const tag = user ? fullUsername(user) || publicUsername(user) : "";
  const avatarImage = user ? user.avatar_url : session?.user.image;

  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <UserAvatar
        user={{ name, email: "", image: avatarImage }}
        className="size-9 shrink-0"
      />
      <div className="min-w-0 flex-1 text-left">
        <p className="settings-sidebar-profile-name">{name}</p>
        {tag && <p className="settings-sidebar-profile-tag">{tag}</p>}
      </div>
    </div>
  );
}

function MyAccountSection({
  onDirtyChange,
}: {
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const profile = useCurrentUser();
  const data = useOptionalAppData();

  if (data?.configurationError)
    return <ApiNotice error={new ApiError("configuration")} />;
  if (!profile.isSuccess) return <ApplicationProfileState />;

  return (
    <AccountProfileCard
      user={profile.data}
      onDirtyChange={onDirtyChange}
    />
  );
}

function AccountProfileCard({
  user,
  onDirtyChange,
}: {
  user: Profile;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [editingUsername, setEditingUsername] = useState(false);
  const name = displayName(user);
  const fullTag = fullUsername(user);
  const usernameOnly = publicUsername(user) || "Not set";
  const userTagOnly = user.discriminator ? `#${user.discriminator}` : "Unavailable";

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  return (
    <div className="settings-section-stack">
      <section className="settings-panel settings-account-card" aria-label="Account profile">
        <ProfileBanner userId={user.id} className="settings-account-banner" />
        <div className="grid gap-6 p-4 sm:grid-cols-2">
          <div className="space-y-2"><h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Avatar</h3><AssetUpload context={{ type: "user", id: user.id }} purpose="user_avatar" label="Avatar" currentUrl={user.avatar_url} fallback={Array.from(name.trim() || "?")[0]?.toLocaleUpperCase()} changeLabel="Change Avatar" removeLabel="Remove Avatar" description="PNG, JPEG, WebP or GIF up to 10 MB. GIFs are saved as a still image." /></div>
          <div className="space-y-2"><h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Profile Banner</h3><AssetUpload context={{ type: "user", id: user.id }} purpose="user_banner" label="Profile banner" changeLabel="Change Banner" removeLabel="Remove Banner" description="Shown above your profile. Recommended ratio 2:1, up to 20 MB." /></div>
        </div>
        <div className="settings-profile">
          <div className="settings-account-avatar-wrap">
            <UserAvatar
              user={{
                name,
                email: user.email,
                image: user.avatar_url,
              }}
              className="size-16"
            />
          </div>
          <div className="settings-profile-identity">
            <div className="flex flex-wrap items-center gap-2">
              <h2>{name}</h2>
              <span className="settings-verified-pill">
                <ShieldCheck
                  className="text-online shrink-0"
                  size={15}
                  aria-label="Application profile verified by Core"
                />
                <span>Verified</span>
              </span>
            </div>
            <p className="settings-profile-tag">{fullTag || usernameOnly}</p>
            <p className="settings-profile-email">{user.email || "No email available"}</p>
          </div>
          <div className="settings-profile-actions">
            <CopyUsername profile={user} />
          </div>
        </div>

        <div className="settings-account-details">
          <dl className="settings-detail-list">
            <div className="settings-detail-row">
              <div className="min-w-0">
                <dt>Username</dt>
                <dd>{fullTag || usernameOnly}</dd>
              </div>
              <Button
                type="button"
                variant={editingUsername ? "ghost" : "outline"}
                size="sm"
                aria-expanded={editingUsername}
                onClick={() => {
                  if (editingUsername) {
                    onDirtyChange?.(false);
                    setEditingUsername(false);
                  } else {
                    setEditingUsername(true);
                  }
                }}
              >
                {editingUsername ? "Close" : "Edit"}
              </Button>
            </div>

            {editingUsername && (
              <div className="settings-inline-editor">
                <UsernameSettings
                  profile={user}
                  compact
                  onDirtyChange={onDirtyChange}
                  onCancel={() => setEditingUsername(false)}
                  onSuccess={() => setEditingUsername(false)}
                />
              </div>
            )}

            <div className="settings-detail-row">
              <div className="min-w-0">
                <dt>User tag</dt>
                <dd>{userTagOnly}</dd>
              </div>
              <span className="settings-field-meta">Fixed 4-digit tag</span>
            </div>

            <div className="settings-detail-row">
              <div className="min-w-0">
                <dt>Email address</dt>
                <dd>{user.email || "Not available"}</dd>
              </div>
              <span className="settings-field-meta">Managed by sign-in</span>
            </div>
          </dl>
        </div>
      </section>
    </div>
  );
}

function PrivacySafetySection() {
  const data = useOptionalAppData();
  const profile = useCurrentUser();
  const counts = useFriendCounts();
  const blockedQuery = useFriendList("blocked", Boolean(data?.ready && profile.isSuccess));
  const mutation = useFriendAction();

  if (data?.configurationError)
    return <ApiNotice error={new ApiError("configuration")} />;
  if (!profile.isSuccess) return <ApplicationProfileState />;

  const items = blockedQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const blockedUsers = [...new Map(items.map((item) => [item.id, item])).values()];
  const totalBlocked = counts.data?.blocked ?? blockedUsers.length;

  return (
    <div className="settings-section-stack">
      <section className="settings-group" aria-label="Account privacy enforcement">
        <h3 className="settings-group-title">Server & Messaging Privacy</h3>
        <p className="settings-description">
          All channel access and relationship permissions are strictly enforced by the Core Rust backend.
        </p>
        <div className="settings-disabled-list">
          <div className="settings-disabled-row">
            <div>
              <strong>Direct Messages</strong>
              <p>Direct messaging between members is not available yet.</p>
            </div>
            <span className="settings-badge-unavailable">Unavailable</span>
          </div>
          <div className="settings-disabled-row">
            <div>
              <strong>Channel Access Controls</strong>
              <p>Private channel visibility and role overrides are enforced per community.</p>
            </div>
            <span className="settings-field-meta">Backend enforced</span>
          </div>
        </div>
      </section>

      <hr className="settings-divider" />

      <section className="settings-group" aria-label="Blocked users">
        <div className="flex items-center justify-between gap-2">
          <h3 className="settings-group-title">
            Blocked Users — {totalBlocked}
          </h3>
        </div>
        <p className="settings-description">
          Blocked users cannot send you friend requests or maintain a friendship with your account.
        </p>

        {blockedQuery.isPending ? (
          <ApiNotice loading="Loading blocked users…" />
        ) : blockedQuery.isError && !blockedQuery.data ? (
          <ApiNotice
            error={blockedQuery.error}
            onRetry={() => void blockedQuery.refetch()}
          />
        ) : blockedUsers.length === 0 ? (
          <div className="settings-empty-box">
            <Users size={24} aria-hidden="true" />
            <p>You haven’t blocked anyone.</p>
          </div>
        ) : (
          <ul className="friends-list settings-blocked-list">
            {blockedUsers.map((blockedProfile) => (
              <li key={blockedProfile.id} className="friend-row">
                <MemberIdentity profile={blockedProfile} />
                <div className="friend-row-actions">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={mutation.isPending}
                    onClick={() =>
                      mutation.mutate({ action: "unblock", id: blockedProfile.id })
                    }
                  >
                    Unblock
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {mutation.error && (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {apiErrorMessage(mutation.error)}
          </p>
        )}
        {blockedQuery.hasNextPage && (
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            disabled={blockedQuery.isFetching}
            onClick={() => void blockedQuery.fetchNextPage()}
          >
            {blockedQuery.isFetching ? "Loading…" : "Load more"}
          </Button>
        )}
      </section>
    </div>
  );
}

function FriendRequestsSection() {
  const data = useOptionalAppData();
  const profile = useCurrentUser();

  if (data?.configurationError)
    return <ApiNotice error={new ApiError("configuration")} />;
  if (!profile.isSuccess) return <ApplicationProfileState />;

  const user = profile.data;
  const tag = fullUsername(user);

  return (
    <div className="settings-section-stack">
      <section className="settings-group" aria-label="Friend request policy">
        <h3 className="settings-group-title">Who Can Send You a Friend Request</h3>
        <p className="settings-description">
          Core resolves friend requests using your complete public username and four-digit user tag ({tag || "Username#0000"}). Accounts you block are automatically prevented from sending requests by the backend.
        </p>

        <div className="settings-disabled-list">
          <div className="settings-disabled-row">
            <div>
              <strong>Everyone with your full Core username</strong>
              <p>Anyone who knows your exact {tag || "Username#0000"} tag can send a friend request unless blocked.</p>
            </div>
            <span className="settings-verified-pill">Active</span>
          </div>
          <div className="settings-disabled-row">
            <div>
              <strong>Granular Request Filters</strong>
              <p>Filtering friend requests by Server Members or Friends of Friends is not supported by the backend yet.</p>
            </div>
            <span className="settings-badge-unavailable">Unavailable</span>
          </div>
        </div>
      </section>
    </div>
  );
}

function NotificationsSection() {
  const prefsQuery = useGlobalNotificationPreferences();
  const updatePrefs = useUpdateGlobalNotificationPreferences();
  const ownStatus = useOwnStatus();
  const prefs = prefsQuery.data ?? DEFAULT_GLOBAL_NOTIFICATION_PREFERENCES;

  const [permission, setPermission] = useState<string>(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
    return Notification.permission;
  });
  const [feedback, setFeedback] = useState("");

  async function requestBrowserPermission() {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPermission("unsupported");
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result === "granted") {
        setFeedback("Browser desktop notification permission granted.");
        if (!prefs.desktop_enabled) {
          updatePrefs.mutate({ desktop_enabled: true });
        }
      } else if (result === "denied") {
        setFeedback("Browser notifications are blocked in your browser settings.");
      }
    } catch {
      setFeedback("Could not request notification permission.");
    }
  }

  function handleDesktopToggle(checked: boolean) {
    if (checked && permission === "default") {
      void requestBrowserPermission();
    }
    updatePrefs.mutate({ desktop_enabled: checked });
  }

  function handleTestSound() {
    const played = playNotificationSound("mention", { force: true });
    setFeedback(
      played
        ? "Played Core notification sound."
        : "Browser audio playback is unavailable in this environment.",
    );
  }

  function handleTestDesktop() {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setFeedback("This browser does not support desktop notifications.");
      return;
    }
    if (Notification.permission !== "granted") {
      setFeedback("Grant browser notification permission first to test desktop popups.");
      return;
    }
    try {
      new Notification("Core — Test Notification", {
        body:
          prefs.message_previews_enabled && !prefs.hide_message_contents
            ? "Desktop notifications are working for open Core tabs."
            : "You have a new notification.",
        silent: true,
      });
      setFeedback("Sent a test desktop notification.");
    } catch {
      setFeedback("Could not display a test desktop notification.");
    }
  }

  return (
    <div className="settings-section-stack">
      <section className="settings-group" aria-label="Desktop notifications">
        <h3 className="settings-group-title">Desktop Notifications</h3>
        <p className="settings-description">
          Receive real-time alerts for direct messages, mentions, replies, threads, and friend
          requests while Core is open (active or background tab). True closed-browser push
          notifications require a Web Push service worker and are not enabled yet.
        </p>

        <div className="mt-4 space-y-3">
          <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-card/50 p-3">
            <div>
              <p className="text-sm font-medium">Enable Desktop Notifications</p>
              <p className="text-xs text-muted-foreground">
                Show browser notification popups for eligible incoming events.
              </p>
            </div>
            <Switch
              checked={prefs.desktop_enabled}
              disabled={updatePrefs.isPending}
              aria-label="Enable Desktop Notifications"
              onCheckedChange={handleDesktopToggle}
            />
          </div>

          <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-card/50 p-3">
            <div>
              <p className="text-sm font-medium">Browser Permission Status</p>
              <p className="text-xs text-muted-foreground">
                {permission === "unsupported"
                  ? "This browser does not support the Notification API."
                  : permission === "granted"
                    ? "Desktop notification permission is granted for this origin."
                    : permission === "denied"
                      ? "Desktop notifications are blocked in your browser or OS settings."
                      : "Permission has not been requested yet."}
              </p>
            </div>
            {permission === "default" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void requestBrowserPermission()}
              >
                Allow Browser Notifications
              </Button>
            ) : (
              <span className="settings-field-meta capitalize">{permission}</span>
            )}
          </div>

          <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-card/50 p-3">
            <div>
              <p className="text-sm font-medium">Default Server Notification Mode</p>
              <p className="text-xs text-muted-foreground">
                Applies to servers that do not have a custom notification override.
              </p>
            </div>
            <select
              aria-label="Default Server Notification Mode"
              className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
              value={prefs.default_server_notification_mode}
              disabled={updatePrefs.isPending}
              onChange={(e) =>
                updatePrefs.mutate({
                  default_server_notification_mode: e.target.value as ScopedNotificationMode,
                })
              }
            >
              <option value="all">All Messages</option>
              <option value="mentions">Only @mentions</option>
              <option value="nothing">Nothing</option>
            </select>
          </div>
        </div>
      </section>

      <section className="settings-group" aria-label="Notification sounds">
        <h3 className="settings-group-title">Sounds</h3>
        <div className="mt-3 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium">Enable Notification Sounds</p>
              <p className="text-xs text-muted-foreground">
                Master toggle for all Core notification audio alerts.
              </p>
            </div>
            <Switch
              checked={prefs.sounds_enabled}
              disabled={updatePrefs.isPending}
              aria-label="Enable Notification Sounds"
              onCheckedChange={(checked) => updatePrefs.mutate({ sounds_enabled: checked })}
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium">Direct Message Sounds</p>
              <p className="text-xs text-muted-foreground">
                Play a chime for incoming direct and group messages.
              </p>
            </div>
            <Switch
              checked={prefs.dm_sounds_enabled}
              disabled={updatePrefs.isPending || !prefs.sounds_enabled}
              aria-label="Direct Message Sounds"
              onCheckedChange={(checked) => updatePrefs.mutate({ dm_sounds_enabled: checked })}
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium">Mention &amp; Reply Sounds</p>
              <p className="text-xs text-muted-foreground">
                Play a distinct ping when you are mentioned or replied to.
              </p>
            </div>
            <Switch
              checked={prefs.mention_sounds_enabled}
              disabled={updatePrefs.isPending || !prefs.sounds_enabled}
              aria-label="Mention and Reply Sounds"
              onCheckedChange={(checked) =>
                updatePrefs.mutate({ mention_sounds_enabled: checked })
              }
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium">Friend Request Notifications</p>
              <p className="text-xs text-muted-foreground">
                Notify when someone sends or accepts a friend request.
              </p>
            </div>
            <Switch
              checked={prefs.friend_request_enabled}
              disabled={updatePrefs.isPending}
              aria-label="Friend Request Notifications"
              onCheckedChange={(checked) =>
                updatePrefs.mutate({ friend_request_enabled: checked })
              }
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" onClick={handleTestSound}>
              Test Notification Sound
            </Button>
            {permission === "granted" && (
              <Button type="button" variant="outline" size="sm" onClick={handleTestDesktop}>
                Test Desktop Popup
              </Button>
            )}
          </div>
        </div>
      </section>

      <section className="settings-group" aria-label="Privacy and focus behavior">
        <h3 className="settings-group-title">Privacy &amp; Focus</h3>
        <div className="mt-3 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium">Show Message Previews</p>
              <p className="text-xs text-muted-foreground">
                Include message snippets inside desktop notification popups.
              </p>
            </div>
            <Switch
              checked={prefs.message_previews_enabled}
              disabled={updatePrefs.isPending}
              aria-label="Show Message Previews"
              onCheckedChange={(checked) =>
                updatePrefs.mutate({ message_previews_enabled: checked })
              }
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium">Hide Message Contents (Privacy Mode)</p>
              <p className="text-xs text-muted-foreground">
                Show generic alerts without exposing sender text in desktop notifications.
              </p>
            </div>
            <Switch
              checked={prefs.hide_message_contents}
              disabled={updatePrefs.isPending}
              aria-label="Hide Message Contents"
              onCheckedChange={(checked) =>
                updatePrefs.mutate({ hide_message_contents: checked })
              }
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium">Suppress While Do Not Disturb Is Active</p>
              <p className="text-xs text-muted-foreground">
                {ownStatus.preference === "busy"
                  ? "Do Not Disturb is currently active: popups and sounds are suppressed while unread counts continue updating."
                  : "Suppress desktop popups and sounds whenever your status is set to Busy / Do Not Disturb."}
              </p>
            </div>
            <Switch
              checked={prefs.suppress_in_dnd}
              disabled={updatePrefs.isPending}
              aria-label="Suppress While Do Not Disturb Is Active"
              onCheckedChange={(checked) => updatePrefs.mutate({ suppress_in_dnd: checked })}
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium">Suppress Alerts for Active Conversation</p>
              <p className="text-xs text-muted-foreground">
                Do not show popups for the channel or DM you are actively reading.
              </p>
            </div>
            <Switch
              checked={prefs.suppress_active_conversation}
              disabled={updatePrefs.isPending}
              aria-label="Suppress Alerts for Active Conversation"
              onCheckedChange={(checked) =>
                updatePrefs.mutate({ suppress_active_conversation: checked })
              }
            />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium">Suppress Desktop Alerts While Core Is Focused</p>
              <p className="text-xs text-muted-foreground">
                Only show desktop popups when Core is in the background or unfocused.
              </p>
            </div>
            <Switch
              checked={prefs.suppress_when_focused}
              disabled={updatePrefs.isPending}
              aria-label="Suppress Desktop Alerts While Core Is Focused"
              onCheckedChange={(checked) =>
                updatePrefs.mutate({ suppress_when_focused: checked })
              }
            />
          </div>
        </div>

        {feedback && (
          <p role="status" className="mt-3 text-xs text-muted-foreground">
            {feedback}
          </p>
        )}
      </section>
    </div>
  );
}

function AppearanceSection() {
  const { preferences, updatePreferences, resetPreferences } = usePreferences();
  const id = useId();

  return (
    <div className="settings-section-stack">
      <section className="settings-group" aria-labelledby={`${id}-theme`}>
        <h3 id={`${id}-theme`} className="settings-group-title">Theme</h3>
        <p className="settings-description">
          Core uses its signature dark charcoal and crimson palette.
        </p>
        <div className="settings-choice-grid">
          <div className="settings-choice-card is-selected" aria-current="true">
            <Palette size={18} aria-hidden="true" />
            <div>
              <strong>Core Dark Charcoal</strong>
              <span>Default dark theme with Core red accents</span>
            </div>
          </div>
        </div>
      </section>

      <hr className="settings-divider" />

      <section className="settings-group" aria-labelledby={`${id}-display`}>
        <h3 id={`${id}-display`} className="settings-group-title">Message Display</h3>
        <p className="settings-description">
          Adjust how chat messages are spaced in community channels.
        </p>
        <div className="settings-choice-grid" role="radiogroup" aria-labelledby={`${id}-display`}>
          <button
            type="button"
            role="radio"
            aria-checked={preferences.messageDisplay === "cozy"}
            className={`settings-choice-card${preferences.messageDisplay === "cozy" ? " is-selected" : ""}`}
            onClick={() => updatePreferences({ messageDisplay: "cozy" })}
          >
            <div>
              <strong>Cozy</strong>
              <span>Modern, comfortable spacing with full avatars</span>
            </div>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={preferences.messageDisplay === "compact"}
            className={`settings-choice-card${preferences.messageDisplay === "compact" ? " is-selected" : ""}`}
            onClick={() => updatePreferences({ messageDisplay: "compact" })}
          >
            <div>
              <strong>Compact</strong>
              <span>Tighter vertical spacing to fit more messages onscreen</span>
            </div>
          </button>
        </div>
      </section>

      <hr className="settings-divider" />

      <section className="settings-group" aria-labelledby={`${id}-font-size`}>
        <h3 id={`${id}-font-size`} className="settings-group-title">Chat Font Scaling</h3>
        <p className="settings-description">
          Change the text size of messages in community channels.
        </p>
        <div className="settings-choice-grid" role="radiogroup" aria-labelledby={`${id}-font-size`}>
          {(
            [
              ["14px", "14px (Default)"],
              ["15px", "15px (Medium)"],
              ["16px", "16px (Large)"],
            ] as const
          ).map(([size, label]) => (
            <button
              key={size}
              type="button"
              role="radio"
              aria-checked={preferences.chatFontSize === size}
              className={`settings-choice-card${preferences.chatFontSize === size ? " is-selected" : ""}`}
              onClick={() => updatePreferences({ chatFontSize: size })}
            >
              <div>
                <strong>{label}</strong>
              </div>
            </button>
          ))}
        </div>
      </section>

      <div className="pt-2">
        <Button type="button" variant="outline" size="sm" onClick={resetPreferences}>
          Reset Appearance & Accessibility Defaults
        </Button>
      </div>
    </div>
  );
}

function AccessibilitySection() {
  const { preferences, updatePreferences } = usePreferences();
  const id = useId();

  return (
    <div className="settings-section-stack">
      <section className="settings-group" aria-labelledby={`${id}-motion`}>
        <h3 id={`${id}-motion`} className="settings-group-title">Reduced Motion</h3>
        <p className="settings-description">
          Control transitions and animations across dialogs, menus, and indicators.
        </p>
        <div className="settings-choice-grid" role="radiogroup" aria-labelledby={`${id}-motion`}>
          {(
            [
              ["system", "Sync with system", "Follows your operating system prefers-reduced-motion setting"],
              ["reduce", "Reduce motion", "Minimizes UI transitions and animations"],
              ["full", "Standard motion", "Keeps smooth interface transitions enabled"],
            ] as const
          ).map(([value, title, subtitle]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={preferences.motion === value}
              className={`settings-choice-card${preferences.motion === value ? " is-selected" : ""}`}
              onClick={() => updatePreferences({ motion: value })}
            >
              <div>
                <strong>{title}</strong>
                <span>{subtitle}</span>
              </div>
            </button>
          ))}
        </div>
      </section>

      <hr className="settings-divider" />

      <section className="settings-group" aria-labelledby={`${id}-contrast`}>
        <h3 id={`${id}-contrast`} className="settings-group-title">Contrast & Readability</h3>
        <div className="settings-disabled-list">
          <div className="settings-disabled-row">
            <div>
              <strong>Enhanced Borders & Text Contrast</strong>
              <p>Increases border visibility and muted text brightness across Core.</p>
            </div>
            <Button
              type="button"
              variant={preferences.contrast ? "default" : "outline"}
              size="sm"
              aria-pressed={preferences.contrast}
              onClick={() => updatePreferences({ contrast: !preferences.contrast })}
            >
              {preferences.contrast ? "Enabled" : "Enable"}
            </Button>
          </div>
        </div>
      </section>

      <hr className="settings-divider" />

      <section className="settings-group" aria-labelledby={`${id}-zoom`}>
        <h3 id={`${id}-zoom`} className="settings-group-title">Interface Scale</h3>
        <p className="settings-description">
          Adjust overall interface sizing.
        </p>
        <div className="settings-choice-grid" role="radiogroup" aria-labelledby={`${id}-zoom`}>
          {(
            [
              ["90", "90% (Compact)"],
              ["100", "100% (Default)"],
              ["110", "110% (Comfortable)"],
            ] as const
          ).map(([scale, label]) => (
            <button
              key={scale}
              type="button"
              role="radio"
              aria-checked={preferences.zoom === scale}
              className={`settings-choice-card${preferences.zoom === scale ? " is-selected" : ""}`}
              onClick={() => updatePreferences({ zoom: scale })}
            >
              <div>
                <strong>{label}</strong>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
