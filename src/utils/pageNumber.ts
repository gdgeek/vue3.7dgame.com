export function pageNumber(value: unknown, fallback = 1, minimum = 1): number {
  if (typeof value !== "string" && typeof value !== "number") return fallback;
  if (!/^\d+$/.test(String(value))) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= minimum ? parsed : fallback;
}
