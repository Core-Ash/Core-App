import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppDataContext } from "@/app/app-data-context";
import type { ApiClient } from "@/lib/api/client";
import * as Dialog from "@radix-ui/react-dialog";
import { AssetUpload } from "./AssetUpload";
import { uploadMedia, type Media } from "./api";

vi.mock("./api", async (original) => ({ ...await original<object>(), uploadMedia: vi.fn() }));
const id = "11111111-1111-4111-8111-111111111111";
const user = "22222222-2222-4222-8222-222222222222";
let output = "";
const media: Media = { id, url: `https://cdn.core.invalid/managed/${id}/original`, filename: "me.webp", content_type: "image/webp", size_bytes: 10, status: "ready" };

beforeEach(() => {
  vi.mocked(uploadMedia).mockReset();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:preview") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  Object.defineProperty(globalThis, "createImageBitmap", { configurable: true, value: vi.fn(async () => ({ width: 1000, height: 500, close: vi.fn() })) });
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: () => ({ drawImage: vi.fn(), imageSmoothingQuality: "low" }) });
  Object.defineProperty(HTMLCanvasElement.prototype, "toBlob", { configurable: true, value: function (this: HTMLCanvasElement, done: (blob: Blob) => void) { output = `${this.width}x${this.height}`; done(new Blob(["webp"], { type: "image/webp" })); } });
});

function setup(patch = vi.fn().mockResolvedValue({ media_id: id, url: media.url }), currentUrl: string | null = "https://cdn.core.invalid/old.webp") {
  const api = { patch, delete: vi.fn().mockResolvedValue(undefined) } as unknown as ApiClient;
  render(<QueryClientProvider client={new QueryClient()}><AppDataContext.Provider value={{ api, ready: true, configured: true, configurationError: null, clearPrivateData: vi.fn() }}>
    <AssetUpload context={{ type: "user", id: user }} purpose="user_avatar" label="Avatar" currentUrl={currentUrl} fallback="A" changeLabel="Change Avatar" removeLabel="Remove Avatar" />
  </AppDataContext.Provider></QueryClientProvider>);
  return api;
}
function choose(file = new File(["png"], "me.png", { type: "image/png" })) {
  fireEvent.change(screen.getByLabelText("Change Avatar: Avatar", { selector: "input" }), { target: { files: [file] } });
}
function loadCropImage() {
  const image = screen.getByRole("dialog").querySelector("img")!;
  // Regression: the portaled crop image must receive the selected file's URL.
  expect(image).toHaveAttribute("src", "blob:preview");
  Object.defineProperty(image, "naturalWidth", { value: 1000 }); Object.defineProperty(image, "naturalHeight", { value: 500 });
  fireEvent.load(image);
}

describe("AssetUpload", () => {
  it("rejects unsupported files before cropping", () => {
    setup(); choose(new File(["x"], "doc.pdf", { type: "application/pdf" }));
    expect(screen.getByRole("alert")).toHaveTextContent("unsupported");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("rejects oversized avatars", () => {
    setup(); const file = new File(["x"], "big.png", { type: "image/png" }); Object.defineProperty(file, "size", { value: 11_000_000 });
    choose(file);
    expect(screen.getByRole("alert")).toHaveTextContent("smaller than 10 MB");
  });
  it("cancelling the crop leaves the current avatar untouched", () => {
    const api = setup(); choose();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(uploadMedia).not.toHaveBeenCalled(); expect(api.patch).not.toHaveBeenCalled();
  });
  it("crops to a square, uploads through media, then attaches through the asset endpoint", async () => {
    vi.mocked(uploadMedia).mockResolvedValue(media);
    const api = setup(); choose(); loadCropImage();
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(`/media/assets/${user}`, { purpose: "user_avatar", media_id: id }));
    const uploaded = vi.mocked(uploadMedia).mock.calls[0]![1];
    expect(uploaded.type).toBe("image/webp");
    expect(output).toBe("500x500");
    expect(vi.mocked(uploadMedia).mock.calls[0]!.slice(2, 4)).toEqual(["user_avatar", { type: "user", id: user }]);
  });
  it("keeps the previous image and discards the new media when attaching fails", async () => {
    vi.mocked(uploadMedia).mockResolvedValue(media);
    const api = setup(vi.fn().mockRejectedValue(new Error("You do not have permission.")));
    choose(); loadCropImage();
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("previous image was kept");
    expect(api.delete).toHaveBeenCalledWith(`/media/${id}`);
    // The crop dialog stays open with the selection so the user can retry.
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Change Avatar: Avatar" }).querySelector("img")).toHaveAttribute("src", "https://cdn.core.invalid/old.webp");
  });
  it("removes the avatar and shows the default fallback", async () => {
    const api = setup(vi.fn().mockResolvedValue({ media_id: null, url: null }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Avatar" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(`/media/assets/${user}`, { purpose: "user_avatar", media_id: null }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Change Avatar: Avatar" })).toHaveTextContent("A"));
  });
  it("opens above a parent settings dialog and Escape closes only the crop dialog", async () => {
    const api = { patch: vi.fn(), delete: vi.fn() } as unknown as ApiClient;
    const closeSettings = vi.fn();
    render(<QueryClientProvider client={new QueryClient()}><AppDataContext.Provider value={{ api, ready: true, configured: true, configurationError: null, clearPrivateData: vi.fn() }}>
      <Dialog.Root open onOpenChange={closeSettings}><Dialog.Portal><Dialog.Overlay className="settings-modal-backdrop" /><Dialog.Content className="settings-modal-dialog" aria-describedby={undefined}>
        <Dialog.Title>User Settings</Dialog.Title>
        <AssetUpload context={{ type: "user", id: user }} purpose="user_avatar" label="Avatar" currentUrl={null} fallback="A" changeLabel="Change Avatar" />
      </Dialog.Content></Dialog.Portal></Dialog.Root>
    </AppDataContext.Provider></QueryClientProvider>);
    choose();
    const dialogs = screen.getAllByRole("dialog");
    expect(dialogs).toHaveLength(2);
    const [settings, crop] = dialogs as [HTMLElement, HTMLElement];
    // Both are portaled to <body>; the crop dialog comes later in DOM order on the same modal layer.
    expect(settings.compareDocumentPosition(crop) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector(".dialog-overlay")).not.toBeNull();
    expect(crop).toHaveTextContent("Edit Image");
    await waitFor(() => expect(crop.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
    expect(closeSettings).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toHaveTextContent("User Settings");
  });
});
