import { useEffect, useId, useRef, useState } from "react";

// When several composers are mounted (channel + thread panel), only the most
// recently mounted enabled one owns window-level file drops.
const owners: string[] = [];
const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");

/** Shows a window-wide drop overlay only while files (not text or elements) are dragged. */
export function useFileDropZone(enabled: boolean, onFiles: (files: File[]) => void) {
  const id = useId();
  const [active, setActive] = useState(false);
  const callback = useRef(onFiles);
  useEffect(() => { callback.current = onFiles; });
  useEffect(() => {
    if (!enabled) return;
    owners.push(id);
    const mine = () => owners[owners.length - 1] === id;
    let depth = 0;
    const enter = (event: DragEvent) => { if (!mine() || !hasFiles(event)) return; depth += 1; setActive(true); };
    const leave = (event: DragEvent) => { if (!mine() || !hasFiles(event)) return; depth = Math.max(0, depth - 1); if (!depth) setActive(false); };
    const over = (event: DragEvent) => { if (mine() && hasFiles(event)) { event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = "copy"; } };
    const drop = (event: DragEvent) => {
      if (!mine() || !hasFiles(event)) return;
      depth = 0; setActive(false);
      // The composer's own drop handler already accepted files dropped onto it.
      if (event.defaultPrevented) return;
      event.preventDefault();
      callback.current(Array.from(event.dataTransfer?.files ?? []));
    };
    const reset = () => { depth = 0; setActive(false); };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    window.addEventListener("dragend", reset);
    return () => {
      owners.splice(owners.indexOf(id), 1);
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
      window.removeEventListener("dragend", reset);
      setActive(false);
    };
  }, [enabled, id]);
  return active;
}
