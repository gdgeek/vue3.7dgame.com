// 仅允许 HTTP(S) 地址，拒绝将凭据嵌入 URL。调用方按用途进一步限制来源和路径。
export function parseHttpUrl(value: string, base: string): URL | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value, base);
    if (
      (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password
    ) {
      return url;
    }
  } catch {
    return null;
  }
  return null;
}
