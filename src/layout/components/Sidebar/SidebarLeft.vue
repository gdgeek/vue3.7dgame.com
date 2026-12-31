<template>
  <aside
    ref="sidebar"
    class="ar-sidebar"
    :class="{ collapsed }"
    :inert="mobile && collapsed ? true : undefined"
    @keydown.esc="closeDrawer"
    @keydown.tab="cycleDrawerFocus"
  >
    <div class="sidebar-logo" :title="siteTitle">
      <div class="logo-icon">
        <img alt="" :src="logoIcon" />
      </div>
      <span class="logo-text">{{ siteTitle }}</span>
    </div>

    <nav class="sidebar-nav" :aria-label="siteTitle">
      <el-scrollbar>
        <template v-for="item in navigation" :key="item.id">
          <router-link
            v-if="'to' in item"
            :to="item.to"
            class="sidebar-item"
            active-class="sidebar-item-active"
            v-bind="{ title: item.label, 'aria-label': item.label }"
          >
            <ThemeIcon :name="item.icon" class="sidebar-icon"></ThemeIcon>
            <span class="item-text">{{ item.label }}</span>
          </router-link>
          <div
            v-else
            class="nav-group"
            @keydown.esc="closeSection($event, item.id)"
          >
            <el-popover
              placement="right"
              :width="item.id === 'plugins' ? 220 : 200"
              trigger="hover"
              :persistent="false"
              :disabled="!collapsed || mobile"
              popper-class="sidebar-submenu-popover"
              @show="item.id === 'plugins' && ensurePluginMenuAccess()"
            >
              <template #reference>
                <!-- 弹层只绑定鼠标，保留按钮自身的 aria-controls 与键盘行为。 -->
                <div class="menu-trigger-wrapper">
                  <button
                    :id="sectionId(item.id) + '-trigger'"
                    type="button"
                    class="sidebar-item"
                    :class="{ 'sidebar-item-has-children': !collapsed }"
                    :aria-expanded="!collapsed && menuOpen[item.id]"
                    :aria-controls="sectionId(item.id)"
                    :aria-label="item.label"
                    :title="item.label"
                    @click="toggleSection(item.id)"
                    @keydown.down.prevent="enterSection(item.id)"
                    @keydown.enter.stop
                    @keydown.space.stop
                  >
                    <ThemeIcon
                      :name="item.icon"
                      class="sidebar-icon"
                    ></ThemeIcon>
                    <span class="item-text">{{ item.label }}</span>
                    <ThemeIcon
                      v-if="!collapsed"
                      name="chevron-right"
                      class="menu-arrow"
                      :class="{ 'menu-arrow-open': menuOpen[item.id] }"
                    ></ThemeIcon>
                  </button>
                </div>
              </template>
              <div class="popover-menu">
                <template v-for="group in item.groups" :key="group.id">
                  <div v-if="group.label" class="popover-group-title">
                    {{ group.label }}
                  </div>
                  <router-link
                    v-for="link in group.links"
                    :key="link.id"
                    :to="link.to"
                    class="popover-item"
                    active-class="active"
                    >{{ link.label }}</router-link
                  >
                  <span
                    v-if="group.restricted"
                    class="popover-item restricted-entry"
                    role="note"
                    :title="t('tools.rootOnly')"
                  >
                    <span>{{ group.restricted }}</span>
                    <small>{{ t("sidebar.rootOnly") }}</small>
                  </span>
                </template>
              </div>
            </el-popover>
            <Transition name="submenu-slide">
              <div
                v-show="!collapsed && menuOpen[item.id]"
                :id="sectionId(item.id)"
                class="submenu"
                :inert="collapsed || !menuOpen[item.id] ? true : undefined"
              >
                <template v-for="group in item.groups" :key="group.id">
                  <button
                    v-if="group.label"
                    :id="sectionId(group.id) + '-trigger'"
                    type="button"
                    class="sidebar-subitem sidebar-subitem-group"
                    :aria-controls="sectionId(group.id)"
                    :aria-expanded="!!menuOpen[group.id]"
                    @click="toggleSection(group.id)"
                    @keydown.down.prevent="enterSection(group.id)"
                  >
                    <span class="submenu-dot"></span>
                    <span>{{ group.label }}</span>
                    <ThemeIcon
                      name="chevron-right"
                      class="menu-arrow menu-arrow-sm"
                      :class="{ 'menu-arrow-open': menuOpen[group.id] }"
                    ></ThemeIcon>
                  </button>
                  <Transition name="submenu-slide">
                    <div
                      v-show="!group.label || menuOpen[group.id]"
                      :id="group.label ? sectionId(group.id) : undefined"
                      :inert="
                        group.label && !menuOpen[group.id] ? true : undefined
                      "
                      class="submenu"
                      :class="{ 'submenu-level3': group.label }"
                      @keydown.esc="
                        group.label && closeSection($event, group.id)
                      "
                    >
                      <router-link
                        v-for="link in group.links"
                        :key="link.id"
                        :to="link.to"
                        class="sidebar-subitem content-reveal"
                        :class="{ 'sidebar-subitem-l3': group.label }"
                        active-class="sidebar-subitem-active"
                      >
                        <span
                          class="submenu-dot"
                          :class="{ 'submenu-dot-sm': group.label }"
                        ></span>
                        <span>{{ link.label }}</span>
                      </router-link>
                      <span
                        v-if="group.restricted"
                        class="sidebar-subitem restricted-entry"
                        role="note"
                        :title="t('tools.rootOnly')"
                      >
                        <span class="submenu-dot"></span>
                        <span>{{ group.restricted }}</span>
                        <small>{{ t("sidebar.rootOnly") }}</small>
                      </span>
                    </div>
                  </Transition>
                </template>
              </div>
            </Transition>
          </div>
        </template>
        <div
          v-if="progress"
          class="plugin-progress"
          role="status"
          :title="t('tools.' + progress)"
        >
          <ThemeIcon name="clock"></ThemeIcon>
          <span class="item-text">{{ t("tools." + progress) }}</span>
          <span
            v-if="
              !collapsed && !navigation.some((item) => item.id === 'plugins')
            "
            class="plugin-placeholder workspace-skeleton"
            aria-hidden="true"
          ></span>
        </div>
        <button
          v-else-if="incomplete || recovering"
          type="button"
          class="sidebar-item retry-plugins"
          :title="t('tools.partialHint')"
          :aria-label="t('tools.menuRetry')"
          :disabled="recovering"
          :aria-busy="recovering"
          @click="retryMenu"
        >
          <ThemeIcon name="arrows-rotate" class="sidebar-icon"></ThemeIcon>
          <span class="item-text">{{
            t(recovering ? "tools.catalog" : "tools.menuRetry")
          }}</span>
        </button>
      </el-scrollbar>
    </nav>

    <div class="sidebar-bottom">
      <button
        class="sidebar-item logout-item"
        type="button"
        :title="t('sidebar.logout')"
        :aria-label="t('sidebar.logout')"
        @click="handleLogout"
      >
        <ThemeIcon name="right-from-bracket" class="sidebar-icon"></ThemeIcon>
        <span class="item-text">{{ t("sidebar.logout") }}</span>
      </button>
    </div>

    <!-- 退出登录确认弹窗 -->
    <ConfirmDialog
      v-model="showLogoutDialog"
      :title="t('sidebar.logoutConfirmTitle')"
      :message="t('sidebar.logoutConfirmMessage')"
      :description="t('sidebar.logoutConfirmDesc')"
      type="warning"
      :confirm-text="t('sidebar.logout')"
      :cancel-text="t('common.cancel')"
      @confirm="confirmLogout"
    ></ConfirmDialog>
  </aside>
</template>

<script setup lang="ts">
import ThemeIcon from "@/components/ThemeIcon.vue";
import { ref, computed, nextTick, useId, watch, watchEffect } from "vue";
import { DeviceEnum } from "@/enums/DeviceEnum";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import ConfirmDialog from "@/components/Dialog/ConfirmDialog.vue";
import { useUserStore } from "@/store";
import { useDomainStore } from "@/store/modules/domain";
import { useAbility } from "@casl/vue";
import { AbilityRouter } from "@/utils/ability";
import { usePluginMenu } from "@/plugin-system/views/usePluginMenu";
import { usePluginSystemStore } from "@/store/modules/plugin-system";
import { useAppStoreHook } from "@/store/modules/app";
import { resolveI18nName } from "@/plugin-system/utils/i18n";
import { useSiteTitle } from "@/composables/useSiteTitle";
import {
  PHOTOTYPE_PATH,
  PHOTOTYPE_PLUGIN_ID,
  phototypeLocation,
} from "@/plugin-system/utils/phototype";

const { t } = useI18n();
const appStore = useAppStoreHook();

const props = defineProps({
  collapsed: {
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits<{ toggle: [] }>();
const sidebar = ref<HTMLElement>();
const mobile = computed(() => appStore.device === DeviceEnum.MOBILE);
const sectionPrefix = useId();
const sectionId = (key: string) => sectionPrefix + "-" + key;
const router = useRouter();
const userStore = useUserStore();
const domainStore = useDomainStore();
const subtitleAccess = computed(
  () =>
    domainStore.subtitleEnabled &&
    Boolean(userStore.userInfo?.id) &&
    userStore.isUserPermissionGreater("admin")
);
const siteTitle = useSiteTitle();
const ability = useAbility();
const pluginStore = usePluginSystemStore();

const { ensurePluginMenuAccess, retryMenu, incomplete, recovering, progress } =
  usePluginMenu(pluginStore);

// Auto-expand submenus based on current route
const currentPath = computed(() => router.currentRoute.value.path);
const isPrefabManagerRoute = computed(
  () => currentPath.value === PHOTOTYPE_PATH
);
const prefabAccess = computed(() => {
  if (
    !pluginStore.configuredEnabledPlugins.some(
      (plugin) => plugin.pluginId === PHOTOTYPE_PLUGIN_ID
    )
  )
    return;
  return pluginStore.currentTokenPluginAccessStates[PHOTOTYPE_PLUGIN_ID];
});

const logoIcon = computed(() => domainStore.icon || "/icon.png");
const showLogoutDialog = ref(false);

// Submenu open/close state - auto-expand based on current route
const menuOpen = ref<Record<string, boolean>>({
  resource: currentPath.value.startsWith("/resource"),
  scene: currentPath.value.startsWith("/verse"),
  admin:
    currentPath.value.startsWith("/phototype") || isPrefabManagerRoute.value,
  plugins:
    currentPath.value.startsWith("/plugins") && !isPrefabManagerRoute.value,
});

type MenuLink = {
  id: string;
  to: string | ReturnType<typeof phototypeLocation>;
  label: string;
};
type MenuGroup = {
  id: string;
  label?: string;
  links: MenuLink[];
  restricted?: string;
};
type MenuEntry = {
  id: string;
  label: string;
  icon: InstanceType<typeof ThemeIcon>["$props"]["name"];
} & ({ to: string } | { groups: MenuGroup[] });

// 展开和折叠两种布局共享同一份经过权限与站点开关筛选的导航。
const navigation = computed<MenuEntry[]>(() => {
  const link = (id: string, to: string): MenuLink => ({
    id,
    to,
    label: t("sidebar." + id),
  });
  const resources: MenuLink[] = [];
  if (subtitleAccess.value)
    resources.push(link("subtitle", "/resource/subtitle/index"));
  resources.push(link("model", "/resource/polygen/index"));
  if (domainStore.voxelEnabled)
    resources.push(link("voxel", "/resource/voxel/index"));
  resources.push(
    link("picture", "/resource/picture/index"),
    link("audio", "/resource/audio/index"),
    link("video", "/resource/video/index")
  );

  const scenes = [link("selfCreated", "/verse/index")];
  if (ability.can("root", "all")) scenes.push(link("allScenes", "/verse/all"));
  if (ability.can("open", new AbilityRouter("/verse/organization"))) {
    scenes.push(link("organizationScenes", "/verse/organization"));
  }
  scenes.push(link("systemRecommend", "/verse/public"));

  const items: MenuEntry[] = [
    { id: "home", label: t("sidebar.home"), icon: "home", to: "/home" },
    {
      id: "resource",
      label: t("sidebar.resources"),
      icon: "th-large",
      groups: [{ id: "resources", links: resources }],
    },
    {
      id: "entity",
      label: t("sidebar.entity"),
      icon: "puzzle-piece",
      to: "/meta/list",
    },
    {
      id: "scene",
      label: t("sidebar.scene"),
      icon: "layer-group",
      groups: [{ id: "scenes", links: scenes }],
    },
  ];
  if (ability.can("open", new AbilityRouter("/space"))) {
    items.push({
      id: "space",
      label: t("route.space.title"),
      icon: "map-location-dot",
      to: "/space",
    });
  }
  if (ability.can("open", new AbilityRouter("/manager"))) {
    const admin: MenuGroup = {
      id: "adminLinks",
      links: [],
    };
    if (
      prefabAccess.value === "visible" &&
      ability.can("open", new AbilityRouter("/phototype/list"))
    ) {
      admin.links.push({
        id: PHOTOTYPE_PLUGIN_ID,
        to: phototypeLocation(),
        label: t("sidebar.prefabManagement"),
      });
    } else if (
      prefabAccess.value === "forbidden" &&
      pluginStore.pluginAccessScopes[PHOTOTYPE_PLUGIN_ID] === "root-only" &&
      !ability.can("root", "all")
    ) {
      // Explain the old menu entry to admins without exposing a route.
      admin.restricted = t("sidebar.prefabManagement");
    }
    if (admin.links.length || admin.restricted) {
      items.push({
        id: "admin",
        label: t("sidebar.adminCenter"),
        icon: "sliders",
        groups: [admin],
      });
    }
  }

  const groups: MenuGroup[] = [];
  for (const group of pluginStore.menuGroups) {
    const links = (pluginStore.pluginsByGroup.get(group.id) ?? [])
      .filter((plugin) => plugin.pluginId !== PHOTOTYPE_PLUGIN_ID)
      .map((plugin) => ({
        id: plugin.pluginId,
        to: "/plugins/" + plugin.pluginId,
        label: resolveI18nName(plugin.name, plugin.nameI18n, appStore.language),
      }));
    if (links.length)
      groups.push({
        id: "plugin-group-" + group.id,
        label: resolveI18nName(group.name, group.nameI18n, appStore.language),
        links,
      });
  }
  if (groups.length) {
    items.push({
      id: "plugins",
      label: t("sidebar.tools"),
      icon: "toolbox",
      groups,
    });
  }
  return items;
});

const toggleSection = (
  key: string,
  open = props.collapsed || !menuOpen.value[key]
) => {
  if (key === "plugins" && open) ensurePluginMenuAccess();
  menuOpen.value[key] = open;
  // 收起时保留鼠标悬停菜单，点击、键盘和触屏均可展开原位菜单。
  if (props.collapsed) emit("toggle");
};

const enterSection = async (key: string) => {
  toggleSection(key, true);
  await nextTick();
  document
    .getElementById(sectionId(key))
    ?.querySelector<HTMLElement>(".sidebar-subitem")
    ?.focus();
};

const closeSection = (event: KeyboardEvent, key: string) => {
  if (!menuOpen.value[key] || props.collapsed) return;
  event.stopPropagation();
  menuOpen.value[key] = false;
  document.getElementById(sectionId(key) + "-trigger")?.focus();
};

const closeDrawer = async () => {
  if (!mobile.value || props.collapsed || showLogoutDialog.value) return;
  emit("toggle");
  await nextTick();
  document.getElementById("hamburger-container")?.focus();
};

// 窄屏时侧栏覆盖整个内容区，避免 Tab 移到遮罩后方。
const cycleDrawerFocus = (event: KeyboardEvent) => {
  if (!mobile.value || props.collapsed || !sidebar.value) return;
  const first = sidebar.value.querySelector<HTMLElement>(".sidebar-item");
  const last = sidebar.value.querySelector<HTMLElement>(".logout-item");
  if (event.target !== (event.shiftKey ? first : last)) return;
  event.preventDefault();
  (event.shiftKey ? last : first)?.focus();
};

watch(
  () => props.collapsed,
  (collapsed) => {
    if (mobile.value && !collapsed) {
      sidebar.value?.querySelector<HTMLElement>(".sidebar-item")?.focus();
    }
  },
  { flush: "post" }
);

watch(currentPath, (path) => {
  if (path.startsWith("/resource/")) menuOpen.value.resource = true;
  if (path.startsWith("/verse/")) menuOpen.value.scene = true;
});

watchEffect(() => {
  if (isPrefabManagerRoute.value) {
    menuOpen.value.admin = true;
    return;
  }

  if (!pluginStore.initialized || !currentPath.value.startsWith("/plugins")) {
    return;
  }

  const activePluginId = currentPath.value.split("/plugins/")[1]?.split("?")[0];
  if (!activePluginId) return;

  for (const [groupId, plugins] of pluginStore.pluginsByGroup) {
    if (plugins.some((p) => p.pluginId === activePluginId)) {
      menuOpen.value.plugins = true;
      menuOpen.value[`plugin-group-${groupId}`] = true;
      break;
    }
  }
});

const handleLogout = () => {
  showLogoutDialog.value = true;
};

const confirmLogout = async () => {
  showLogoutDialog.value = false;
  await userStore.logout();
  router.push("/site/logout");
};
</script>

<style lang="scss" scoped>
.ar-sidebar {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  padding: 16px;
  background-color: var(--menu-background);
  border-right: var(--border-width, 1px) solid var(--sidebar-border);
  transition: padding 0.2s ease;

  &.collapsed {
    padding: 16px 8px; // Reduce padding in collapsed mode

    :deep(.el-scrollbar__view) {
      gap: 8px !important;
    }

    .sidebar-logo {
      justify-content: center;
      padding: 0;
      margin-bottom: 16px; // Reduce bottom margin

      .logo-icon {
        width: 32px;
        height: 32px;
      }
    }

    .sidebar-item {
      justify-content: center;
      height: 40px; // Reduce height from 44px to 40px for compact look
      padding: 0;
      margin-bottom: 0; // Ensure no extra margin

      .sidebar-icon {
        margin-right: 0;
      }
    }

    .nav-group {
      gap: 2px; // Tighter gap for groups
    }
  }
}

.sidebar-logo {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 16px;
  margin-bottom: 24px;

  .logo-icon {
    flex-shrink: 0;
    width: 40px;
    height: 40px;
    overflow: hidden;
    border-radius: 12px;
    box-shadow: var(--shadow-sm, 0 1px 2px rgb(0 0 0 / 5%));

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  }

  .logo-text {
    overflow: hidden;
    font-size: 18px;
    font-weight: 700;
    color: var(--ar-text-primary);
    letter-spacing: -0.025em;
    white-space: nowrap;
    opacity: 1;
    transition:
      opacity 0.2s,
      width 0.2s;
  }
}

.sidebar-nav {
  flex: 1;
  overflow: hidden;

  :deep(.el-scrollbar__view) {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
}

.item-text {
  width: auto;
  white-space: nowrap;
  opacity: 1;
  transition:
    opacity 0.2s,
    width 0.2s;
}

.collapsed {
  .logo-text {
    width: 0;
    margin: 0;
    overflow: hidden;
    opacity: 0;
  }

  .item-text {
    width: 0;
    margin: 0;
    overflow: hidden;
    opacity: 0;
  }
}

.nav-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.menu-arrow {
  margin-left: auto;
  font-size: 12px;
  color: var(--ar-text-secondary, #999);
  transition: transform 0.25s ease;

  &.menu-arrow-open {
    transform: rotate(90deg);
  }
}

.sidebar-item-has-children {
  cursor: pointer;
}

.submenu {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-left: 0;
}

// A late organization can make this menu taller than the first response.
@media (prefers-reduced-motion: no-preference) {
  .submenu-slide-enter-active,
  .submenu-slide-leave-active {
    overflow: hidden;
    interpolate-size: allow-keywords;
    transition:
      height var(--content-enter-time) var(--content-enter-ease),
      opacity var(--content-enter-time) ease;
  }

  .submenu-slide-enter-from,
  .submenu-slide-leave-to {
    height: 0;
    opacity: 0;
  }
}

.sidebar-subitem-group {
  display: flex;
  align-items: center;
  cursor: pointer;

  .menu-arrow-sm {
    margin-left: auto;
    font-size: 10px;
  }
}

.submenu-level3 {
  padding-left: 12px;
}

.sidebar-subitem-l3 {
  font-size: 13px;
}

.submenu-dot-sm {
  width: 4px !important;
  height: 4px !important;
}

.popover-group-title {
  padding: 6px 12px 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ar-text-secondary, #999);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.sidebar-bottom {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-top: 16px;
  margin-top: auto;
}

button.sidebar-item,
button.sidebar-subitem {
  width: 100%;
  text-align: left;
  background-color: transparent;
  border: none;
}

.sidebar-item,
.sidebar-subitem,
.popover-item {
  text-decoration: none;
  overflow-wrap: anywhere;

  &:focus-visible {
    outline: 2px solid currentcolor;
    outline-offset: -2px;
  }
}

.plugin-progress {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  min-height: var(--standard-row-height, 36px);
  padding: 6px 10px;
  font-size: 13px;
  color: var(--text-secondary, var(--ar-text-secondary));

  .item-text {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .collapsed & {
    gap: 0;
    justify-content: center;
  }
}

.plugin-placeholder {
  flex-basis: 100%;
  height: 26px;
  background:
    linear-gradient(var(--el-skeleton-color) 0 0) left center / 16px 16px
      no-repeat,
    linear-gradient(var(--el-skeleton-color) 0 0) 26px center / 42% 11px
      no-repeat;
}

.popover-menu {
  max-height: calc(100dvh - 40px);
  overflow-y: auto;
  overscroll-behavior: contain;
}

.restricted-entry {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  align-items: center;
  color: var(--text-secondary, #626262);
  pointer-events: none;

  small {
    flex: none;
    padding: 0 6px;
    margin-left: auto;
    font-size: 11px;
    line-height: 18px;
    white-space: nowrap;
    background: var(--bg-hover, rgb(127 127 127 / 10%));
    border-radius: 6px;
  }
}

.logout-item {
  color: var(--ar-text-danger) !important;

  &:hover {
    background-color: var(--danger-light, rgb(239 68 68 / 10%)) !important;
  }

  .sidebar-icon {
    color: var(--ar-text-danger);
  }
}

.sidebar-item {
  .sidebar-icon {
    width: 24px;
    margin-right: 12px;
    font-size: 20px;
    text-align: center;
  }
}
</style>
