import { useState, type SubmitEvent } from "react";
import { Check, Menu, MessageCircle, Search, Users, UserPlus, X } from "lucide-react";
import { useOutletContext, useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiNotice } from "@/components/common/ApiNotice";
import { FriendListSkeleton } from "@/components/common/skeleton/Skeletons";
import type { WorkspaceNavigation } from "@/components/layout/AppLayout";
import { MemberIdentity } from "@/features/community/members/MemberIdentity";
import { ApplicationProfileState } from "@/features/community/components/ApplicationProfile";
import { useCurrentUser } from "@/features/community/api/hooks";
import { conversationQueryKeys } from "@/features/conversations/api";
import { useOpenConversation } from "@/features/conversations/use-open-conversation";
import { useFriendAction, useFriendCounts, useFriendList, type FriendRequest, type ListKind } from "@/features/friends/api";
import { UserActionsMenu } from "@/features/friends/UserActionsMenu";
import { UserAvatar } from "@/components/common/UserAvatar";
import { PresenceAvatar } from "@/components/common/PresenceAvatar";
import { UserContextMenu } from "@/features/profiles/UserContextMenu";
import { UserProfilePopover } from "@/features/profiles/UserProfilePopover";
import { apiErrorMessage, ApiError } from "@/lib/api/errors";
import { displayName, fullUsername, validUserTag } from "@/lib/display-name";
import type { ConversationSummary, PublicProfile } from "@/lib/api/types";
import { STATUS_LABELS } from "@/components/ui/status-labels";
import { usePresence, usePresenceAvailable, usePresenceList } from "@/lib/realtime/use-presence";

type Tab = ListKind | "online" | "add";
export function FriendsPage() {
  const me = useCurrentUser();
  const counts = useFriendCounts();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>("friends");
  const navigation = useOutletContext<WorkspaceNavigation | undefined>();
  const activeTab: Tab = params.has("search") ? "friends" : tab;
  function selectTab(next: Tab) {
    if (params.has("search")) setParams({}, { replace: true });
    setTab(next);
  }
  if (!me.isSuccess) return <ApplicationProfileState />;
  return <div className="friends-page">
    <header className="friends-header">
      {navigation && <button className="icon-button community-menu-toggle" aria-label="Open navigation" onClick={navigation.openNavigation}><Menu size={20} aria-hidden="true" /></button>}
      <h1><Users size={20} aria-hidden="true" />Friends</h1>
      <nav aria-label="Friends filters">
        {([ ["online", "Online"], ["friends", "All"], ["requests", "Pending"], ["blocked", "Blocked"], ["add", "Add Friend"] ] as const).map(([key, label]) => {
          const incomingCount = counts.data?.incoming ?? 0;
          const totalPending = (counts.data?.incoming ?? 0) + (counts.data?.outgoing ?? 0);
          return (
            <button key={key} aria-current={activeTab === key ? "page" : undefined} className={key === "add" ? "friends-add-tab" : ""} onClick={() => selectTab(key)}>
              <span>{label}</span>
              {key === "requests" && incomingCount > 0 && (
                <span className="friends-tab-badge" aria-label={`${incomingCount} incoming`}>{incomingCount}</span>
              )}
              {key === "requests" && incomingCount === 0 && totalPending > 0 && (
                <span className="friends-tab-badge friends-tab-badge-muted" aria-label={`${totalPending} pending`}>{totalPending}</span>
              )}
            </button>
          );
        })}
      </nav>
    </header>
    <div className="friends-workspace">
      <div className="friends-content">{activeTab === "add" ? <AddFriend /> : <FriendList key={activeTab} kind={activeTab === "online" ? "friends" : activeTab} onlineOnly={activeTab === "online"} onAdd={() => selectTab("add")} />}</div>
      <aside className="friends-activity" aria-label="Friend activity"><h2>Active Now</h2><div className="friends-activity-empty"><h3>It's quiet for now</h3><p>When your friends start playing games or joining activities, you'll see them here.</p></div></aside>
    </div>
  </div>;
}

function AddFriend() {
  const [username, setUsername] = useState("");
  const [validation, setValidation] = useState("");
  const mutation = useFriendAction();
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending) return;
    if (!validUserTag(username)) { setValidation("Enter a complete Core username, such as Ash#0007."); return; }
    setValidation(""); mutation.mutate({ action: "send", username });
  }
  let error = mutation.error ? apiErrorMessage(mutation.error) : "";
  if (mutation.error instanceof ApiError) {
    if (mutation.error.status === 404) error = "User not found. Check the full username and all four digits.";
    if (mutation.error.status === 409) error = "You are already friends or a request is already pending. Check All and Pending.";
    if (mutation.error.status === 403) error = "Cannot send a friend request to this user.";
    if (mutation.error.status === 400) error = "Check the username. You cannot add yourself.";
  }
  return <section className="friends-add-section">
    <div className="friends-section-heading"><UserPlus size={22} aria-hidden="true" /><h2>Add Friend</h2></div>
    <p>You can add friends using their complete Core username.</p>
    <form onSubmit={submit} className="friends-add-form" aria-busy={mutation.isPending}>
      <label className="sr-only" htmlFor="friend-username">Full username</label>
      <Input id="friend-username" placeholder="Ash#6321" value={username} maxLength={37} autoComplete="off" spellCheck={false} aria-describedby="friend-feedback" aria-invalid={Boolean(validation)} onChange={(event) => { setUsername(event.target.value); setValidation(""); mutation.reset(); }} disabled={mutation.isPending} />
      <Button disabled={mutation.isPending || !username.trim()} type="submit">{mutation.isPending ? "Sending…" : "Send Friend Request"}</Button>
    </form>
    <div id="friend-feedback" className="mt-3 text-sm">
      {(validation || error) && <p role="alert" className="text-destructive">{validation || error}</p>}
      {mutation.isSuccess && <p role="status">{mutation.data === "accepted" ? "Friend request accepted. You’re now friends." : "Friend request sent."}</p>}
    </div>
    <p className="mt-4 text-xs text-muted-foreground">Usernames are matched exactly, ignoring capitalization. Include the # and all four digits.</p>
  </section>;
}

function FriendList({ kind, onlineOnly = false, onAdd }: { kind: ListKind; onlineOnly?: boolean; onAdd: () => void }) {
  const [search, setSearch] = useState("");
  const [menuId, setMenuId] = useState<string | null>(null);
  const [params] = useSearchParams();
  const query = useFriendList(kind);
  const counts = useFriendCounts();
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const unique = [...new Map(items.map((item) => [item.id, item])).values()];
  const live = usePresenceAvailable();
  const presence = usePresenceList(kind === "friends" ? unique.map((item) => item.id) : []);
  // Online = visible online, idle or do not disturb. Invisible friends read as offline.
  const isOnline = (id: string) => { const status = presence.get(id); return status !== undefined && status !== "offline"; };
  const matching = unique.filter((item) => {
    const q = search.trim().toLowerCase();
    if (kind === "friends") {
      if (onlineOnly && !isOnline(item.id)) return false;
      if (!q) return true;
      const profile = item as PublicProfile;
      return `${profile.display_name} ${fullUsername(profile)}`.toLowerCase().includes(q);
    }
    if (!q) return true;
    const profile = kind === "requests" ? (item as FriendRequest).profile : (item as PublicProfile);
    return `${profile.display_name} ${fullUsername(profile)}`.toLowerCase().includes(q);
  });
  const label = onlineOnly ? "Online friends" : kind === "friends" ? "All friends" : kind === "blocked" ? "Blocked users" : "Pending requests";
  if (query.isPending) return <FriendListSkeleton showSearch variant={kind === "requests" ? "requests" : "friends"} />;
  if (query.isError && !query.data) return <ApiNotice error={query.error} onRetry={() => void query.refetch()} />;
  const requests = kind === "requests" ? matching as FriendRequest[] : [];
  const incomingRequests = requests.filter((request) => request.incoming);
  const outgoingRequests = requests.filter((request) => !request.incoming);
  const searchPlaceholder = kind === "requests" ? "Search pending requests" : kind === "blocked" ? "Search blocked users" : "Search friends";
  return <section className="friends-list-section" aria-label={label}>
    <div className="friends-search"><label className="sr-only" htmlFor="friends-search">{searchPlaceholder}</label><Input id="friends-search" autoFocus={params.has("search")} placeholder={searchPlaceholder} value={search} onChange={(event) => setSearch(event.target.value)} /><Search size={16} aria-hidden="true" /></div>
    {!(kind === "requests" && matching.length > 0) && <div className="friends-list-heading"><h2>{label} <span>— {onlineOnly ? `${unique.filter((item) => isOnline(item.id)).length}${query.hasNextPage ? "+" : ""}` : counts.data ? (kind === "requests" ? counts.data.incoming + counts.data.outgoing : counts.data[kind]) : `${unique.length}${query.hasNextPage ? "+" : ""}`}</span></h2></div>}
    {query.error && <ApiNotice error={query.error} onRetry={() => void query.refetch()} />}
    {!matching.length && <div className="friends-empty"><Users size={28} aria-hidden="true" /><h3>{onlineOnly && !search.trim() && unique.length ? (live ? "No one's around right now" : "Presence is unavailable") : search.trim() ? "No matching results" : kind === "friends" ? "No friends yet" : kind === "requests" ? "No pending friend requests" : "No blocked users"}</h3><p>{onlineOnly && !search.trim() && unique.length ? (live ? "Friends who are online, idle or on Do Not Disturb appear here." : "Live status will appear once the realtime connection is restored.") : search.trim() ? "Try another display name or complete Core username." : kind === "friends" ? "Add someone using their Core username to get started." : kind === "requests" ? "Incoming and outgoing friend requests will appear here." : "You can manage blocked accounts here."}</p>{kind === "friends" && !search.trim() && !unique.length && <Button size="sm" onClick={onAdd}>Add Friend</Button>}</div>}
    {kind === "requests" && matching.length > 0 ? <>
      {incomingRequests.length > 0 && <RequestSection title="Incoming Friend Requests" total={search.trim() ? incomingRequests.length : counts.data?.incoming} requests={incomingRequests} menuId={menuId} onMenuChange={setMenuId} />}
      {outgoingRequests.length > 0 && <RequestSection title="Outgoing Friend Requests" total={search.trim() ? outgoingRequests.length : counts.data?.outgoing} requests={outgoingRequests} menuId={menuId} onMenuChange={setMenuId} />}
    </> : <ul className="friends-list">{(matching as PublicProfile[]).map((profile) => <FriendRow key={profile.id} profile={profile} blocked={kind === "blocked"} menuOpen={menuId === profile.id} onMenuChange={(open) => setMenuId((current) => open ? profile.id : current === profile.id ? null : current)} />)}</ul>}
    {search.trim() && query.hasNextPage && <p className="friends-search-note">Searching loaded friends. Load more to include the rest.</p>}
    {query.hasNextPage && <Button variant="outline" className="mt-4" disabled={query.isFetching} onClick={() => void query.fetchNextPage()}>{query.isFetching ? "Loading…" : "Load more"}</Button>}
  </section>;
}

function RequestSection({ title, requests, total, menuId, onMenuChange }: { title: string; requests: FriendRequest[]; total?: number; menuId: string | null; onMenuChange: (id: string | null) => void }) {
  return <section className="friends-request-section" aria-label={title}><h3>{title} — {total ?? requests.length}</h3><ul className="friends-list">{requests.map((request) => <RequestRow key={request.id} request={request} menuOpen={menuId === request.profile.id} onMenuChange={(open) => onMenuChange(open ? request.profile.id : menuId === request.profile.id ? null : menuId)} />)}</ul></section>;
}
function RequestRow({ request, menuOpen, onMenuChange }: { request: FriendRequest; menuOpen: boolean; onMenuChange: (open: boolean) => void }) {
  const mutation = useFriendAction();
  const name = displayName(request.profile);
  return (
    <li className="friend-row friend-request-row">
      <UserContextMenu profile={request.profile}>
        <UserProfilePopover profile={request.profile}>
          <button
            type="button"
            className="friend-request-identity"
            title={name}
            aria-label={`View profile for ${name}`}
          >
            <PresenceAvatar userId={request.profile.id}>
              <UserAvatar user={{ name, email: "", image: request.profile.avatar_url }} className="size-10 shrink-0" />
            </PresenceAvatar>
            <span className="friend-request-meta">
              <span className="friend-request-name">{name}</span>
              <span className="friend-request-detail">
                {request.incoming ? "Incoming Friend Request" : "Outgoing Friend Request"}{" "}
                <time dateTime={request.created_at}>
                  {new Date(request.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                </time>
              </span>
            </span>
          </button>
        </UserProfilePopover>
      </UserContextMenu>
      <div className="friend-row-actions">
        {request.incoming && (
          <button
            type="button"
            className="friend-options-trigger friend-action-accept"
            aria-label="Accept"
            title="Accept"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate({ action: "accept", id: request.id })}
          >
            <Check size={18} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          className={`friend-options-trigger ${request.incoming ? "friend-action-decline" : "friend-action-cancel"}`}
          aria-label={request.incoming ? "Decline" : "Cancel Request"}
          title={request.incoming ? "Decline" : "Cancel Request"}
          disabled={mutation.isPending}
          onClick={() => mutation.mutate({ action: request.incoming ? "decline" : "cancel", id: request.id })}
        >
          <X size={18} aria-hidden="true" />
        </button>
        {request.incoming && <UserActionsMenu profile={request.profile} open={menuOpen} onOpenChange={onMenuChange} />}
        {mutation.error && <p role="alert" className="text-xs text-destructive">{apiErrorMessage(mutation.error)}</p>}
      </div>
    </li>
  );
}
function FriendRow({ profile, blocked, menuOpen, onMenuChange }: { profile: PublicProfile; blocked: boolean; menuOpen: boolean; onMenuChange: (open: boolean) => void }) {
  const mutation = useFriendAction();
  const queries = useQueryClient();
  const { openExisting, openDirect, isPending, error } = useOpenConversation();

  function openDm() {
    if (blocked || isPending) return;
    const conversations = queries.getQueryData<ConversationSummary[]>(conversationQueryKeys.conversations);
    const existing = conversations?.find(
      (conversation) =>
        conversation.type === "direct" &&
        conversation.members.some((member) => member.profile.id === profile.id),
    );
    if (existing) {
      openExisting(existing.id);
      return;
    }
    void openDirect(profile.id).catch(() => {});
  }

  return (
    <li
      className={`friend-row${blocked ? "" : " friend-row-clickable"}`}
      onClick={blocked ? undefined : openDm}
    >
      {blocked ? (
        <MemberIdentity profile={profile} />
      ) : (
        <div className="min-w-0 flex-1">
          <FriendIdentity profile={profile} onOpenDm={openDm} disabled={isPending} />
          {error && <p role="alert" className="mt-1 text-xs text-destructive">{apiErrorMessage(error)}</p>}
        </div>
      )}
      {blocked ? (
        <div>
          <Button
            size="sm"
            variant="outline"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate({ action: "unblock", id: profile.id })}
          >
            Unblock
          </Button>
          {mutation.error && <p role="alert">{apiErrorMessage(mutation.error)}</p>}
        </div>
      ) : (
        <div
          className="friend-row-actions"
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            className="friend-options-trigger"
            aria-label={`Send message to ${displayName(profile)}`}
            title="Message"
            disabled={isPending}
            onClick={openDm}
          >
            <MessageCircle size={17} aria-hidden="true" />
          </button>
          <UserActionsMenu profile={profile} open={menuOpen} onOpenChange={onMenuChange} />
        </div>
      )}
    </li>
  );
}

function FriendIdentity({ profile, onOpenDm, disabled }: { profile: PublicProfile; onOpenDm: () => void; disabled?: boolean }) {
  const status = usePresence(profile.id);
  const name = displayName(profile);
  const detail = status ? STATUS_LABELS[status] : undefined;
  return (
    <UserContextMenu profile={profile}>
      <button
        type="button"
        className="member-identity"
        title={name}
        aria-label={`Message ${name}`}
        disabled={disabled}
        onClick={(event) => {
          event.stopPropagation();
          onOpenDm();
        }}
      >
        <PresenceAvatar userId={profile.id}>
          <UserAvatar user={{ name, email: "", image: profile.avatar_url }} className="size-9 shrink-0" />
        </PresenceAvatar>
        <span className="min-w-0 text-left">
          <span className="block truncate font-medium">{name}</span>
          {detail && <span className="block truncate text-xs text-muted-foreground">{detail}</span>}
        </span>
      </button>
    </UserContextMenu>
  );
}
