<template>
  <div
    class="user-profile"
    ref="profileRef"
    @focusout="handleFocusOut"
    @keydown.esc="dismissMenu"
  >
    <button
      ref="trigger"
      type="button"
      class="profile-trigger"
      :aria-expanded="isMenuOpen"
      :aria-controls="isMenuOpen ? menuId : undefined"
      :aria-label="`${userName} · ${accountType}`"
      @click="toggleMenu"
      @keydown.down.prevent="focusFirstItem"
    >
      <span class="profile-info">
        <span class="profile-name">{{ userName }}</span>
        <span class="account-badge">{{ accountType }}</span>
      </span>
      <span class="user-avatar">
        <ProfileAvatar></ProfileAvatar>
      </span>
    </button>

    <!-- Dropdown Menu -->
    <Transition name="dropdown">
      <div v-if="isMenuOpen" :id="menuId" class="dropdown-menu">
        <router-link
          to="/settings/edit"
          class="dropdown-item"
          @click="closeMenu"
        >
          <font-awesome-icon
            :icon="['fas', 'gear']"
            class="dropdown-icon"
          ></font-awesome-icon>
          <span>{{ t("ui.personalSettings") }}</span>
        </router-link>
        <button
          type="button"
          class="dropdown-item refresh-plugins"
          :disabled="refreshing || plugins.catalogLoading"
          :aria-busy="refreshing || plugins.catalogLoading"
          @click="refreshPlugins"
        >
          <font-awesome-icon
            :icon="['fas', 'arrows-rotate']"
            class="dropdown-icon"
          ></font-awesome-icon>
          <span>{{ t(refreshing ? "tools.catalog" : "tools.refresh") }}</span>
        </button>
        <button
          v-if="webMcpDevEnabled"
          type="button"
          class="dropdown-item"
          @click="openAiConnection"
        >
          <font-awesome-icon
            :icon="['fas', 'robot']"
            class="dropdown-icon"
          ></font-awesome-icon>
          <span>{{ webMcpDevLabel(locale) }}</span>
        </button>
        <div class="dropdown-divider"></div>
        <button
          type="button"
          class="dropdown-item danger"
          @click="handleLogout"
        >
          <font-awesome-icon
            :icon="['fas', 'right-from-bracket']"
            class="dropdown-icon"
          ></font-awesome-icon>
          <span>{{ t("sidebar.logout") }}</span>
        </button>
      </div>
    </Transition>

    <!-- 退出登录确认弹窗 -->
    <ConfirmDialog
      v-model="showLogoutDialog"
      :title="t('ui.logoutConfirmTitle')"
      :message="t('ui.logoutConfirmMessage')"
      :description="t('ui.logoutConfirmDesc')"
      type="warning"
      :confirm-text="t('sidebar.logout')"
      :cancel-text="t('common.cancel')"
      @confirm="confirmLogout"
    ></ConfirmDialog>
    <WebMcpDevDialog
      v-if="showAiConnection"
      v-model="showAiConnection"
    ></WebMcpDevDialog>
  </div>
</template>

<script setup lang="ts">
import {
  ref,
  computed,
  defineAsyncComponent,
  useId,
  watch,
  nextTick,
} from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import ConfirmDialog from "@/components/Dialog/ConfirmDialog.vue";
import { useUserStore } from "@/store";
import { usePluginSystemStore } from "@/store/modules/plugin-system";
import { Message } from "@/components/Dialog";
import ProfileAvatar from "./ProfileAvatar.vue";
import {
  webMcpDevEnabled,
  webMcpDevLabel,
} from "@/services/webmcp/dev-feature";

const { t, locale } = useI18n();
const WebMcpDevDialog = defineAsyncComponent(
  () => import("@/components/WebMcpDevDialog.vue")
);
const showAiConnection = ref(false);
const openAiConnection = () => {
  dismissMenu();
  showAiConnection.value = true;
};

const router = useRouter();
const userStore = useUserStore();
const plugins = usePluginSystemStore();
const refreshing = ref(false);
const profileRef = ref<HTMLElement | null>(null);
const trigger = ref<HTMLButtonElement>();
const menuId = useId();
const isMenuOpen = ref(false);
const showLogoutDialog = ref(false);

// 从用户数据中获取名称
const userName = computed(() => {
  if (userStore.userInfo?.userData?.nickname) {
    return userStore.userInfo.userData.nickname;
  }
  if (userStore.userInfo?.userData?.username) {
    return userStore.userInfo.userData.username;
  }
  return t("ui.user");
});

// 账户类型 - 使用用户最高等级角色显示
const accountType = computed(() => {
  const role = userStore.getRole();

  switch (role) {
    case userStore.RoleEnum.Root:
      return t("ui.accountRoles.root");
    case userStore.RoleEnum.Admin:
      return t("ui.accountRoles.admin");
    case userStore.RoleEnum.Manager:
      return t("ui.accountRoles.manager");
    case userStore.RoleEnum.User:
      return t("ui.accountRoles.user");
    default:
      return t("ui.accountRoles.user");
  }
});

const toggleMenu = () => {
  isMenuOpen.value = !isMenuOpen.value;
};

const closeMenu = () => {
  isMenuOpen.value = false;
};

const focusFirstItem = async () => {
  isMenuOpen.value = true;
  await nextTick();
  profileRef.value?.querySelector<HTMLElement>(".dropdown-item")?.focus();
};

const dismissMenu = () => {
  if (!isMenuOpen.value) return;
  closeMenu();
  trigger.value?.focus({ preventScroll: true });
};

const handleFocusOut = (event: FocusEvent) => {
  if (
    event.relatedTarget instanceof Node &&
    !profileRef.value?.contains(event.relatedTarget)
  ) {
    closeMenu();
  }
};

const refreshPlugins = async () => {
  if (refreshing.value || plugins.catalogLoading) return;
  dismissMenu();
  refreshing.value = true;
  const revision = plugins.catalogRevision;
  try {
    await plugins.refreshRemoteConfig(true);
    if (revision !== plugins.catalogRevision) return;
    if (plugins.incompleteConfig || plugins.accessDegraded)
      Message.warning(t("tools.partialHint"));
    else Message.success(t("tools.refreshed"));
  } catch {
    if (revision === plugins.catalogRevision)
      Message.warning(t("tools.partialHint"));
  } finally {
    refreshing.value = false;
  }
};

const handleLogout = () => {
  dismissMenu();
  showLogoutDialog.value = true;
};

const confirmLogout = async () => {
  showLogoutDialog.value = false;

  router.push("/site/logout");
};

// Close menu when clicking outside
const handleClickOutside = (event: MouseEvent) => {
  if (profileRef.value && !profileRef.value.contains(event.target as Node)) {
    isMenuOpen.value = false;
  }
};

watch(isMenuOpen, (open, _, onCleanup) => {
  if (!open) return;
  document.addEventListener("click", handleClickOutside);
  onCleanup(() => document.removeEventListener("click", handleClickOutside));
});
</script>

<style lang="scss" scoped>
.user-profile {
  position: relative;
}

.profile-trigger {
  display: flex;
  gap: 12px;
  align-items: center;
  padding-left: 16px;
  cursor: pointer;
  background: transparent;
  border: none;
}

.profile-info {
  display: none;
  text-align: right;

  @media (width >= 640px) {
    display: block;
  }
}

.profile-name {
  display: block;
  margin-bottom: 4px;
  font-size: 14px;
  font-weight: 700;
  line-height: 1;
  color: var(--ar-text-primary);
}

.dropdown-menu {
  max-width: calc(100vw - 24px);
  max-height: calc(100dvh - 80px);
  overflow-y: auto;
  overflow-wrap: anywhere;
}

.dropdown-item:focus-visible {
  outline: 2px solid currentcolor;
  outline-offset: -2px;
}

/* Dropdown transition */
.dropdown-enter-active,
.dropdown-leave-active {
  transition: all 0.2s ease;
}

.dropdown-enter-from,
.dropdown-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}

.dropdown-icon {
  width: 14px;
  height: 14px;
  margin-right: 8px;
}

button.dropdown-item {
  width: 100%;
  text-align: left;
  background: none;
  border: 0;
}

@media (width <= 1280px) {
  .profile-trigger {
    gap: 0;
    min-width: 44px;
    min-height: 44px;
    padding-left: 0;
  }

  .profile-info {
    display: none;
  }
}
</style>
