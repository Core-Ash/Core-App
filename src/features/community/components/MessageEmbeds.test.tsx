import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { parseEmbeds } from "@/lib/api/contracts";
import { MessageEmbeds } from "./MessageEmbeds";

const youtube = { type: "video", url: "https://youtu.be/dQw4w9WgXcQ?t=42", title: "Never Gonna Give You Up", provider: { name: "YouTube", url: "https://www.youtube.com" }, author: { name: "Rick Astley", url: "https://www.youtube.com/@RickAstleyYT" }, color: "#ff0000", thumbnail: { url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg", width: 480, height: 360 }, youtube: { id: "dQw4w9WgXcQ", start: 42, embeddable: true } };
const github = { type: "github", url: "https://github.com/rust-lang/rust", title: "GitHub - rust-lang/rust", description: "Empowering everyone", provider: { name: "GitHub" }, color: "#1e2327", thumbnail: { url: "https://opengraph.githubassets.com/x/rust-lang/rust" } };
const site = { type: "link", url: "https://example.com/a", title: "<script>alert(1)</script>", description: "Plain description" };
const image = { type: "image", url: "https://cdn.example.com/cat.png", image: { url: "https://cdn.example.com/cat.png" } };

describe("parseEmbeds", () => {
  it("keeps valid embeds in order and drops unsafe or malformed ones", () => {
    const parsed = parseEmbeds([
      youtube, github,
      { type: "link", url: "javascript:alert(1)", title: "x" },
      { type: "image", url: "https://x.com/a.svg", image: { url: "data:image/svg+xml,<svg/>" } },
      { type: "iframe", url: "https://x.com", title: "x" },
      { type: "video", url: "https://youtu.be/x", youtube: { id: "../../evil", start: 0, embeddable: true } },
      { type: "link", url: "https://x.com" },
      site,
    ]);
    expect(parsed.map((e) => e.url)).toEqual([youtube.url, github.url]);
    expect(parseEmbeds([site, site, site, site, site, image])).toHaveLength(5);
    expect(parseEmbeds("nope")).toEqual([]);
  });
});

describe("MessageEmbeds", () => {
  it("renders multiple Discord-style cards with escaped remote text", () => {
    render(<MessageEmbeds embeds={parseEmbeds([github, site])} />);
    expect(screen.getByRole("group", { name: "Link previews" }).children).toHaveLength(2);
    expect(screen.getByRole("link", { name: "GitHub - rust-lang/rust" })).toHaveAttribute("href", github.url);
    expect(screen.getByRole("link", { name: "GitHub - rust-lang/rust" })).toHaveAttribute("rel", expect.stringContaining("noopener"));
    expect(screen.getByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
  });

  it("loads the privacy-enhanced YouTube player only after clicking play", () => {
    render(<MessageEmbeds embeds={parseEmbeds([youtube])} />);
    expect(document.querySelector("iframe")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Play Never Gonna Give You Up" }));
    const frame = document.querySelector("iframe")!;
    expect(frame.src).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&start=42");
    expect(frame).toHaveAttribute("allowfullscreen");
    expect(frame.getAttribute("sandbox")).not.toContain("allow-top-navigation");
  });

  it("links out instead of embedding when YouTube disallows embedding", () => {
    render(<MessageEmbeds embeds={parseEmbeds([{ ...youtube, youtube: { ...youtube.youtube, embeddable: false } }])} />);
    expect(screen.queryByRole("button", { name: /Play/ })).toBeNull();
    expect(screen.getByRole("link", { name: /embedding unavailable/ })).toHaveAttribute("href", youtube.url);
  });

  it("shows direct images inline and opens them in the media viewer", () => {
    render(<MessageEmbeds embeds={parseEmbeds([image])} />);
    const button = screen.getByRole("button", { name: "Open image cat.png" });
    expect(button.querySelector("img")).toHaveAttribute("loading", "lazy");
    fireEvent.click(button);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("renders direct video and audio players without autoplay", () => {
    render(<MessageEmbeds embeds={parseEmbeds([
      { type: "video", url: "https://cdn.example.com/clip.mp4", video: { url: "https://cdn.example.com/clip.mp4", content_type: "video/mp4" } },
      { type: "audio", url: "https://cdn.example.com/song.mp3", audio: { url: "https://cdn.example.com/song.mp3", content_type: "audio/mpeg" } },
    ])} />);
    const video = screen.getByLabelText("Video clip.mp4");
    expect(video).toHaveAttribute("controls"); expect(video).not.toHaveAttribute("autoplay");
    expect(screen.getByLabelText("Audio song.mp3")).toHaveAttribute("preload", "none");
  });

  it("offers suppression only when allowed", () => {
    const suppress = vi.fn();
    const { rerender } = render(<MessageEmbeds embeds={parseEmbeds([site])} />);
    expect(screen.queryByRole("button", { name: "Remove all embeds" })).toBeNull();
    rerender(<MessageEmbeds embeds={parseEmbeds([site])} onSuppress={suppress} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove all embeds" }));
    expect(suppress).toHaveBeenCalledOnce();
  });
});
