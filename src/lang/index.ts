import { logger } from "@/utils/logger";
import type { App } from "vue";
import { createI18n } from "vue-i18n";
import { useAppStoreHook } from "@/store/modules/app";
import { isDshStudio } from "@/utils/dshStudio";
import defaultSettings from "@/settings";
// 本地语言包（模块化结构）
import zhCnLocale from "./zh-CN";

const getInitialLocale = () => {
  if (isDshStudio) return "zh-CN";
  if (typeof window === "undefined") {
    return defaultSettings.language;
  }

  return window.localStorage.getItem("language") || defaultSettings.language;
};

const messages = {
  "zh-CN": {
    ...zhCnLocale,
  },
};

const i18n = createI18n({
  legacy: false,
  locale: getInitialLocale(),
  messages: messages,
  globalInjection: true,
});

// 全局注册 i18n
export function setupI18n(app: App<Element>) {
  app.use(i18n);
}

/**
 * 异步加载语言包
 * @param locale 语言标识
 * @param options.persistPreference 是否保存为用户偏好；应用启动探测时可关闭
 */
export const loadLanguageAsync = async (
  locale: string,
  options: { persistPreference?: boolean } = {}
) => {
  // Simplified Chinese is bundled synchronously. Keep SSO and URL overrides out of storage.
  if (isDshStudio) return;
  const appStore = useAppStoreHook();
  const persistPreference = options.persistPreference !== false;

  const persistResolvedLanguage = (resolvedLocale: string) => {
    if (persistPreference && typeof window !== "undefined") {
      window.localStorage.setItem("language", resolvedLocale);
    }
  };

  // 检查语言是否已经加载（不仅在 availableLocales 中，还要有实际的消息内容）
  const messages = i18n.global.getLocaleMessage(locale);
  const hasMessages = messages && Object.keys(messages).length > 0;

  // Helper function to refresh domain info after language change
  const refreshDomainInfo = async () => {
    const { useDomainStore } = await import("@/store/modules/domain");
    const domainStore = useDomainStore();
    await domainStore.refreshFromAPI();
  };

  if (hasMessages) {
    if (i18n.global.locale.value !== locale) {
      (i18n.global.locale as unknown as { value: string }).value = locale;
      await appStore.changeLanguage(locale);
      // Refresh domain info with new language
      await refreshDomainInfo();
    }
    persistResolvedLanguage(locale);
    return Promise.resolve();
  }

  // 动态加载语言包（使用模块化目录结构，排除已静态导入的 zh-CN）
  const modules = import.meta.glob(["./**/index.ts", "!./zh-CN/index.ts"]);

  // 查找匹配的语言目录
  const targetPath = Object.keys(modules).find((path) => {
    // 路径格式: ./en-US/index.ts -> en-US
    const langDir = path.split("/")[1];
    return langDir?.toLowerCase() === locale.toLowerCase();
  });

  if (targetPath && modules[targetPath]) {
    return (
      modules[targetPath]() as Promise<{ default: Record<string, unknown> }>
    ).then(async (messages) => {
      // 从路径 ./en-US/index.ts 提取 locale 名称 en-US
      const correctLocale = targetPath.split("/")[1] || locale;

      i18n.global.setLocaleMessage(
        correctLocale,
        messages.default as typeof zhCnLocale
      );
      (i18n.global.locale as unknown as { value: string }).value =
        correctLocale;
      await appStore.changeLanguage(correctLocale);
      // Refresh domain info with new language
      await refreshDomainInfo();
      persistResolvedLanguage(correctLocale);
      return Promise.resolve();
    });
  } else {
    // 回退到简体中文
    logger.warn(
      `Language file not found for locale: ${locale}, falling back to zh-CN`
    );
    if (i18n.global.locale.value !== "zh-CN") {
      (i18n.global.locale as unknown as { value: string }).value = "zh-CN";
      await appStore.changeLanguage("zh-CN");
      // Refresh domain info with new language
      await refreshDomainInfo();
    }
    persistResolvedLanguage("zh-CN");
    return Promise.resolve();
  }
};

export default i18n;
