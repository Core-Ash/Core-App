import { Fragment } from "react";
import { UserProfilePopover } from "@/features/profiles/UserProfilePopover";
import { visibleMentions, type Mention } from "./model";

const URL_PATTERN = /https?:\/\/[^\s<>"`]+/g;
/** Trims trailing punctuation, keeping a closing paren only when balanced (matches server-side preview detection). */
function trimUrl(candidate: string) {
  let value = candidate;
  for (;;) {
    let next = value.replace(/[.,!?:;'*_~]+$/, "");
    if (next.endsWith(")") && (next.match(/\(/g)?.length ?? 0) < (next.match(/\)/g)?.length ?? 0)) next = next.slice(0, -1);
    if (next === value) return value;
    value = next;
  }
}
function safeHref(value: string) {
  try { const url = new URL(value); return (url.protocol === "https:" || url.protocol === "http:") && url.hostname ? url.href : null; } catch { return null; }
}
/** Plain text with http(s) URLs rendered as external links. Text is never altered. */
export function LinkifiedText({ text }: { text: string }) {
  const parts = [];
  let position = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const raw = trimUrl(match[0]);
    const href = safeHref(raw);
    if (!href || match.index === undefined) continue;
    parts.push(text.slice(position, match.index));
    parts.push(<a key={match.index} className="message-link" href={href} target="_blank" rel="noopener noreferrer nofollow ugc">{raw}</a>);
    position = match.index + raw.length;
  }
  parts.push(text.slice(position));
  return <>{parts}</>;
}

export function MentionText({ body, mentions = [], communityId, currentUserId }: { body: string; mentions?: Mention[]; communityId?: string; currentUserId?: string }) {
  const parts = [];
  let position = 0;
  for (const mention of visibleMentions(body, mentions)) {
    parts.push(<Fragment key={`text-${position}`}><LinkifiedText text={body.slice(position, mention.start)} /></Fragment>);
    const own = mention.kind === "user" && mention.id === currentUserId;
    const mass = mention.kind === "everyone" || mention.kind === "here";
    const className = `message-mention${own ? " message-mention--personal" : ""}${mass ? " message-mention--mass" : ""}${mention.kind === "role" ? " message-mention--role" : ""}`;
    const label = mention.label ? `@${mention.label}` : body.slice(mention.start, mention.end);
    parts.push(mention.kind === "user" && mention.profile ? <UserProfilePopover key={`mention-${mention.start}`} profile={mention.profile} communityId={communityId}><span role="button" tabIndex={0} className={className} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.currentTarget.click(); } }}>{label}</span></UserProfilePopover> : <span key={`mention-${mention.start}`} className={className} title={mention.kind === "here" ? "Online alerts unavailable" : mention.kind === "role" ? "Server role" : undefined}>{label}</span>);
    position = mention.end;
  }
  parts.push(<Fragment key={`text-${position}`}><LinkifiedText text={body.slice(position)} /></Fragment>);
  return <>{parts}</>;
}
