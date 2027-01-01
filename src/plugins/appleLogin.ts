import { createApp, defineAsyncComponent, type App } from "vue";
import { getVueAppleLoginConfig } from "@/utils/helper";

const sdkUrl =
  "https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js";

let pendingSdk: Promise<void> | undefined;

function sdkReady() {
  const sdk = (window as Window & { AppleID?: { auth?: { init?: unknown } } })
    .AppleID;
  return typeof sdk?.auth?.init === "function";
}

function loadSdk() {
  if (sdkReady()) return Promise.resolve();
  if (pendingSdk) return pendingSdk;
  pendingSdk = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.async = true;
    script.referrerPolicy = "no-referrer";
    script.src = sdkUrl;
    const settle = (ready: boolean) => {
      window.clearTimeout(timeout);
      script.onload = null;
      script.onerror = null;
      if (ready) {
        resolve();
      } else {
        script.remove();
        reject(new Error("Apple sign-in SDK unavailable"));
      }
    };
    const timeout = window.setTimeout(() => settle(false), 12000);
    script.onerror = () => settle(false);
    script.onload = () => settle(sdkReady());
    try {
      document.head.appendChild(script);
    } catch {
      settle(false);
    }
  }).finally(() => {
    pendingSdk = undefined;
  });
  return pendingSdk;
}

async function loadAppleLogin() {
  const [{ default: plugin }] = await Promise.all([
    import("vue-apple-login"),
    loadSdk(),
  ]);
  // 插件只提供 install，使用独立注册表获取组件，避免覆盖异步入口。
  const registry = createApp({});
  registry.use(plugin, getVueAppleLoginConfig());
  const component = registry.component("vue-apple-login");
  if (!component) throw new Error("Missing Apple sign-in component");
  // vue-apple-login 2.0.1 使用旧钩子清理 document 监听器，Vue 3 使用 beforeUnmount。
  if (
    typeof component === "object" &&
    component.beforeDestroy &&
    !component.beforeUnmount
  ) {
    const { beforeDestroy, ...options } = component;
    return { ...options, beforeUnmount: beforeDestroy };
  }
  return component;
}

/** 只在使用登录组件时加载第三方脚本，网络失败不阻塞本站启动。 */
export function registerAppleLogin(app: App) {
  app.component(
    "VueAppleLogin",
    defineAsyncComponent({ loader: loadAppleLogin, delay: 0 })
  );
}
