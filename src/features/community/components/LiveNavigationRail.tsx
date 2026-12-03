import { useMemo } from "react";
import { Plus, Users } from "lucide-react";
import { Link, useLocation } from "react-router";
import { Brand } from "@/components/common/Brand";
import { Tooltip } from "@/components/ui/tooltip";
import { AddServerDialog } from "@/features/community/components/AddServerDialog";
import { useCurrentUser } from "@/features/community/api/hooks";
import {
  communityHref,
  useCommunitySelection,
} from "@/features/community/api/use-community-selection";
import { useReadStates } from "@/features/notifications/api";
import { resolveServerVisualState } from "@/features/notifications/resolver";
import type { ChannelReadState } from "@/features/notifications/types";
import { cn } from "@/lib/utils";

export function LiveNavigationRail() {
  const { communityItems, community } = useCommunitySelection();
  const profile = useCurrentUser();
  const readStates = useReadStates();
  const { pathname } = useLocation();
  const personal = pathname.startsWith("/app/friends") || pathname.startsWith("/app/messages");

  const { channelsByServer, unreadDmShortcuts, homeBadgeCount, mutedSet } = useMemo(() => {
    const snap = readStates.data;
    const grouped = new Map<string, ChannelReadState[]>();
    const muted = new Set<string>(snap?.muted_communities ?? []);
    if (snap) {
      for (const ch of snap.channels) {
        const list = grouped.get(ch.community_id);
        if (list) list.push(ch);
        else grouped.set(ch.community_id, [ch]);
      }
    }
    // Only genuine unread DM / Group DM conversations produce avatar shortcuts beneath Home.
    // Social notifications (friend requests, acceptances, invites) never create DM shortcuts.
    const shortcuts = (snap?.conversations ?? [])
      .filter(
        (c) =>
          (c.type === "direct" || c.type === "group") &&
          !c.is_muted &&
          (c.has_unread || c.mention_count > 0),
      )
      .sort((a, b) => (b.last_message_at ?? "").localeCompare(a.last_message_at ?? ""));
    // Home icon badge reflects pending incoming friend requests only (no double-counting with DM shortcuts).
    const pendingFriendRequests = Math.max(0, snap?.pending_friend_requests ?? 0);
    return {
      channelsByServer: grouped,
      unreadDmShortcuts: shortcuts,
      homeBadgeCount: pendingFriendRequests,
      mutedSet: muted,
    };
  }, [readStates.data]);

  return (
    <nav className="navigation-rail" aria-label="Communities">
      <Link
        to="/app/friends"
        className={cn("rail-logo", personal && "is-active")}
        aria-label={
          homeBadgeCount > 0
            ? `Core Home, ${homeBadgeCount} pending friend requests`
            : "Core Home"
        }
        title="Friends and direct messages"
        aria-current={personal ? "page" : undefined}
        onKeyDown={(event) => {
          if (event.key !== " ") return;
          event.preventDefault();
          if (!event.repeat) event.currentTarget.click();
        }}
      >
        <div className="rail-logo-surface">
          <Brand markOnly />
        </div>
        {homeBadgeCount > 0 && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-1 -right-1 z-10 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground ring-2 ring-background"
          >
            {homeBadgeCount > 99 ? "99+" : homeBadgeCount}
          </span>
        )}
      </Link>
      {unreadDmShortcuts.length > 0 && (
        <>
          <div className="rail-dm-shortcuts" aria-label="Unread direct messages">
            {unreadDmShortcuts.map((conv) => {
              const label = conv.display_name || (conv.type === "group" ? "Group DM" : "Direct Message");
              const badgeCount = Math.max(conv.mention_count, conv.has_unread ? 1 : 0);
              const isSelected = pathname === `/app/messages/${conv.conversation_id}`;
              const initials = Array.from(label).slice(0, 2).join("").toLocaleUpperCase();
              return (
                <Tooltip
                  key={conv.conversation_id}
                  content={`${label} (${badgeCount} unread)`}
                >
                  <div className="relative flex items-center justify-center">
                    <Link
                      to={`/app/messages/${conv.conversation_id}`}
                      aria-label={`${label}, ${badgeCount} unread messages`}
                      aria-current={isSelected ? "page" : undefined}
                      className={cn(
                        "rail-link rail-dm-shortcut",
                        isSelected ? "is-active" : "has-unread",
                      )}
                    >
                      {conv.avatar_url ? (
                        <img
                          src={conv.avatar_url}
                          alt=""
                          className="size-full rounded-[inherit] object-cover"
                        />
                      ) : conv.type === "group" ? (
                        <Users size={20} aria-hidden="true" />
                      ) : (
                        <span className="text-sm font-semibold" aria-hidden="true">
                          {initials}
                        </span>
                      )}
                    </Link>
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -bottom-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground ring-2 ring-background"
                    >
                      {badgeCount > 99 ? "99+" : badgeCount}
                    </span>
                  </div>
                </Tooltip>
              );
            })}
          </div>
          <div className="rail-separator" role="separator" />
        </>
      )}
      <div className="rail-links">
        {communityItems.map((item) => {
          const isActive = !personal && community?.id === item.id;
          const isMuted = mutedSet.has(item.id);
          const visual = resolveServerVisualState(
            channelsByServer.get(item.id) ?? [],
            isMuted,
            isActive,
          );
          const hasUnread = visual.showUnreadServerPill;
          const mentions = visual.unreadMentionCount;
          return (
            <Tooltip key={item.id} content={item.name}>
              <div className="relative flex items-center justify-center">
                <Link
                  to={communityHref(item.id)}
                  aria-label={
                    mentions > 0
                      ? `${item.name}, ${mentions} unread mentions`
                      : hasUnread
                        ? `${item.name}, unread messages`
                        : item.name
                  }
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "rail-link",
                    isActive && "is-active",
                    hasUnread && "has-unread",
                    isMuted && !isActive && "opacity-60 hover:opacity-100",
                  )}
                >
                  {item.icon_url ? (
                    <img
                      src={item.icon_url}
                      alt=""
                      className="size-full rounded-[inherit] object-cover"
                    />
                  ) : (
                    <span className="text-sm font-semibold" aria-hidden="true">
                      {Array.from(item.name).slice(0, 2).join("").toLocaleUpperCase()}
                    </span>
                  )}
                </Link>
                {mentions > 0 && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -bottom-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground ring-2 ring-background"
                  >
                    {mentions > 99 ? "99+" : mentions}
                  </span>
                )}
              </div>
            </Tooltip>
          );
        })}
        <AddServerDialog>
          <button
            className="rail-link rail-add"
            aria-label="Add server"
            disabled={!profile.isSuccess}
          >
            <Plus size={29} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </AddServerDialog>
      </div>
    </nav>
  );
}
