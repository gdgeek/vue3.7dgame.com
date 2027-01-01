<template>
  <nav class="breadcrumb-nav">
    <template
      v-for="(item, index) in breadcrumbItems"
      :key="`${item.label}-${index}`"
    >
      <EditorModeTag
        v-if="item.kind === 'mode'"
        :label="item.label"
        :mode="item.mode || 'script'"
        :dirty="showUnsavedDot"
      ></EditorModeTag>
      <component
        v-else
        :is="item.clickable ? 'button' : 'span'"
        :type="item.clickable ? 'button' : undefined"
        :aria-current="item.isCurrent ? 'page' : undefined"
        :title="item.label"
        class="crumb-link"
        :class="{
          'is-clickable': item.clickable,
          'is-current': item.isCurrent,
          'is-primary': item.isPrimary,
          'is-static': !item.clickable,
        }"
        @click="handleNavigate(item)"
      >
        <span class="crumb-label">
          <SceneTitle
            v-if="
              item.isPrimary &&
              (route.path === '/verse/scene' || route.path === '/verse/script')
            "
            :name="item.label"
          ></SceneTitle>
          <template v-else>{{ item.label }}</template>
        </span>
        <span
          v-if="item.isCurrent && showUnsavedDot"
          class="crumb-unsaved-dot crumb-unsaved-dot--current"
        ></span>
        <span
          v-if="item.isPrimary && !item.isCurrent && showUnsavedDot"
          class="crumb-unsaved-dot crumb-unsaved-dot--compact"
        ></span>
      </component>
      <span
        v-if="
          index < breadcrumbItems.length - 1 &&
          breadcrumbItems[index + 1]?.kind !== 'mode'
        "
        class="crumb-separator"
        aria-hidden="true"
      >
        /
      </span>
    </template>
  </nav>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { RouteLocationRaw } from "vue-router";
import { useI18n } from "vue-i18n";
import { useEditorVersionToolbar } from "@/composables/useEditorVersionToolbar";
import { translateRouteTitle } from "@/utils/i18n";
import { usePluginSystemStore } from "@/store/modules/plugin-system";
import { PHOTOTYPE_PATH } from "@/plugin-system/utils/phototype";
import { resolveI18nName } from "@/plugin-system/utils/i18n";
import EditorModeTag from "@/components/EditorModeTag.vue";
import SceneTitle from "@/components/SceneTitle.vue";

const route = useRoute();
const router = useRouter();
const { t, locale } = useI18n();
const plugins = usePluginSystemStore();
const { editorVersionToolbarState } = useEditorVersionToolbar();

const showUnsavedDot = computed(
  () =>
    editorVersionToolbarState.active &&
    (editorVersionToolbarState.getUnsavedChanges?.() ??
      editorVersionToolbarState.status === "dirty")
);

const getQueryString = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  if (typeof value === "number") return String(value);
  return "";
};

const decodeRouteText = (value: string): string => {
  let decoded = value;
  for (let i = 0; i < 2; i += 1) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      break;
    }
  }
  return decoded;
};

const extractNameFromTitle = (title: string): string => {
  const normalized = decodeRouteText(title).trim();
  if (!normalized) return "";
  const match = normalized.match(/【([^】]+)】/);
  if (match?.[1]) return match[1].trim();
  return normalized;
};

const resolveEditorName = (): string => {
  const queryTitle = getQueryString(route.query.title);
  if (queryTitle) return extractNameFromTitle(queryTitle);
  const metaTitle =
    typeof route.meta.title === "string" ? route.meta.title : "";
  if (metaTitle) {
    const translatedTitle = String(translateRouteTitle(metaTitle));
    const normalizedTitle =
      translatedTitle && translatedTitle !== metaTitle
        ? translatedTitle
        : metaTitle;
    return extractNameFromTitle(normalizedTitle);
  }
  return "";
};

interface BreadcrumbSegment {
  label: string;
  to?: RouteLocationRaw;
  clickable: boolean;
  isCurrent: boolean;
  isPrimary: boolean;
  kind: "crumb" | "mode";
  mode?: "script" | "scene" | "entity";
}

const HOME_PATH: RouteLocationRaw = { path: "/home/index" };
const ENTITY_LIST_PATH: RouteLocationRaw = { path: "/meta/list" };
const SCENE_LIST_PATH: RouteLocationRaw = { path: "/verse/index" };

const resolveMapSegments = (
  path: string
): Array<{ key: string; to?: RouteLocationRaw; clickable?: boolean }> => {
  const breadcrumbMap: Record<
    string,
    Array<{ key: string; to?: RouteLocationRaw; clickable?: boolean }>
  > = {
    "/home": [{ key: "breadcrumb.workspace" }],
    "/home/index": [{ key: "breadcrumb.workspace" }],
    "/resource": [
      { key: "breadcrumb.workspace", to: HOME_PATH, clickable: true },
      { key: "sidebar.resources" },
    ],
    "/resource/subtitle/index": [
      { key: "breadcrumb.workspace", to: HOME_PATH, clickable: true },
      { key: "sidebar.resources" },
      { key: "sidebar.subtitle" },
    ],
    "/resource/polygen/index": [
      { key: "breadcrumb.workspace", to: HOME_PATH, clickable: true },
      { key: "sidebar.resources" },
      { key: "sidebar.model" },
    ],
    "/resource/voxel/index": [
      { key: "breadcrumb.workspace", to: HOME_PATH, clickable: true },
      { key: "sidebar.resources" },
      { key: "sidebar.voxel" },
    ],
    "/resource/voxel/view": [
      { key: "breadcrumb.workspace", to: HOME_PATH, clickable: true },
      { key: "sidebar.resources" },
      {
        key: "sidebar.voxel",
        to: { path: "/resource/voxel/index" },
        clickable: true,
      },
      { key: "route.resourceManagement.voxelManagement.voxelProcessing" },
    ],
    "/resource/picture/index": [
      { key: "breadcrumb.workspace", to: HOME_PATH, clickable: true },
      { key: "sidebar.resources" },
      { key: "sidebar.picture" },
    ],
    "/resource/audio/index": [
      { key: "breadcrumb.workspace", to: HOME_PATH, clickable: true },
      { key: "sidebar.resources" },
      { key: "sidebar.audio" },
    ],
    "/resource/video/index": [
      { key: "breadcrumb.workspace", to: HOME_PATH, clickable: true },
      { key: "sidebar.resources" },
      { key: "sidebar.video" },
    ],
    "/meta/list": [
      { key: "breadcrumb.workspace", to: HOME_PATH, clickable: true },
      { key: "sidebar.entity" },
    ],
    "/meta/phototype/index": [
      { key: "breadcrumb.workspace", to: HOME_PATH, clickable: true },
      { key: "sidebar.entity" },
    ],
    "/verse": [
      { key: "breadcrumb.workspace", to: HOME_PATH, clickable: true },
      { key: "sidebar.scene" },
    ],
    "/verse/index": [
      { key: "breadcrumb.workspace", to: HOME_PATH, clickable: true },
      { key: "sidebar.scene" },
      { key: "sidebar.selfCreated" },
    ],
    "/verse/public": [
      { key: "breadcrumb.workspace", to: HOME_PATH, clickable: true },
      { key: "sidebar.scene" },
      { key: "sidebar.systemRecommend" },
    ],
    "/verse/all": [
      { key: "breadcrumb.workspace", to: HOME_PATH, clickable: true },
      { key: "sidebar.scene" },
      { key: "sidebar.allScenes" },
    ],
    "/verse/organization": [
      { key: "breadcrumb.workspace", to: HOME_PATH, clickable: true },
      { key: "sidebar.scene" },
      { key: "sidebar.organizationScenes" },
    ],
    "/space": [
      { key: "breadcrumb.workspace", to: HOME_PATH, clickable: true },
      { key: "route.space.title" },
    ],
    "/help": [{ key: "breadcrumb.support" }],
    "/help/index": [
      { key: "breadcrumb.support" },
      { key: "breadcrumb.helpCenter" },
    ],
    "/help/videos": [
      { key: "breadcrumb.support" },
      { key: "breadcrumb.helpCenter" },
      { key: "breadcrumb.videoTutorial" },
    ],
    "/settings": [{ key: "breadcrumb.settings" }],
    "/settings/edit": [
      { key: "breadcrumb.settings" },
      { key: "breadcrumb.profile" },
    ],
    "/settings/email": [
      { key: "breadcrumb.settings" },
      { key: "homepage.edit.emailVerification" },
    ],
    "/settings/account": [
      { key: "breadcrumb.settings" },
      { key: "breadcrumb.accountSecurity" },
    ],
  };

  if (breadcrumbMap[path]) {
    return breadcrumbMap[path];
  }

  const prefixKey = Object.keys(breadcrumbMap)
    .sort((a, b) => b.length - a.length)
    .find((key) => path.startsWith(`${key}/`) || path.startsWith(`${key}?`));
  if (prefixKey) {
    return breadcrumbMap[prefixKey];
  }

  return [{ key: "breadcrumb.workspace" }];
};

const breadcrumbItems = computed<BreadcrumbSegment[]>(() => {
  const path = route.path;

  const workspace = String(t("breadcrumb.workspace"));
  const entity = String(t("sidebar.entity"));
  const scene = String(t("sidebar.scene"));
  const editorName = resolveEditorName();

  const buildSegments = (
    segments: Array<{
      label: string;
      to?: RouteLocationRaw;
      clickable?: boolean;
      primary?: boolean;
      kind?: "crumb" | "mode";
      mode?: "script" | "scene" | "entity";
    }>
  ): BreadcrumbSegment[] => {
    const lastIndex = segments.length - 1;
    const hasExplicitPrimary = segments.some((segment) => segment.primary);
    return segments.map((segment, index) => {
      const isCurrent = index === lastIndex;
      const canClick =
        !isCurrent && Boolean(segment.clickable) && Boolean(segment.to);
      return {
        label: segment.label,
        to: segment.to,
        clickable: canClick,
        isCurrent,
        isPrimary:
          Boolean(segment.primary) || (!hasExplicitPrimary && isCurrent),
        kind: segment.kind || "crumb",
        mode: segment.mode,
      };
    });
  };

  // Keep existing bookmarks usable without advertising a second user menu.
  if (path === "/manager/user") {
    return buildSegments([
      { label: workspace, to: HOME_PATH, clickable: true },
      { label: String(t("sidebar.userManagement")) },
    ]);
  }
  if (path === PHOTOTYPE_PATH) {
    return buildSegments([
      { label: workspace, to: HOME_PATH, clickable: true },
      { label: String(t("sidebar.adminCenter")) },
      { label: String(t("sidebar.prefabManagement")) },
    ]);
  }
  if (path === "/plugins" || path.startsWith("/plugins/")) {
    const plugin = plugins.enabledPlugins.find(
      ({ pluginId }) => pluginId === route.params?.pluginId
    );
    return buildSegments([
      { label: workspace, to: HOME_PATH, clickable: true },
      { label: String(t("sidebar.tools")) },
      ...(plugin
        ? [
            {
              label: resolveI18nName(
                plugin.name,
                plugin.nameI18n,
                locale.value
              ),
            },
          ]
        : []),
    ]);
  }

  if (path === "/meta/scene") {
    const name = editorName || String(t("route.meta.sceneEditor"));
    return buildSegments([
      { label: workspace, to: HOME_PATH, clickable: true },
      { label: entity, to: ENTITY_LIST_PATH, clickable: true },
      { label: name, primary: true },
    ]);
  }

  if (path === "/meta/script") {
    const name = editorName || String(t("route.meta.sceneEditor"));
    return buildSegments([
      { label: workspace, to: HOME_PATH, clickable: true },
      { label: entity, to: ENTITY_LIST_PATH, clickable: true },
      {
        label: name,
        primary: true,
        to: { path: "/meta/scene", query: route.query },
        clickable: true,
      },
      {
        label: String(t("route.meta.scriptEditor")),
        kind: "mode",
        mode: "script",
      },
    ]);
  }

  if (path === "/verse/scene") {
    const name = editorName || String(t("route.project.sceneEditor"));
    const organization = route.query.scope === "organization";
    return buildSegments([
      { label: workspace, to: HOME_PATH, clickable: true },
      {
        label: organization ? String(t("sidebar.organizationScenes")) : scene,
        to: organization ? { path: "/verse/organization" } : SCENE_LIST_PATH,
        clickable: true,
      },
      { label: name, primary: true },
    ]);
  }

  if (path === "/verse/script") {
    const name = editorName || String(t("route.project.sceneEditor"));
    return buildSegments([
      { label: workspace, to: HOME_PATH, clickable: true },
      { label: scene, to: SCENE_LIST_PATH, clickable: true },
      {
        label: name,
        primary: true,
        to: { path: "/verse/scene", query: route.query },
        clickable: true,
      },
      {
        label: String(t("route.project.scriptEditor")),
        kind: "mode",
        mode: "script",
      },
    ]);
  }

  const segments = resolveMapSegments(path);
  return buildSegments(
    segments.map((segment) => ({
      label: String(t(segment.key)),
      to: segment.to,
      clickable: segment.clickable,
    }))
  );
});

const handleNavigate = (item: BreadcrumbSegment) => {
  if (!item.clickable || !item.to) return;
  router.push(item.to);
};
</script>

<style lang="scss" scoped>
.breadcrumb-nav {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: nowrap;
  gap: 6px;
  align-items: center;
  min-width: 0;
  overflow: hidden;
}

.crumb-link {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  padding: 0;
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 20px;
  color: var(--ar-text-muted) !important;
  text-transform: none;
  letter-spacing: 0;
  background: transparent;
  border: none;
  transition:
    color 0.2s ease,
    opacity 0.2s ease;

  &.is-primary {
    flex: 1 1 auto;
    min-width: 0;
    max-width: min(34vw, 520px);
  }

  &.is-clickable {
    color: #409eff !important;
    cursor: pointer;

    &:hover {
      color: #1d4ed8 !important;
      text-decoration: none;
    }
  }

  &.is-static,
  &.is-current {
    color: var(--ar-text-muted) !important;
    cursor: default;
  }
}

.crumb-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.crumb-unsaved-dot {
  flex-shrink: 0;
  width: 7px;
  height: 7px;
  margin-left: 6px;
  background: #f59a23;
  border-radius: 50%;
}

.crumb-unsaved-dot--compact {
  display: none;
}

.crumb-separator {
  flex-shrink: 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--ar-text-muted);
}

@container app-navbar (width <= 1120px) {
  .breadcrumb-nav {
    gap: 8px;
  }

  .crumb-link:not(.is-primary),
  .crumb-separator {
    display: none;
  }

  .crumb-link.is-primary {
    max-width: 100%;
  }

  .breadcrumb-nav:has(.editor-mode-tag) .crumb-unsaved-dot--current {
    display: none;
  }

  .crumb-unsaved-dot--compact {
    display: inline-block;
  }
}

@container app-navbar (width <= 640px) {
  .breadcrumb-nav:has(.editor-mode-tag) .crumb-link.is-primary {
    display: none;
  }
}
</style>
