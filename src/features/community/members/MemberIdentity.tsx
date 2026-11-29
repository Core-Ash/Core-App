import { UserAvatar } from "@/components/common/UserAvatar";
import { PresenceAvatar } from "@/components/common/PresenceAvatar";
import { UserProfilePopover } from "@/features/profiles/UserProfilePopover";
import { UserContextMenu } from "@/features/profiles/UserContextMenu";
import type { MemberRole, PublicProfile } from "@/lib/api/types";
import { displayName, fullUsername, publicUsername } from "@/lib/display-name";

export function MemberIdentity({ profile, roles, joinedAt, communityId, avatar = true, username = true, label, nameColor, presence = false, detail }: {
  profile: PublicProfile; roles?: MemberRole[]; joinedAt?: string; communityId?: string; avatar?: boolean; username?: boolean; label?: string; nameColor?: string | null;
  /** Show the user's live public status on the avatar. */
  presence?: boolean;
  /** Replaces the secondary line (for example a status label). */
  detail?: string;
}) {
  const name = displayName(profile);
  const handle = fullUsername(profile) || publicUsername(profile);
  return (
    <UserContextMenu profile={profile}>
      <UserProfilePopover profile={profile} roles={roles} joinedAt={joinedAt} communityId={communityId}>
        <button type="button" className="member-identity" title={name} aria-label={`View profile for ${name}`}>
          {avatar && (presence
            ? <PresenceAvatar userId={profile.id}><UserAvatar user={{ name, email: "", image: profile.avatar_url }} className="size-9 shrink-0" /></PresenceAvatar>
            : <UserAvatar user={{ name, email: "", image: profile.avatar_url }} className="size-9 shrink-0" />)}
          <span className="min-w-0 text-left">
            <span className="block truncate font-medium" style={nameColor ? { color: nameColor } : undefined}>{label ?? name}</span>
            {detail ? <span className="block truncate text-xs text-muted-foreground">{detail}</span>
              : username && handle && <span className="block truncate text-xs text-muted-foreground">{fullUsername(profile) || `@${handle}`}</span>}
          </span>
        </button>
      </UserProfilePopover>
    </UserContextMenu>
  );
}
