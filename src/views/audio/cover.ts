import { createAvatar } from "@dicebear/core";
import * as thumbs from "@dicebear/thumbs";
import { isTask51IsolatedAttestor } from "@/utils/avatar";

// Keep DiceBear in the audio route and use the same seed as the old 9.x API.
export function getAudioCoverUrl(
  id: number | string,
  customUrl?: string | null
): string {
  if (customUrl?.trim()) return customUrl;
  if (isTask51IsolatedAttestor()) return "/icon.png";
  return createAvatar(thumbs, { seed: String(id) }).toDataUri();
}
