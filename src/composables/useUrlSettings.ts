/**
 * URL 参数持久化 composable
 * 将 lang 和 theme 同步到 URL query 参数，刷新不丢失
 *
 * URL 参数优先级高于 localStorage，适用于分享链接场景
 * 示例: ?lang=en-US&theme=cyber-dark
 *
 * URL 参数和用户已保存的选择优先于域名提供的默认值。
 */
import { watch, type WatchStopHandle } from "vue";
import { useAppStoreHook } from "@/store/modules/app";
import { loadLanguageAsync } from "@/lang";
import { useTheme } from "@/composables/useTheme";
import { getTheme } from "@/styles/themes";
import { isDshStudio } from "@/utils/dshStudio";
import { LanguageEnum } from "@/enums/LanguageEnum";

const URL_PARAM_LANG = "lang";
const URL_PARAM_THEME = "theme";
const SUPPORTED_LANGUAGES = new Set<string>([
  LanguageEnum.ZH_CN,
  LanguageEnum.EN,
  LanguageEnum.JA,
  LanguageEnum.TH,
  LanguageEnum.ZH_TW,
]);

// 在模块加载时立即捕获原始 URL 参数（Vue Router redirect 之前）
const initialParams = new URLSearchParams(window.location.search);
const savedLang = initialParams.get(URL_PARAM_LANG);
const savedTheme = initialParams.get(URL_PARAM_THEME);
let stopUrlWatcher: WatchStopHandle | undefined;
let removeRouterGuard: (() => void) | void;

/**
 * 更新 URL query 参数（不刷新页面）
 */
function setUrlParams(updates: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(updates)) {
    // 无变化时避免 URLSearchParams 重新编码其他参数（如 %20 转为 +）。
    if (url.searchParams.get(key) === value) continue;
    if (value) {
      url.searchParams.set(key, value);
    } else {
      url.searchParams.delete(key);
    }
  }
  if (url.href !== window.location.href) {
    window.history.replaceState(window.history.state, "", url.href);
  }
}

/**
 * 初始化：从捕获的 URL 参数应用设置
 * 应在 app mount 之前调用
 *
 * 注意：此时 domain info 可能尚未加载，所以先应用并保存 URL 参数，
 * 让后续加载的域名默认值不会覆盖用户明确传入的选择。
 */
export async function initUrlSettings(): Promise<void> {
  const { setTheme, initTheme } = useTheme();

  if (isDshStudio) {
    initTheme();
    return;
  }

  // 应用 URL 中的语言（如果有效）
  if (savedLang && SUPPORTED_LANGUAGES.has(savedLang)) {
    await loadLanguageAsync(savedLang);
  }

  // setTheme 会同步应用有效主题；没有覆盖值时初始化已保存的主题或默认值。
  if (savedTheme && getTheme(savedTheme)) {
    setTheme(savedTheme);
  } else {
    initTheme();
  }
}

/**
 * 启动 watcher，设置变更时自动同步到 URL
 */
export function watchUrlSettings(): void {
  const appStore = useAppStoreHook();
  const { currentThemeName } = useTheme();

  stopUrlWatcher?.();
  const sync = () => syncToUrl(appStore, currentThemeName.value);
  sync();
  stopUrlWatcher = watch([() => appStore.language, currentThemeName], sync);
}

/**
 * 同步当前设置到 URL
 */
function syncToUrl(
  appStore: ReturnType<typeof useAppStoreHook>,
  theme: string
) {
  setUrlParams({
    [URL_PARAM_LANG]: isDshStudio ? null : appStore.language,
    [URL_PARAM_THEME]: isDshStudio ? null : theme,
  });
}

/**
 * 安装路由守卫，确保路由切换后 URL 参数不丢失
 */
export function installRouterGuard(router: {
  afterEach: (guard: () => void) => (() => void) | void;
}): void {
  const appStore = useAppStoreHook();
  const { currentThemeName } = useTheme();

  removeRouterGuard?.();
  removeRouterGuard = router.afterEach(() => {
    syncToUrl(appStore, currentThemeName.value);
  });
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    stopUrlWatcher?.();
    removeRouterGuard?.();
  });
}
