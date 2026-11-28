import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAppData } from "@/app/app-data-context";
import { useMediaUpload } from "./use-media-upload";
import { UploadQueue } from "./UploadQueue";
import type { MediaContext, MediaPurpose } from "./api";
import { Button } from "@/components/ui/button";
import { ImageCropDialog } from "./ImageCropDialog";
import { validateFile } from "./api";
export function AssetUpload({ context, purpose, label, onUploaded }: { context: MediaContext; purpose: MediaPurpose; label: string; onUploaded?: (id: string, url: string) => void }) {
  const { api } = useAppData(); const queries = useQueryClient();
  const upload = useMediaUpload(context, purpose);
  const [error, setError] = useState(""); const [saving, setSaving] = useState(false);
  const [crop, setCrop] = useState<File | null>(null);
  const item = upload.items[0];
  function select(file?: File) {
    if (!file || saving || item) return;
    try { validateFile(file, purpose); setError(""); setCrop(file); } catch (failure) { setError(failure instanceof Error ? failure.message : "Unsupported image."); }
  }
  async function save(id: string | null) {
    setError(""); setSaving(true);
    try {
      const result = await api.patch<{ url: string | null }>(`/media/assets/${context.id}`, { purpose, media_id: id });
      if (id) onUploaded?.(id, result.url ?? "");
      upload.clear(); await queries.invalidateQueries();
    } catch { setError("Could not update this image. Please retry."); } finally { setSaving(false); }
  }
  return <div className="space-y-2 rounded-lg border border-border p-3" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); select(e.dataTransfer.files[0]); }}>
    <label className="block text-sm font-medium">{label}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={saving || upload.items.length > 0} className="mt-2 block max-w-full text-xs" onChange={(e) => { select(e.target.files?.[0]); e.target.value = ""; }} /></label>
    <UploadQueue items={upload.items} remove={upload.remove} retry={upload.retry} cancel={upload.cancel} />
    <div className="flex gap-2"><Button size="sm" disabled={!item?.media || saving} onClick={() => void save(item!.media!.id)}>Confirm {label.toLowerCase()}</Button><Button variant="ghost" size="sm" disabled={saving} onClick={() => void save(null)}>Restore default</Button></div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {crop && <ImageCropDialog file={crop} aspect={purpose.endsWith("banner") ? 3 : 1} onCancel={() => setCrop(null)} onConfirm={(file) => { setCrop(null); upload.add([file]); }} />}
  </div>;
}
