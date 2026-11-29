/* eslint-disable react-refresh/only-export-components -- standalone fixture entry, never hot-reloaded as a module. */
// Standalone visual test fixture for message media; excluded from the application's entry point.
// Query: ?case=single|tall|gallery2|gallery3|gallery4|gallery7|mixed  &open=1 (viewer)  &upload=1 (composer)
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppDataContext } from "@/app/app-data-context";
import { createApiClient } from "@/lib/api/client";
import { ChatMessage } from "@/features/community/components/ChatMessage";
import { MessageComposer } from "@/features/community/components/MessageComposer";
import type { ChatMessageData } from "@/features/community/types";
import type { MessageAttachment } from "@/lib/api/types";
import "@/styles/globals.css";

function picture(width: number, height: number, hue: number, black = false) {
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  const g = canvas.getContext("2d")!;
  if (black) { g.fillStyle = "#000"; g.fillRect(0, 0, width, height); g.fillStyle = `hsl(${hue} 50% 45%)`; g.fillRect(width * 0.1, height * 0.05, width * 0.45, height * 0.25); g.fillRect(width * 0.6, height * 0.4, width * 0.3, height * 0.08); }
  else { const grad = g.createLinearGradient(0, 0, width, height); grad.addColorStop(0, `hsl(${hue} 60% 40%)`); grad.addColorStop(1, `hsl(${hue + 60} 60% 25%)`); g.fillStyle = grad; g.fillRect(0, 0, width, height); }
  g.fillStyle = "#fff"; g.font = `${Math.max(14, width / 18)}px sans-serif`; g.fillText(`${width}×${height}`, 16, Math.max(30, width / 12));
  return canvas.toDataURL("image/png");
}
const image = (n: number, w: number, h: number, black = false): MessageAttachment => ({ id: `0000000${n}-0000-4000-8000-000000000000`, name: `Screenshot 2026-11-28 at 16.4${n}.32 very long filename.png`, content_type: "image/png", size_bytes: 120_000 * n, url: picture(w, h, n * 47, black) });
const doc: MessageAttachment = { id: "00000009-0000-4000-8000-000000000000", name: "quarterly-report-final-v3.pdf", content_type: "application/pdf", size_bytes: 482_133, url: "https://cdn.core.invalid/report.pdf" };
const params = new URLSearchParams(location.search);
const cases: Record<string, MessageAttachment[]> = {
  single: [image(1, 1600, 900)],
  tall: [image(2, 1170, 2532, true)],
  small: [image(3, 120, 80)],
  gallery2: [image(1, 1600, 900), image(2, 800, 1400)],
  gallery3: [image(1, 1600, 900), image(2, 800, 1400), image(3, 1200, 1200)],
  gallery4: [1, 2, 3, 4].map((n) => image(n, 1400, 900)),
  gallery5: [1, 2, 3, 4, 5].map((n) => image(n, 1400, 900)),
  gallery7: [1, 2, 3, 4, 5, 6, 7].map((n) => image(n, 1400, 900)),
  mixed: [image(1, 1600, 900), doc],
};
const author = { id: "a", name: "Ash", initials: "A", tone: "red" } as unknown as ChatMessageData["author"];
const message: ChatMessageData = { id: "m1", author, body: "image", createdAt: "2026-11-28T19:22:00Z", attachments: cases[params.get("case") ?? "single"] ?? cases.single };
const realFetch = globalThis.fetch.bind(globalThis);
// Upload authorization hangs (shows the preparing state) unless ?upload=fail, which returns an invalid response.
globalThis.fetch = (async () => params.get("upload") === "fail" ? Response.json({}) : new Promise<Response>(() => {})) as typeof fetch;
const api = createApiClient({ baseUrl: "https://media.fixture", sessionSignal: () => new AbortController().signal, onUnauthorized: async () => "active" });
function App() {
  return <div style={{ display: "flex", flexDirection: "column", height: "100dvh", background: "var(--background)" }}>
    <div className="message-scroll" style={{ flex: 1, overflowY: "auto", padding: "16px" }}>
      <ol className="message-list">
        <ChatMessage message={{ ...message, id: "m0", body: "text only message above", attachments: [] }} grouped={false} currentUserId="a" />
        <ChatMessage message={message} grouped={false} currentUserId="a" />
      </ol>
    </div>
    <MessageComposer realtimeConversation={{ type: "channel", id: "11111111-1111-4111-8111-111111111111" }} channelName="general" onSend={() => {}} />
  </div>;
}
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={new QueryClient()}><AppDataContext.Provider value={{ api, ready: true, configured: true, configurationError: null, clearPrivateData: () => {} }}><App /></AppDataContext.Provider></QueryClientProvider>);

// Drive states for headless screenshots.
setTimeout(async () => {
  if (params.get("upload")) {
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Choose attachments"]')!;
    const transfer = new DataTransfer();
    for (const [w, h, black] of [[1170, 2532, true], [1600, 900, false]] as const) {
      const blob = await (await realFetch(picture(w, h, 200, black))).blob();
      transfer.items.add(new File([blob], `Snímek obrazovky 2026-11-13 16${w}.png`, { type: "image/png" }));
    }
    transfer.items.add(new File(["x".repeat(100)], "notes.txt", { type: "text/plain" }));
    input.files = transfer.files; input.dispatchEvent(new Event("change", { bubbles: true }));
  }
  // ?paste=composer|page dispatches a real ClipboardEvent shaped like a Snipping Tool screenshot.
  if (params.get("paste")) {
    const transfer = new DataTransfer();
    transfer.items.add(new File([await (await realFetch(picture(1920, 1080, 10))).blob()], "image.png", { type: "image/png" }));
    const target = params.get("paste") === "page" ? document.body : document.querySelector("textarea")!;
    if (target instanceof HTMLTextAreaElement) target.focus();
    for (let n = 0; n < Number(params.get("times") ?? 1); n += 1) {
      const accepted = !target.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
      const pre = document.createElement("pre"); pre.className = "paste-probe"; pre.textContent = `prevented=${accepted}`; document.body.append(pre);
    }
    setTimeout(() => { const pre = document.createElement("pre"); pre.id = "probe"; pre.textContent = `cards=${Array.from(document.querySelectorAll(".upload-card-name")).map((n) => n.textContent).join("|")} focus=${document.activeElement?.tagName} thumb=${Array.from(document.querySelectorAll<HTMLElement>(".upload-card-preview")).map((e) => `${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`).join(",")} docW=${document.documentElement.scrollWidth}/${innerWidth}`; document.body.append(pre); }, 300);
  }
  if (params.get("preview")) setTimeout(() => document.querySelector<HTMLButtonElement>('button[aria-label^="Preview"]')?.click(), 300);
  if (params.get("open")) document.querySelector<HTMLButtonElement>(".media-image-button")?.click();
}, 400);
if (params.get("probe")) setTimeout(() => {
  const out: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) { let rules: CSSRule[] = []; try { rules = Array.from(sheet.cssRules); } catch { /* cross-origin */ }
    const walk = (list: CSSRule[], depth: string) => { for (const r of list) { const t = r.cssText.slice(0, 90); if (/media-|upload-card|composer-shell/.test(t)) out.push(depth + t); if ("cssRules" in r && (r as CSSGroupingRule).cssRules.length) walk(Array.from((r as CSSGroupingRule).cssRules), depth + ((r as CSSRule).cssText.slice(0, 40).replace(/\{[\s\S]*/, "") + " > ")); } };
    walk(rules, ""); }
  const pre = document.createElement("pre"); pre.id = "probe"; pre.textContent = `vw=${innerWidth} doc=${document.documentElement.scrollWidth} sheets=${document.styleSheets.length} rules=${out.length} images=${Array.from(document.querySelectorAll<HTMLImageElement>(".media-gallery img")).map((img) => `${img.complete}:${img.naturalWidth}:${Math.round(img.getBoundingClientRect().top)}`).join(" ")} tiles=${document.querySelectorAll(".media-gallery > *").length}`; document.body.append(pre);
}, 1500);
