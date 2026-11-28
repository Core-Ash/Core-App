import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AppDataContext } from "@/app/app-data-context";
import { MessageComposer } from "@/features/community/components/MessageComposer";
import { uploadMedia, type Media } from "./api";
import type { ApiClient } from "@/lib/api/client";
vi.mock("./api", async (original) => ({ ...await original<object>(), uploadMedia: vi.fn() }));
const id = "11111111-1111-4111-8111-111111111111";
const media: Media = { id, url: `https://core.invalid/api/v1/media/${id}/content`, filename: "notes.txt", content_type: "text/plain", size_bytes: 5, status: "ready" };
beforeEach(() => {
  vi.mocked(uploadMedia).mockReset();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:preview") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
});
function setup() {
  const send = vi.fn();
  const api = { delete: vi.fn().mockResolvedValue(undefined) } as unknown as ApiClient;
  render(<AppDataContext.Provider value={{ api, ready: true, configured: true, configurationError: null, clearPrivateData: vi.fn() }}><MessageComposer realtimeConversation={{ type: "channel", id }} channelName="general" onSend={send} /></AppDataContext.Provider>);
  return send;
}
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
