import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { putFile, uploadMedia, validateFile } from "./api";
import type { ApiClient } from "@/lib/api/client";
const id = "11111111-1111-4111-8111-111111111111";
class UploadRequest {
  static latest: UploadRequest;
  upload: { onprogress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
  withCredentials = true; timeout = 0; status = 200;
  headers: Record<string, string> = {};
  onload?: () => void; onerror?: () => void; ontimeout?: () => void; onabort?: () => void;
  open = vi.fn(); send = vi.fn();
  constructor() { UploadRequest.latest = this; }
  setRequestHeader(key: string, value: string) { this.headers[key] = value; }
  abort() { this.onabort?.(); }
}
beforeEach(() => vi.stubGlobal("XMLHttpRequest", UploadRequest));
afterEach(() => vi.unstubAllGlobals());
describe("media upload security and transport", () => {
  it("preserves the existing 25MB limit and rejects active content and invalid purposes", () => {
    expect(() => validateFile(new File(["<svg/>"], "test.svg", { type: "image/svg+xml" }), "message_attachment")).toThrow();
    expect(() => validateFile(new File(["x"], "sound.mp3", { type: "audio/mpeg" }), "user_avatar")).toThrow();
    expect(() => validateFile(new File(["x"], "image.png", { type: "image/png" }), "soundboard")).toThrow();
    const large = new File(["x"], "test.txt", { type: "text/plain" }); Object.defineProperty(large, "size", { value: 25_000_001 });
    expect(() => validateFile(large, "message_attachment")).toThrow("25 MB");
  });
  it("uses real upload progress without credentials", async () => {
    const progress = vi.fn(); const file = new File(["hello"], "test.txt", { type: "text/plain" });
    const pending = putFile("https://storage.invalid/file", file, { "Content-Type": file.type }, new AbortController().signal, progress);
    const xhr = UploadRequest.latest;
    expect(xhr.withCredentials).toBe(false); expect(xhr.headers).toEqual({ "Content-Type": "text/plain" });
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 2, total: 5 }); expect(progress).toHaveBeenCalledWith(40);
    xhr.onload?.(); await pending; expect(xhr.send).toHaveBeenCalledWith(file);
  });
  it("aborts an in-progress upload", async () => {
    const controller = new AbortController();
    const pending = putFile("https://storage.invalid/file", new File(["x"], "x"), {}, controller.signal, vi.fn());
    controller.abort(); await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
  it("reports storage failures", async () => {
    const pending = putFile("https://storage.invalid/file", new File(["x"], "x"), {}, new AbortController().signal, vi.fn());
    UploadRequest.latest.status = 403; UploadRequest.latest.onload?.(); await expect(pending).rejects.toThrow("Storage rejected");
  });
  it("requires backend finalization before returning ready media", async () => {
    const post = vi.fn().mockResolvedValueOnce({ upload_id: id, media_id: id, method: "PUT", upload_url: "https://00000000000000000000000000000000.r2.cloudflarestorage.com/core-media/staging", required_headers: { "Content-Type": "text/plain" } }).mockResolvedValueOnce({ id, status: "ready", filename: "test.txt", content_type: "text/plain", size_bytes: 5, url: `https://core.invalid/api/v1/media/${id}/content` });
    const update = vi.fn(); const pending = uploadMedia({ post } as unknown as ApiClient, new File(["hello"], "test.txt", { type: "text/plain" }), "message_attachment", { type: "channel", id }, new AbortController().signal, update);
    await vi.waitFor(() => expect(UploadRequest.latest.send).toHaveBeenCalled());
    expect(post).toHaveBeenCalledTimes(1); UploadRequest.latest.onload?.();
    await expect(pending).resolves.toMatchObject({ id, status: "ready" });
    expect(post).toHaveBeenLastCalledWith(`/media/uploads/${id}/complete`, undefined, expect.anything());
    expect(update).toHaveBeenCalledWith("processing", 100);
  });
  it("rejects unapproved storage origins and aborts the authorization", async () => {
    const post = vi.fn().mockResolvedValue({ upload_id: id, method: "PUT", upload_url: "https://attacker.invalid/collect", required_headers: { "Content-Type": "text/plain" } });
    await expect(uploadMedia({ post } as unknown as ApiClient, new File(["x"], "test.txt", { type: "text/plain" }), "message_attachment", { type: "channel", id }, new AbortController().signal, vi.fn())).rejects.toThrow();
    expect(post).toHaveBeenLastCalledWith(`/media/uploads/${id}/abort`);
  });
});
