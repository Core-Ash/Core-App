import { useEffect, useId, useRef } from "react";
import { mediaTypes } from "./api";

/** Image formats the message-attachment pipeline accepts. */
export const clipboardImageTypes = mediaTypes.filter((type) => type.startsWith("image/"));
const extensions: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
// Browsers give raw clipboard bitmaps (Snipping Tool, PrtScn, "Copy image") a placeholder name.
const placeholder = /^(image|blob|clipboard|untitled)?(\.[a-z0-9]+)?$/i;

export interface ClipboardImages {
  /** Supported image files, renamed when the clipboard supplied no meaningful name. */
  files: File[];
  /** Image items in formats the attachment pipeline does not accept (e.g. image/bmp). */
  unsupported: number;
  /** True when the payload also carries plain text the user may have meant to paste. */
  hasText: boolean;
  /** True when the image is only a rendering of copied rich text (Word, Excel, etc.). */
  textRendering: boolean;
}

const pad = (value: number) => String(value).padStart(2, "0");

/** `Screenshot_2026-11-29_15-47-23.png` in the user's local time. */
export function screenshotName(type: string, date = new Date(), sequence = 1) {
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
  return `Screenshot_${stamp}${sequence > 1 ? `_${sequence}` : ""}.${extensions[type] ?? "png"}`;
}

/** Extracts pasted image files without reading or re-encoding their bytes. */
export function clipboardImages(data: DataTransfer | null, now = new Date()): ClipboardImages {
  if (!data) return { files: [], unsupported: 0, hasText: false, textRendering: false };
  const fromItems = Array.from(data.items ?? []).filter((item) => item.kind === "file" && item.type.startsWith("image/")).map((item) => item.getAsFile()).filter((file): file is File => file !== null);
  // Some browsers only populate `files`; never read both or the same image is attached twice.
  const images = fromItems.length ? fromItems : Array.from(data.files ?? []).filter((file) => file.type.startsWith("image/"));
  const supported = images.filter((file) => clipboardImageTypes.includes(file.type));
  let sequence = 0;
  const files = supported.map((file) => {
    if (file.name && !placeholder.test(file.name)) return file;
    sequence += 1;
    // A File wrapper references the same underlying Blob; no bytes are copied.
    return new File([file], screenshotName(file.type, now, sequence), { type: file.type, lastModified: file.lastModified || now.getTime() });
  });
  const types = Array.from(data.types ?? []);
  const hasText = data.getData("text/plain").trim().length > 0;
  return { files, unsupported: images.length - supported.length, hasText, textRendering: hasText && types.includes("text/rtf") };
}

const owners: string[] = [];
const editable = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, [contenteditable='true'], [contenteditable='']") !== null);

/**
 * Accepts image pastes made while the conversation (not a field) has focus.
 * Pastes into inputs, textareas, contenteditables or anywhere while a dialog is
 * open are left alone. The composer's own textarea handles pastes into itself,
 * so each paste has exactly one handler. Like file drops, only the most recently
 * mounted enabled composer (e.g. an open thread) owns page-level pastes.
 */
export function usePageImagePaste(enabled: boolean, onPaste: (event: ClipboardEvent) => void) {
  const id = useId();
  const callback = useRef(onPaste);
  useEffect(() => { callback.current = onPaste; });
  useEffect(() => {
    if (!enabled) return;
    owners.push(id);
    const listener = (event: ClipboardEvent) => {
      if (event.defaultPrevented || owners[owners.length - 1] !== id) return;
      if (editable(event.target) || editable(document.activeElement)) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      callback.current(event);
    };
    document.addEventListener("paste", listener);
    return () => { owners.splice(owners.indexOf(id), 1); document.removeEventListener("paste", listener); };
  }, [enabled, id]);
}
