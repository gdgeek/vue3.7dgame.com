import { startupBudget } from "./build/vite-plugin-startup-budget";
import { appReleasePlugin } from "./build/vite-plugin-app-release";
import { homePreload } from "./build/vite-plugin-home-preload";
import vue from "@vitejs/plugin-vue";
import vueJsx from "@vitejs/plugin-vue-jsx";
import { UserConfig, ConfigEnv, loadEnv, defineConfig } from "vite";

import AutoImport from "unplugin-auto-import/vite";
import Components from "unplugin-vue-components/vite";
import { ElementPlusResolver } from "unplugin-vue-components/resolvers";
import Icons from "unplugin-icons/vite";
import IconsResolver from "unplugin-icons/resolver";

import { createSvgIconsPlugin } from "vite-plugin-svg-icons";
import mockDevServerPlugin from "vite-plugin-mock-dev-server";
import { visualizer } from "rollup-plugin-visualizer";
import viteCompression from "vite-plugin-compression";

import UnoCSS from "unocss/vite";
import { existsSync } from "node:fs";
import { resolve } from "path";
import { normalizeDevProxyTarget } from "./build/dev-proxy-target";
import { domainManifestJson } from "./build/vite-plugin-domain-manifest";
import { pluginEnvJson } from "./build/vite-plugin-env-json";
import { unityRuntimeStatic } from "./build/vite-plugin-unity-runtime";
import { webMcpGuides } from "./build/vite-plugin-webmcp-guides";
import {
  name,
  version,
  engines,
  dependencies,
  devDependencies,
} from "./package.json";

// https://devtools-next.vuejs.org/
import VueDevTools from "vite-plugin-vue-devtools";

/** 平台的名称、版本、运行所需的`node`版本、依赖、构建时间的类型提示 */
const __APP_INFO__ = {
  pkg: { name, version, engines, dependencies, devDependencies },
  buildTimestamp: Date.now(),
};

// 生成北京时间版本号，格式：2026.03.25-0200
function buildVersion(): string {
  const now = new Date();
  const beijing = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const y = beijing.getUTCFullYear();
  const M = String(beijing.getUTCMonth() + 1).padStart(2, "0");
  const d = String(beijing.getUTCDate()).padStart(2, "0");
  const h = String(beijing.getUTCHours()).padStart(2, "0");
  const m = String(beijing.getUTCMinutes()).padStart(2, "0");
  return `${y}.${M}.${d}-${h}${m}`;
}

const pathSrc = resolve(__dirname, "src");
//  https://cn.vitejs.dev/config
export default defineConfig(({ mode }: ConfigEnv): UserConfig => {
  const env = loadEnv(mode, process.cwd());
  const studioOrigin = env.VITE_APP_STUDIO_ORIGIN;
  const studioAvailable =
    Boolean(studioOrigin) ||
    existsSync(resolve(__dirname, "public/studio/index.html"));
  const configApiProxyTarget = normalizeDevProxyTarget(
    env.VITE_APP_CONFIG_API_URL || "http://localhost:8088"
  );
  const wechatAuthProxyTarget = normalizeDevProxyTarget(
    env.VITE_APP_WECHAT_AUTH_PROXY_TARGET || "https://auth.bujiaban.com"
  );
  const configApiProxyKeepsPrefix =
    /^https?:\/\/d\.dev\.xrugc\.com(?:\/|$)/.test(configApiProxyTarget);

  return {
    resolve: {
      alias: {
        "@": pathSrc,
      },
    },
    css: {
      // CSS 预处理器
      preprocessorOptions: {
        // 定义全局 SCSS 变量
        scss: {
          api: "modern-compiler",
          javascriptEnabled: true,
          additionalData: `
            @use "@/styles/variables.scss" as *;
          `,
        },
      },
    },
    server: {
      // 允许IP访问
      host: "0.0.0.0",
      // 应用端口 (默认:3000)
      port: Number(process.env.VITE_APP_PORT || env.VITE_APP_PORT || 3000),
      // 运行是否自动打开浏览器
      open: false,
      strictPort: true,
      proxy: {
        ...(studioOrigin
          ? {
              "^/studio(?:/|$)": {
                target: normalizeDevProxyTarget(studioOrigin),
              },
            }
          : {}),
        ...(env.VITE_APP_API_URL
          ? {
              /** 代理前缀为 /dev-api 的请求  */
              [env.VITE_APP_API_URL]: {
                changeOrigin: true,
                // 接口地址
                target: env.VITE_APP_API_URL,
                rewrite: (path) =>
                  path.replace(new RegExp("^" + env.VITE_APP_API_URL), ""),
              },
            }
          : {}),
        // Local browser pairing POSTs must preserve the page's Origin.
        ...(env.VITE_APP_API_URL === "http://localhost:8081"
          ? {
              "/api/v1/wechat/mini/": {
                target: env.VITE_APP_API_URL,
                changeOrigin: false,
                rewrite: (path: string) => path.slice("/api".length),
              },
            }
          : {}),
        "/api-config": {
          changeOrigin: true,
          target: configApiProxyTarget,
          rewrite: (path) =>
            configApiProxyKeepsPrefix
              ? path
              : path.replace(/^\/api-config/, ""),
        },
        "/wechat-auth": {
          changeOrigin: true,
          target: wechatAuthProxyTarget,
          rewrite: (path) => path.replace(/^\/wechat-auth/, ""),
        },
        ...(env.VITE_APP_REMOTE_ORIGIN
          ? Object.fromEntries(
              ["/api", "/api-auth", "/api-config"].map((prefix) => [
                prefix,
                {
                  target: normalizeDevProxyTarget(env.VITE_APP_REMOTE_ORIGIN),
                  changeOrigin: true,
                  // Preserve the deployed frontend's API prefixes and TLS verification.
                },
              ])
            )
          : {}),
      },
    },
    plugins: [
      appReleasePlugin(__APP_INFO__.buildTimestamp),
      startupBudget(),
      homePreload(),
      vue(),
      // jsx、tsx语法支持
      vueJsx(),
      // MOCK 服务
      env.VITE_MOCK_DEV_SERVER === "true" ? mockDevServerPlugin() : null,
      UnoCSS({
        hmrTopLevelAwait: false,
      }),
      // 自动导入参考： https://github.com/sxzz/element-plus-best-practices/blob/main/vite.config.ts
      AutoImport({
        // 自动导入 Vue 相关函数，如：ref, reactive, toRef 等
        imports: ["vue", "@vueuse/core", "pinia", "vue-router", "vue-i18n"],
        resolvers: [
          // 自动导入 Element Plus 相关函数，如：ElMessage, ElMessageBox... (带样式)
          ElementPlusResolver({ importStyle: false }),
          // 自动导入图标组件
          IconsResolver({}),
        ],
        eslintrc: {
          // 是否自动生成 eslint 规则，建议生成之后设置 false
          enabled: false,
          // 指定自动导入函数 eslint 规则的文件
          filepath: "./.eslintrc-auto-import.json",
          globalsPropValue: true,
        },
        // 是否在 vue 模板中自动导入
        vueTemplate: true,
        // 指定自动导入函数TS类型声明文件路径 (false:关闭自动生成)
        dts: false,
        // dts: "src/typings/auto-imports.d.ts",
      }),
      Components({
        resolvers: [
          // main.ts 统一引入 Element Plus 样式，组件按路由加载，避免每个页面重复下载 CSS。
          ElementPlusResolver({ importStyle: false }),
          // 自动注册图标组件
          IconsResolver({
            // element-plus图标库，其他图标库 https://icon-sets.iconify.design/
            enabledCollections: ["ep"],
          }),
        ],
        // Keep legacy global names stable. The navbar imports its own
        // Breadcrumb explicitly, as must callers of the person avatar.
        globs: [
          "src/**/components/**/*.vue",
          "!src/components/MrPP/Person/Id2Image.vue",
          "!src/layout/components/NavBar/components/Breadcrumb.vue",
        ],
        // 指定自动导入组件TS类型声明文件路径 (false:关闭自动生成)
        dts: false,
        // dts: "src/typings/components.d.ts",
      }),
      Icons({
        compiler: "vue3",
        // Icon collections are pinned by pnpm-lock.yaml.
        autoInstall: false,
      }),
      createSvgIconsPlugin({
        // 指定需要缓存的图标文件夹
        iconDirs: [resolve(pathSrc, "assets/icons")],
        // 指定symbolId格式
        symbolId: "icon-[dir]-[name]",
      }),
      VueDevTools({
        openInEditorHost: `http://localhost:${env.VITE_APP_PORT}`,
      }),
      process.env.ANALYZE === "true" &&
        visualizer({
          open: false,
          gzipSize: true,
          brotliSize: true,
          filename: "stats.html",
        }),
      viteCompression({
        verbose: true,
        disable: false,
        threshold: 10240, // 10kb
        algorithm: "gzip",
        ext: ".gz",
      }),
      domainManifestJson(),
      pluginEnvJson(),
      webMcpGuides(),
      unityRuntimeStatic(),
    ],
    // 预加载项目必需的组件
    optimizeDeps: {
      // Fengari reads this Node environment setting even in browser workers.
      esbuildOptions: { define: { "process.env.FENGARICONF": "undefined" } },
      include: [
        "fengari",
        "vue",
        "vue-router",
        "pinia",
        "axios",
        "@vueuse/core",
        "path-to-regexp",
        "vue-i18n",
        "path-browserify",
        "@fortawesome/fontawesome-svg-core",
      ],
    },
    // 生产环境移除 console 和 debugger
    esbuild: {
      drop: mode === "production" ? ["console", "debugger"] : [],
    },
    // 构建配置
    build: {
      chunkSizeWarningLimit: 750,
      minify: "esbuild",
      commonjsOptions: {
        include: [/node_modules/],
        transformMixedEsModules: true,
      },
      rollupOptions: {
        input:
          env.VITE_WEBXR_PREVIEW === "true" || mode === "development"
            ? ["index.html", "webxr.html"]
            : "index.html",
        output: {
          // 手动分割第三方库到独立 chunk
          manualChunks: {
            // Vue 核心
            "vue-core": ["vue", "vue-router", "pinia", "vue-i18n"],
            // 解码器仅随 3D 功能加载。录入页、弹窗等由 Rollup 按实际依赖拆分。
            three: ["three"],
            // FontAwesome 图标
            fontawesome: [
              "@fortawesome/fontawesome-svg-core",
              "@fortawesome/free-solid-svg-icons",
              "@fortawesome/vue-fontawesome",
            ],
          },
          // 用于从入口点创建的块的打包输出格式[name]表示文件名,[hash]表示该文件内容hash值
          entryFileNames: "js/[name].[hash].js",
          // 用于命名代码拆分时创建的共享块的输出命名
          chunkFileNames: "js/[name].[hash].js",
          // 用于输出静态资源的命名，[ext]表示文件扩展名
          assetFileNames: (assetInfo: { name?: string }) => {
            const name = assetInfo.name ?? "unknown";
            const info = name.split(".");
            let extType = info[info.length - 1];
            if (/\.(mp4|webm|ogg|mp3|wav|flac|aac)(\?.*)?$/i.test(name)) {
              extType = "media";
            } else if (/\.(png|jpe?g|gif|svg)(\?.*)?$/.test(name)) {
              extType = "img";
            } else if (/\.(woff2?|eot|ttf|otf)(\?.*)?$/i.test(name)) {
              extType = "fonts";
            }
            return `${extType}/[name].[hash].[ext]`;
          },
        },
      },
    },
    define: {
      "import.meta.env.VITE_WEBXR_OFFLINE_ZH": JSON.stringify(
        env.VITE_WEBXR_OFFLINE_ZH === "true" ? "true" : "false"
      ),
      "import.meta.env.VITE_APP_STUDIO_AVAILABLE": JSON.stringify(
        String(studioAvailable)
      ),
      __APP_INFO__: JSON.stringify(__APP_INFO__),
      __APP_VERSION__: JSON.stringify(buildVersion()),
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false,
    },
  };
});
