import { createAvatar, type Style } from "@dicebear/core";
import * as thumbs from "@dicebear/thumbs";
import { isTask51IsolatedAttestor } from "@/utils/avatar";

type CoverItem = {
  id?: number | string;
  image?: { url?: string | null } | null;
};

// Keep the pose independent of DiceBear's random draws for colors and features.
function headTransform(seed: string) {
  let hash = 0x811c9dc5;
  for (const char of seed) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  }
  const degrees = 4 + ((hash >>> 0) % 7);
  const tilt = hash & 1 ? degrees : -degrees;
  // In the 100 × 100 viewBox the antenna starts at y=5. Leave 2 units above it.
  const offsetY = ((hash >>> 8) % 10) - 3;
  return `translate(0 ${offsetY}) rotate(${tilt} 50 60)`;
}

// Leave the upper-right corner free for the library's type badge.
const themes = {
  entity: {
    background: ["eae6ff", "e1edff", "f2e8ff"],
    colors: ["7264dd", "596bd5", "9061d1", "537edc", "6153c7"],
    decorate: (body: string, pose: string) => `
      <path d="M17 20q0 7 7 7-7 0-7 7 0-7-7-7 7 0 7-7ZM87 30q0 5 5 5-5 0-5 5 0-5-5-5 5 0 5-5Z" fill="#fff"/>
      <g transform="${pose}">
        <path d="M50 30V16" stroke="#494080" stroke-width="3.5"/>
        <path d="M50 5l8 4.5v9L50 23l-8-4.5v-9Z" fill="#6552c2"/>
        <path d="M42 9.5 50 5l8 4.5-8 4.5Z" fill="#a99bff"/>
        <path d="M42 9.5 50 14v9l-8-4.5Z" fill="#8977ec"/>
        <g transform="translate(6 19) scale(.88)">${body}</g>
      </g>`,
  },
  audio: {
    background: ["ffeddb", "ffe4e6", "fff1ca"],
    colors: ["ec714b", "df5472", "ea8040", "dc6060", "de5390"],
    decorate: (body: string, pose: string) => `
      <g transform="${pose}">
        <path d="M11 60V49a39 39 0 0 1 78 0v11" stroke="#51354f" stroke-width="5"/>
        <g transform="translate(10 10) scale(.8)">${body}</g>
        <g fill="#51354f">
          <rect x="4" y="47" width="14" height="27" rx="7"/>
          <rect x="82" y="47" width="14" height="27" rx="7"/>
        </g>
        <path d="M15 52v17m70-17v17" stroke="#ffc259" stroke-width="5" stroke-linecap="round"/>
      </g>
      <path d="M13 21V9l6 2" stroke="#db6471" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"/>
      <ellipse cx="10" cy="21" rx="4.3" ry="3.4" fill="#db6471"/>`,
  },
  scene: {
    background: ["d6f1ff", "d1f4f1", "daefff"],
    colors: ["178c89", "2989a8", "33996e", "1985a0", "298699"],
    decorate: (body: string, pose: string) => `
      <circle cx="20" cy="21" r="10" fill="#ffbf4e"/>
      <path d="M72 30a5 5 0 1 1 0-10 7 7 0 0 1 13.6 1A4.5 4.5 0 1 1 87 30Z" fill="#fff"/>
      <path d="M0 53Q17 51 49 77Q77 45 100 47V100H0Z" fill="#99d8b6"/>
      <g transform="${pose} translate(13 18) scale(.74)">${body}</g>
      <path d="M0 74Q32 76 66 100H0Z" fill="#70c49b"/>
      <path d="M100 77Q64 77 31 100H100Z" fill="#4fb18d"/>`,
  },
};
export type CoverKind = keyof typeof themes;

function renderCover(seed: string, kind: CoverKind) {
  const theme = themes[kind];
  const pose = headTransform(seed);
  const style: Style<thumbs.Options> = {
    ...thumbs,
    create(props) {
      const avatar = thumbs.create(props);
      return { ...avatar, body: theme.decorate(avatar.body, pose) };
    },
  };
  return createAvatar(style, {
    seed,
    backgroundColor: theme.background,
    shapeColor: theme.colors,
    // The outer group moves the whole head. Keep the extra facial tilt subtle.
    shapeRotation: [0],
    shapeOffsetX: [0],
    shapeOffsetY: [0],
    faceRotation: [-7, 7],
    faceOffsetX: [-10, 10],
    faceOffsetY: [-9, 9],
  }).toDataUri();
}

// Share generated SVGs across views without retaining records or uploaded URLs.
const defaults = new Map<string, string>();
const maxDefaults = 96; // Four pages of 24 cards.

export function getItemCoverUrl(
  item: CoverItem | null | undefined,
  kind: CoverKind
): string {
  const customUrl = item?.image?.url;
  if (customUrl?.trim()) return customUrl;
  if (item?.id == null) return "";
  if (isTask51IsolatedAttestor()) return "/icon.png";

  const seed = String(item.id);
  const key = `${kind}:${seed}`;
  const cached = defaults.get(key);
  if (cached) return cached;
  const url = renderCover(seed, kind);
  if (defaults.size >= maxDefaults)
    defaults.delete(defaults.keys().next().value!);
  defaults.set(key, url);
  return url;
}
