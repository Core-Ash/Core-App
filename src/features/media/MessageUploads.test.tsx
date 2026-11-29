import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AppDataContext } from "@/app/app-data-context";
import { MessageComposer } from "@/features/community/components/MessageComposer";
import { uploadMedia, type Media } from "./api";
import { screenshotName } from "./clipboard";
import type { ComponentProps, ReactNode } from "react";
import type { ApiClient } from "@/lib/api/client";
vi.mock("./api", async (original) => ({ ...await original<object>(), uploadMedia: vi.fn() }));
const id = "11111111-1111-4111-8111-111111111111";
const media: Media = { id, url: `https://core.invalid/api/v1/media/${id}/content`, filename: "notes.txt", content_type: "text/plain", size_bytes: 5, status: "ready" };
beforeEach(() => {
  vi.mocked(uploadMedia).mockReset();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:preview") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
});
function setup(props: Partial<ComponentProps<typeof MessageComposer>> = {}, extra?: ReactNode) {
  const send = vi.fn();
  const api = { delete: vi.fn().mockResolvedValue(undefined) } as unknown as ApiClient;
  render(<AppDataContext.Provider value={{ api, ready: true, configured: true, configurationError: null, clearPrivateData: vi.fn() }}><MessageComposer realtimeConversation={{ type: "channel", id }} channelName="general" onSend={send} {...props} />{extra}</AppDataContext.Provider>);
  return send;
}
/** A clipboardData stand-in shaped like Chromium's for screenshots and copied images. */
function clipboard(files: File[], text = "", extraTypes: string[] = []) {
  return { items: files.map((file) => ({ kind: "file", type: file.type, getAsFile: () => file })), files, types: [...(text ? ["text/plain"] : []), ...extraTypes, ...(files.length ? ["Files"] : [])], getData: (type: string) => type === "text/plain" ? text : "" };
}
const screenshot = () => new File(["png"], "image.png", { type: "image/png" });
const composerInput = () => screen.getByRole("textbox", { name: "Message #general" });
describe("message attachment composition", () => {
  it("previews a pending image in the viewer without uploading it again", async () => {
    vi.mocked(uploadMedia).mockImplementation(() => new Promise(() => {}));
    setup();
    fireEvent.change(screen.getByLabelText("Choose attachments"), { target: { files: [new File(["png"], "shot.png", { type: "image/png" })] } });
    expect(screen.getByText("Preparing upload…")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Preview shot.png" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("shot.png");
    expect(uploadMedia).toHaveBeenCalledTimes(1);
  });
  it("blocks sending until finalization and supports attachment-only messages", async () => {
    let finish!: (media: Media) => void;
    vi.mocked(uploadMedia).mockImplementation((_api, _file, _purpose, _context, _signal, update) => { update("uploading", 50); return new Promise((resolve) => { finish = resolve; }); });
    const send = setup();
    fireEvent.change(screen.getByLabelText("Choose attachments"), { target: { files: [new File(["hello"], "notes.txt", { type: "text/plain" })] } });
    expect(screen.getByRole("progressbar", { name: "Uploading notes.txt" })).toHaveAttribute("value", "50");
    fireEvent.submit(screen.getByRole("form", { name: "Message composer" })); expect(send).not.toHaveBeenCalled();
    finish(media); await screen.findByText("Ready");
    fireEvent.submit(screen.getByRole("form", { name: "Message composer" }));
    await waitFor(() => expect(send).toHaveBeenCalledWith("", [], [expect.objectContaining({ id, name: "notes.txt", url: `/api/v1/media/${id}/access` })]));
    await waitFor(() => expect(screen.queryByText("notes.txt")).not.toBeInTheDocument());
  });
  it("shows failures and retries without losing the selected file", async () => {
    vi.mocked(uploadMedia).mockRejectedValueOnce(new Error("Connection interrupted")).mockResolvedValueOnce(media);
    setup(); fireEvent.change(screen.getByLabelText("Choose attachments"), { target: { files: [new File(["hello"], "notes.txt", { type: "text/plain" })] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Connection interrupted");
    fireEvent.click(screen.getByRole("button", { name: "Retry notes.txt" })); await screen.findByText("Ready"); expect(uploadMedia).toHaveBeenCalledTimes(2);
  });
  it("supports dropping files and cancelling a transfer", async () => {
    vi.mocked(uploadMedia).mockImplementation((_api, _file, _purpose, _context, signal, update) => { update("uploading", 1); return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError")))); });
    setup(); const input = screen.getByLabelText("Choose attachments");
    fireEvent.drop(input.parentElement!, { dataTransfer: { files: [new File(["hello"], "notes.txt", { type: "text/plain" })] } });
    fireEvent.click(await screen.findByRole("button", { name: "Cancel notes.txt" })); await screen.findByText("Upload cancelled");
    fireEvent.click(screen.getByRole("button", { name: "Remove notes.txt" })); expect(screen.queryByText("notes.txt")).not.toBeInTheDocument();
  });
});

describe("clipboard image pasting", () => {
  beforeEach(() => { vi.mocked(uploadMedia).mockImplementation(() => new Promise(() => {})); });
  it("names screenshots from the local time and detected format", () => {
    const at = new Date(2026, 10, 29, 15, 47, 3);
    expect(screenshotName("image/png", at)).toBe("Screenshot_2026-11-29_15-47-03.png");
    expect(screenshotName("image/jpeg", at, 2)).toBe("Screenshot_2026-11-29_15-47-03_2.jpg");
  });
  it("attaches a pasted screenshot through the normal upload queue without sending", () => {
    const send = setup();
    expect(fireEvent.paste(composerInput(), { clipboardData: clipboard([screenshot()]) })).toBe(false);
    expect(uploadMedia).toHaveBeenCalledTimes(1);
    const [, file, purpose] = vi.mocked(uploadMedia).mock.calls[0] ?? [];
    expect(file?.name).toMatch(/^Screenshot_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.png$/);
    expect(purpose).toBe("message_attachment");
    expect(screen.getByText(file?.name ?? "")).toBeInTheDocument();
    expect(screen.getByText("Preparing upload…")).toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
  });
  it("keeps meaningful names and appends repeated and multiple pastes", () => {
    setup();
    const photo = new File(["jpg"], "holiday.jpg", { type: "image/jpeg" });
    fireEvent.paste(composerInput(), { clipboardData: clipboard([photo, new File(["webp"], "image.webp", { type: "image/webp" })]) });
    fireEvent.paste(composerInput(), { clipboardData: clipboard([photo]) });
    expect(uploadMedia).toHaveBeenCalledTimes(3);
    expect(screen.getAllByText("holiday.jpg")).toHaveLength(2);
    expect(screen.getByText(/^Screenshot_.*\.webp$/)).toBeInTheDocument();
  });
  it("leaves text, URL and office-document pastes to the browser", () => {
    setup();
    expect(fireEvent.paste(composerInput(), { clipboardData: clipboard([], "https://example.com") })).toBe(true);
    expect(fireEvent.paste(composerInput(), { clipboardData: clipboard([screenshot()], "A1\tB1", ["text/html", "text/rtf"]) })).toBe(true);
    expect(uploadMedia).not.toHaveBeenCalled();
  });
  it("attaches the image and keeps native text insertion for mixed payloads", () => {
    setup();
    expect(fireEvent.paste(composerInput(), { clipboardData: clipboard([screenshot()], "caption") })).toBe(true);
    expect(uploadMedia).toHaveBeenCalledTimes(1);
  });
  it("accepts a paste while the conversation is focused, exactly once", () => {
    setup();
    fireEvent.paste(document.body, { clipboardData: clipboard([screenshot()]) });
    expect(uploadMedia).toHaveBeenCalledTimes(1);
    expect(composerInput()).toHaveFocus();
    // A paste into the composer itself is not handled again at page level.
    fireEvent.paste(composerInput(), { clipboardData: clipboard([screenshot()]) });
    expect(uploadMedia).toHaveBeenCalledTimes(2);
  });
  it("ignores pastes into other fields and while a dialog is open", () => {
    setup({}, <><input aria-label="Search" /><div role="dialog" aria-label="Settings"><input aria-label="Username" /></div></>);
    expect(fireEvent.paste(screen.getByLabelText("Search"), { clipboardData: clipboard([screenshot()]) })).toBe(true);
    expect(fireEvent.paste(document.body, { clipboardData: clipboard([screenshot()]) })).toBe(true);
    expect(fireEvent.paste(screen.getByLabelText("Username"), { clipboardData: clipboard([screenshot()]) })).toBe(true);
    expect(uploadMedia).not.toHaveBeenCalled();
  });
  it("explains denied permissions and unsupported formats without uploading", () => {
    setup({ canAttachFiles: false });
    expect(fireEvent.paste(composerInput(), { clipboardData: clipboard([screenshot()], "kept text") })).toBe(true);
    expect(screen.getByRole("alert")).toHaveTextContent("You do not have permission to attach files here.");
    fireEvent.paste(document.body, { clipboardData: clipboard([screenshot()]) });
    expect(uploadMedia).not.toHaveBeenCalled();
  });
  it("rejects unsupported image formats and enforces the attachment limit", () => {
    setup();
    fireEvent.paste(composerInput(), { clipboardData: clipboard([new File(["bmp"], "image.bmp", { type: "image/bmp" })]) });
    expect(screen.getByRole("alert")).toHaveTextContent("This image type is unsupported");
    fireEvent.paste(composerInput(), { clipboardData: clipboard(Array.from({ length: 11 }, screenshot)) });
    expect(uploadMedia).toHaveBeenCalledTimes(10);
    expect(screen.getByRole("alert")).toHaveTextContent("up to 10 files");
  });
  it("sends a pasted screenshot with text as one message once ready", async () => {
    vi.mocked(uploadMedia).mockResolvedValue({ ...media, filename: "Screenshot.png", content_type: "image/png" });
    const send = setup();
    fireEvent.change(composerInput(), { target: { value: "Look at this bug" } });
    fireEvent.paste(composerInput(), { clipboardData: clipboard([screenshot()]) });
    await screen.findByText("Ready");
    fireEvent.keyDown(composerInput(), { key: "Enter" });
    await waitFor(() => expect(send).toHaveBeenCalledWith("Look at this bug", [], [expect.objectContaining({ id, content_type: "image/png" })]));
    expect(send).toHaveBeenCalledTimes(1);
  });
});
