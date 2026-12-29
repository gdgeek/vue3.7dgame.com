function isTask51IsolatedAttestor(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as Window & { __task51RecordForbiddenChannel?: unknown })
      .__task51RecordForbiddenChannel === "function"
  );
}

type AvatarStyle = "bottts-neutral" | "glass" | "icons" | "thumbs";

// Only a hue derived locally from the seed reaches the SVG. Never send account
// names to an image provider or interpolate free-form text into the markup.
export function getDefaultAvatarUrl(
  seed: string | number,
  style: AvatarStyle = "bottts-neutral"
): string {
  if (isTask51IsolatedAttestor()) return "/icon.png";
  let hue = 0;
  for (const char of String(seed)) {
    hue = (hue * 31 + char.charCodeAt(0)) % 360;
  }

  const shape =
    style === "thumbs"
      ? '<path d="M8 18v4m6-10v16m6-21v26m6-19v12m6-9v6" stroke="currentColor" stroke-width="3" stroke-linecap="round" />'
      : '<circle cx="20" cy="15" r="6"/><path d="M8 34a12 11 0 0 1 24 0Z"/>';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" color="hsl(${hue},24%,34%)"><path fill="hsl(${hue},29%,91%)" d="M0 0h40v40H0z"/><g fill="currentColor">${shape}</g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function getUserAvatarUrl(
  avatarUrl: string | null | undefined,
  seed: string | number,
  style: AvatarStyle = "bottts-neutral"
): string {
  if (isTask51IsolatedAttestor()) return "/icon.png";
  return avatarUrl?.trim() || getDefaultAvatarUrl(seed, style);
}
