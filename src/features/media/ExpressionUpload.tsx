import { useMediaUpload } from "./use-media-upload";
import { UploadQueue } from "./UploadQueue";
import type { MediaPurpose } from "./api";
export function ExpressionUpload({ communityId, purpose, onReady }: { communityId: string; purpose: MediaPurpose; onReady: (id: string, url: string) => void }) {
  const upload = useMediaUpload({ type: "community", id: communityId }, purpose);
  const item = upload.items[0];
  return <div className="space-y-2"><label className="block text-xs font-medium">Upload {purpose === "soundboard" ? "audio" : "image"}<input className="block max-w-full py-2" type="file" accept={purpose === "soundboard" ? "audio/mpeg,audio/ogg,audio/wav" : "image/png,image/jpeg,image/webp,image/gif"} disabled={Boolean(item)} onChange={(event) => { upload.add(Array.from(event.target.files ?? [])); event.target.value = ""; }} /></label><UploadQueue items={upload.items} remove={upload.remove} retry={upload.retry} cancel={upload.cancel} />{item?.media && <button type="button" className="text-xs text-primary" onClick={() => onReady(item.media!.id, item.media!.url)}>Use uploaded {purpose === "soundboard" ? "audio" : "image"}</button>}</div>;
}
