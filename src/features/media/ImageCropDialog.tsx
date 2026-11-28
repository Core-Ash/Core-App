import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ModalContent } from "@/components/ui/modal-content";
import { Button } from "@/components/ui/button";
export function ImageCropDialog({ file, aspect, onCancel, onConfirm }: { file: File; aspect: number; onCancel: () => void; onConfirm: (file: File) => void }) {
  const image = useRef<HTMLImageElement>(null);
  const [position, setPosition] = useState(50);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { const url = URL.createObjectURL(file); if (image.current) image.current.src = url; return () => URL.revokeObjectURL(url); }, [file]);
  async function crop() {
    setWorking(true); setError("");
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      try {
        const width = Math.min(bitmap.width, bitmap.height * aspect); const height = width / aspect;
        const x = (bitmap.width - width) * position / 100; const y = (bitmap.height - height) * position / 100;
        const canvas = document.createElement("canvas"); const scale = Math.min(1, 2048 / Math.max(width, height));
        canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
        const context = canvas.getContext("2d"); if (!context) throw new Error();
        context.drawImage(bitmap, x, y, width, height, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error()), "image/webp", 0.95));
        onConfirm(new File([blob], file.name.replace(/\.[^.]*$/, "") + ".webp", { type: "image/webp" }));
      } finally { bitmap.close(); }
    } catch { setError("This image could not be cropped. Choose another image."); } finally { setWorking(false); }
  }
  return <Dialog.Root open onOpenChange={(open) => { if (!open && !working) onCancel(); }}><Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-50 bg-black/80" /><ModalContent aria-describedby={undefined} className="max-w-xl"><Dialog.Title className="text-lg font-semibold">Position your image</Dialog.Title><div className="overflow-hidden rounded-lg bg-background" style={{ aspectRatio: aspect }}><img ref={image} alt="Crop preview" className="size-full object-cover" style={{ objectPosition: `${position}% ${position}%` }} /></div><label className="block py-3 text-sm">Position<input className="block w-full accent-primary" type="range" min={0} max={100} value={position} onChange={(event) => setPosition(Number(event.target.value))} disabled={working} /></label>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onCancel} disabled={working}>Cancel</Button><Button onClick={() => void crop()} disabled={working}>{working ? "Preparing…" : "Upload crop"}</Button></div></ModalContent></Dialog.Portal></Dialog.Root>;
}
