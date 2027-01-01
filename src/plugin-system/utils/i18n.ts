/**
 * 从 nameI18n 对象中解析当前语言的名称，回退到 name 字段
 *
 * @param name 默认名称（回退值）
 * @param nameI18n 多语言名称映射，如 { "zh-CN": "实用工具", "en-US": "Tools" }
 * @param lang 当前语言标识，如 "zh-CN"、"en-US"
 * @returns 解析后的名称
 */
export function resolveI18nName(
  name: string,
  nameI18n: Record<string, string> | undefined,
  lang: string
): string {
  if (!nameI18n || typeof nameI18n !== "object") return name;
  const label = (key: string) => {
    const value = nameI18n[key];
    return typeof value === "string" ? value.trim() : "";
  };

  // 精确匹配
  const match = label(lang);
  if (match) return match;

  // 语言前缀匹配（如 "zh" 匹配 "zh-CN"）
  const prefix = lang.split("-")[0];
  for (const key of Object.keys(nameI18n)) {
    if ((key === prefix || key.startsWith(prefix + "-")) && label(key))
      return label(key);
  }

  return name;
}
