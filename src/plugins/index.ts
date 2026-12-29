import { setupDirective } from "@/directive";
import { setupI18n } from "@/lang";
import { setupRouter } from "@/router";
import { setupStore } from "@/store";
import type { App } from "vue";
import { setupPermission } from "./permission";

export default {
  install(app: App<Element>) {
    // 自定义指令(directive)
    setupDirective(app);
    // 状态管理(store)
    setupStore(app);
    // 国际化
    setupI18n(app);
    // 安装 Router 即开始首次导航，先准备状态和路由守卫。
    setupPermission();
    setupRouter(app);
  },
};
