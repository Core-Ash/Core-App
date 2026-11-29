import { useMemo } from "react";
import { Users } from "lucide-react";
import { ApiNotice } from "@/components/common/ApiNotice";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";
import { useMembers } from "@/features/community/api/hooks";
import { MemberIdentity } from "@/features/community/members/MemberIdentity";
import { MemberSidebarSkeleton } from "@/components/common/skeleton/Skeletons";
import type { ServerMember } from "@/lib/api/types";
import { usePresenceAvailable, usePresenceList } from "@/lib/realtime/use-presence";

interface MemberGroup {
  id: string;
  name: string;
  count: number;
  members: ServerMember[];
}

export function MemberDirectory({ communityId, channelId }: { communityId: string; channelId?: string }) {
  const query = useMembers(communityId, channelId, "");
  const members = useMemo(
    () => [...new Map(query.data?.pages.flatMap((page) => page.items).map((member) => [member.id, member])).values()],
    [query.data?.pages]
  );
  const total = query.data?.pages[0]?.total;
  const memberIds = useMemo(() => members.map((member) => member.id), [members]);
  const presence = usePresenceList(memberIds);
  // Without live presence (realtime unavailable) keep the plain role grouping
  // instead of wrongly listing everyone as offline.
  const live = usePresenceAvailable();
  const hasMore = Boolean(query.hasNextPage);

  const groups = useMemo(() => {
    const roleGroupsMap = new Map<string, { id: string; name: string; position: number; members: ServerMember[] }>();
    const onlineMembers: ServerMember[] = [];
    const offlineMembers: ServerMember[] = [];

    for (const member of members) {
      // Like Discord: hoisted roles group only visible-online members (online, idle,
      // do not disturb); offline and invisible members share one Offline group.
      // Unknown (not yet delivered) counts as online to avoid a flash of "offline".
      if (live && presence.get(member.id) === "offline") {
        offlineMembers.push(member);
        continue;
      }
      // Find roles with hoist: true, sorted by highest position first
      const hoistedRoles = (member.roles || [])
        .filter((r) => r.hoist && r.name !== "@everyone")
        .sort((a, b) => b.position - a.position);

      const topHoistedRole = hoistedRoles[0];
      if (topHoistedRole) {
        if (!roleGroupsMap.has(topHoistedRole.id)) {
          roleGroupsMap.set(topHoistedRole.id, {
            id: topHoistedRole.id,
            name: topHoistedRole.name,
            position: topHoistedRole.position,
            members: [],
          });
        }
        roleGroupsMap.get(topHoistedRole.id)!.members.push(member);
      } else {
        onlineMembers.push(member);
      }
    }

    // Sort role groups descending by position
    const sortedRoleGroups: MemberGroup[] = Array.from(roleGroupsMap.values())
      .sort((a, b) => b.position - a.position)
      .map((g) => ({
        id: g.id,
        name: g.name,
        count: g.members.length,
        members: g.members,
      }));

    const result: MemberGroup[] = [...sortedRoleGroups];
    if (live) {
      result.push({ id: "online", name: "Online", count: onlineMembers.length, members: onlineMembers });
      const onlineTotal = members.length - offlineMembers.length;
      result.push({
        id: "offline",
        name: "Offline",
        // Unloaded pages have unknown presence; only count them once everything is loaded.
        count: !hasMore && total !== undefined ? Math.max(offlineMembers.length, total - onlineTotal) : offlineMembers.length,
        members: offlineMembers,
      });
    } else if (onlineMembers.length > 0 || sortedRoleGroups.length === 0) {
      result.push({
        id: "online",
        name: sortedRoleGroups.length > 0 ? "Online" : "Members",
        count: sortedRoleGroups.length > 0 ? onlineMembers.length : (total ?? onlineMembers.length),
        members: onlineMembers,
      });
    }

    return result;
  }, [members, total, live, presence, hasMore]);

  return (
    <div className="member-sidebar-content" aria-label={channelId ? "Channel member directory" : "Community member directory"}>
      <div className="member-sidebar-scroll">
        {query.isError ? (
          <ApiNotice compact error={query.error} onRetry={() => { void query.refetch(); }} />
        ) : query.isPending ? (
          <MemberSidebarSkeleton count={6} />
        ) : members.length ? (
          <>
            {groups.map((group) => {
              if (group.members.length === 0) return null;
              return (
                <div key={group.id} className="member-group-section mb-4">
                  <h2 className="member-list-heading">
                    {group.name} — {group.count}
                  </h2>
                  <ul className="member-list" aria-label={group.name}>
                    {group.members.map((member) => {
                      const coloredRole = [...(member.roles || [])].sort((a, b) => b.position - a.position).find((r) => r.color);
                      return (
                        <li className={group.id === "offline" ? "member-row member-row-offline" : "member-row"} key={member.id}>
                          <MemberIdentity
                            profile={member}
                            label={member.nickname ?? undefined}
                            communityId={communityId}
                            roles={member.roles}
                            joinedAt={member.joined_at}
                            username={false}
                            nameColor={coloredRole?.color}
                            presence
                          />
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
            {query.hasNextPage && (
              <Button size="sm" variant="ghost" disabled={query.isFetching} onClick={() => { void query.fetchNextPage(); }}>
                {query.isFetchingNextPage ? "Loading members…" : "Load more members"}
              </Button>
            )}
          </>
        ) : (
          <>
            <h2 className="member-list-heading">Members{total !== undefined ? ` — ${total}` : ""}</h2>
            <EmptyState icon={Users} title="No members to show" description="There are no visible members here yet." />
          </>
        )}
      </div>
    </div>
  );
}
