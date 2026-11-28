import { memo, useState, type CSSProperties } from "react";
import { ExternalLink, Play, X } from "lucide-react";
import type { MessageAttachment, MessageEmbed } from "@/lib/api/types";
import { MediaViewer } from "@/features/media/MediaViewer";
import { cn } from "@/lib/utils";

const external = { target: "_blank", rel: "noopener noreferrer nofollow ugc" } as const;
// Privacy-enhanced player host; only validated 11-character IDs reach it.
const YOUTUBE_EMBED = "https://www.youtube-nocookie.com/embed/";

function accent(embed: MessageEmbed): CSSProperties {
  return (embed.color ? { "--embed-accent": embed.color } : {}) as CSSProperties;
}
function fileName(url: string) {
  try { return decodeURIComponent(new URL(url).pathname.split("/").filter(Boolean).pop() ?? "") || new URL(url).hostname; } catch { return url; }
}
function ratio(width?: number, height?: number) {
  return width && height ? { aspectRatio: `${width} / ${height}` } : undefined;
}

function EmbedHeader({ embed }: { embed: MessageEmbed }) {
  return <>
    {embed.provider && (embed.provider.url
      ? <a className="embed-provider" href={embed.provider.url} {...external}>{embed.provider.name}</a>
      : <div className="embed-provider">{embed.provider.name}</div>)}
    {embed.author && (embed.author.url
      ? <a className="embed-author" href={embed.author.url} {...external}>{embed.author.name}</a>
      : <div className="embed-author">{embed.author.name}</div>)}
    {embed.title && <a className="embed-title" href={embed.url} {...external}>{embed.title}</a>}
  </>;
}

function YouTubePlayer({ embed }: { embed: MessageEmbed }) {
  const [playing, setPlaying] = useState(false);
  const video = embed.youtube!;
  const label = `Play ${embed.title ?? "YouTube video"}`;
  if (playing) {
    const query = new URLSearchParams({ autoplay: "1", rel: "0", ...(video.start ? { start: String(video.start) } : {}) });
    return <div className="embed-video-frame">
      <iframe
        src={`${YOUTUBE_EMBED}${video.id}?${query}`}
        title={embed.title ?? "YouTube video player"}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
      />
    </div>;
  }
  const thumbnail = embed.thumbnail && <img src={embed.thumbnail.url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />;
  // Click-to-load: no third-party player (or tracking) until the user asks for it.
  return <div className="embed-video-frame">
    {thumbnail}
    <div className="embed-video-controls">
      {video.embeddable && <button type="button" className="embed-video-control" onClick={() => setPlaying(true)} aria-label={label} title="Play"><Play fill="currentColor" aria-hidden="true" /></button>}
      <a className="embed-video-control" href={embed.url} {...external} aria-label={video.embeddable ? "Open in browser" : `Watch ${embed.title ?? "video"} on YouTube (embedding unavailable)`} title="Open in browser"><ExternalLink aria-hidden="true" /></a>
    </div>
  </div>;
}

function ImageEmbed({ embed, onOpen }: { embed: MessageEmbed; onOpen: () => void }) {
  const [failed, setFailed] = useState(false);
  const image = embed.image!;
  if (failed) return <a className="embed-media-fallback" href={embed.url} {...external}>{fileName(embed.url)}</a>;
  return <button type="button" className="embed-inline-image" onClick={onOpen} aria-label={`Open image ${fileName(embed.url)}`}>
    <img src={image.url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" style={ratio(image.width, image.height)} onError={() => setFailed(true)} />
  </button>;
}

function LinkCard({ embed, onOpenImage }: { embed: MessageEmbed; onOpenImage: (url: string) => void }) {
  const youtube = Boolean(embed.youtube);
  return <article className={cn("embed-card", embed.thumbnail && !youtube && "has-thumbnail")} style={accent(embed)}>
    <div className="embed-text">
      <EmbedHeader embed={embed} />
      {embed.description && <p className="embed-description">{embed.description}</p>}
    </div>
    {youtube && <YouTubePlayer embed={embed} />}
    {!youtube && embed.thumbnail && <button type="button" className="embed-thumbnail" onClick={() => onOpenImage(embed.thumbnail!.url)} aria-label="Open preview image">
      <img src={embed.thumbnail.url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
    </button>}
    {!youtube && embed.image && <button type="button" className="embed-large-image" onClick={() => onOpenImage(embed.image!.url)} aria-label="Open preview image">
      <img src={embed.image.url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" style={ratio(embed.image.width, embed.image.height)} />
    </button>}
  </article>;
}

function Embed({ embed, onOpenImage }: { embed: MessageEmbed; onOpenImage: (url: string) => void }) {
  switch (embed.type) {
    case "image":
      return <ImageEmbed embed={embed} onOpen={() => onOpenImage(embed.image!.url)} />;
    case "video":
      if (embed.youtube) return <LinkCard embed={embed} onOpenImage={onOpenImage} />;
      return <video className="embed-inline-video" src={embed.video!.url} controls preload="metadata" playsInline aria-label={`Video ${fileName(embed.url)}`} />;
    case "audio":
      return <article className="embed-card embed-audio" style={accent(embed)}>
        <a className="embed-title" href={embed.url} {...external}>{fileName(embed.url)}</a>
        <audio src={embed.audio!.url} controls preload="none" aria-label={`Audio ${fileName(embed.url)}`} />
      </article>;
    default:
      return <LinkCard embed={embed} onOpenImage={onOpenImage} />;
  }
}

/** Discord-style link previews beneath a message. Remote text is rendered as plain React text. */
export const MessageEmbeds = memo(function MessageEmbeds({ embeds, onSuppress }: { embeds?: readonly MessageEmbed[]; onSuppress?: () => void }) {
  const [viewing, setViewing] = useState<number | null>(null);
  if (!embeds?.length) return null;
  const images: MessageAttachment[] = embeds.flatMap((embed) => [embed.image, embed.thumbnail].filter((m) => m && !embed.youtube).map((m) => ({ id: m!.url, name: fileName(m!.url), content_type: "image/*", size_bytes: 0, url: m!.url })));
  const open = (url: string) => setViewing(Math.max(0, images.findIndex((item) => item.url === url)));
  return <div className="message-embeds" role="group" aria-label="Link previews">
    {onSuppress && <button type="button" className="embed-suppress" onClick={onSuppress} aria-label="Remove all embeds" title="Remove all embeds"><X aria-hidden="true" /></button>}
    {embeds.map((embed, index) => <Embed key={`${embed.url}-${index}`} embed={embed} onOpenImage={open} />)}
    {viewing !== null && images.length > 0 && <MediaViewer items={images} index={viewing} onIndexChange={setViewing} onClose={() => setViewing(null)} />}
  </div>;
});
