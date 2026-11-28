import type { ApiClient } from "@/lib/api/client";
import { record, string, uuid } from "@/lib/api/contracts";
import { ApiError } from "@/lib/api/errors";

export interface MediaContext { type: "channel" | "conversation" | "thread" | "user" | "community"; id: string }
export type MediaPurpose = "message_attachment" | "user_avatar" | "user_banner" | "server_icon" | "server_banner" | "custom_emoji" | "sticker" | "soundboard";
export interface Media { url: string; id: string; filename: string; content_type: string; size_bytes: number; status: "ready" }
export const mediaTypes = ["image/png", "image/jpeg", "image/webp", "image/gif", "video/mp4", "video/webm", "audio/mpeg", "audio/ogg", "audio/wav", "application/pdf", "text/plain"];
export function validateFile(file: File, purpose: MediaPurpose) {
  const maximum = purpose === "custom_emoji" ? 2_000_000 : ["user_avatar", "server_icon"].includes(purpose) ? 10_000_000 : ["user_banner", "server_banner"].includes(purpose) ? 20_000_000 : 25_000_000;
  if (!file.size || file.size > maximum) throw new Error(`Choose a file smaller than ${maximum / 1_000_000} MB.`);
  if (!mediaTypes.includes(file.type) || (purpose !== "message_attachment" && purpose !== "soundboard" && !file.type.startsWith("image/")) || (purpose === "soundboard" && !file.type.startsWith("audio/"))) throw new Error("This file type is unsupported.");
}
export function putFile(url: string, file: File, headers: Record<string, string>, signal: AbortSignal, progress: (percent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => { xhr.abort(); reject(new DOMException("Upload cancelled", "AbortError")); };
    if (signal.aborted) { abort(); return; }
    signal.addEventListener("abort", abort, { once: true });
    const finish = (error?: Error) => { signal.removeEventListener("abort", abort); if (error) reject(error); else resolve(); };
    xhr.open("PUT", url); xhr.withCredentials = false; xhr.timeout = 180_000;
    for (const [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value);
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) progress(Math.round(event.loaded / event.total * 100)); };
    xhr.onload = () => finish(xhr.status >= 200 && xhr.status < 300 ? undefined : new Error("Storage rejected the upload. Please retry."));
    xhr.onerror = () => finish(new Error("Upload failed. Check your connection and retry."));
    xhr.ontimeout = () => finish(new Error("Upload timed out. Please retry."));
    xhr.onabort = () => finish(new DOMException("Upload cancelled", "AbortError"));
    xhr.send(file);
  });
}
export async function uploadMedia(api: ApiClient, file: File, purpose: MediaPurpose, context: MediaContext, signal: AbortSignal, update: (status: "authorizing" | "uploading" | "processing", percent: number) => void): Promise<Media> {
  validateFile(file, purpose); update("authorizing", 0);
  let uploadId: string | undefined;
  try {
    const authorization = record(await api.post("/media/uploads", { purpose, context: { ...context }, filename: file.name, content_type: file.type, size_bytes: file.size }, { signal }));
    uploadId = uuid(authorization.upload_id);
    const url = new URL(string(authorization.upload_url));
    if (url.protocol !== "https:" || !/^[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(url.hostname) || url.username || url.password || authorization.method !== "PUT") throw new ApiError("invalid_response");
    const headers = record(authorization.required_headers);
    if (headers["Content-Type"] !== file.type || Object.keys(headers).some((key) => key !== "Content-Type")) throw new ApiError("invalid_response");
    update("uploading", 0);
    await putFile(url.href, file, { "Content-Type": file.type }, signal, (percent) => update("uploading", percent));
    signal.throwIfAborted(); update("processing", 100);
    const media = record(await api.post(`/media/uploads/${uploadId}/complete`, undefined, { signal }));
    if (media.status !== "ready") throw new Error("Media processing is incomplete. Please retry.");
    return { url: string(media.url), id: uuid(media.id), filename: string(media.filename), content_type: string(media.content_type), size_bytes: typeof media.size_bytes === "number" && Number.isSafeInteger(media.size_bytes) && media.size_bytes > 0 ? media.size_bytes : (() => { throw new ApiError("invalid_response"); })(), status: "ready" };
  } catch (error) {
    if (uploadId) void api.post(`/media/uploads/${uploadId}/abort`).catch(() => {});
    throw error;
  }
}
export async function mediaAccess(api: ApiClient, id: string, signal?: AbortSignal, download = false, thumbnail = false): Promise<string> {
  const response = record(await api.get(`/media/${id}/access`, { signal, query: { download: String(download), thumbnail: String(thumbnail) } }));
  const url = new URL(string(response.url));
  if (url.protocol !== "https:" || !/^[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(url.hostname)) throw new ApiError("invalid_response");
  return url.href;
}
