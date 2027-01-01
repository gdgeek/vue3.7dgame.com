<template>
  <section class="space-viewer" :aria-label="t('title')">
    <div class="spatial-actions">
      <button
        v-for="item in tools"
        :key="item"
        type="button"
        :aria-pressed="item === tool"
        :disabled="locked"
        @click="tool = item"
      >
        {{ t(item) }}
      </button>
      <button type="button" :disabled="locked || !history.length" @click="undo">
        {{ t("undo") }}
      </button>
      <span class="spacer"></span>
      <button
        v-if="modelUrl"
        type="button"
        :aria-pressed="showModel"
        @click="showModel = !showModel"
      >
        {{ t(showModel ? "hide" : "show") }}
      </button>
      <button type="button" @click="viewport?.frameView('top')">
        {{ t("top") }}
      </button>
      <button type="button" @click="viewport?.frameView('all')">
        {{ t("all") }}
      </button>
      <button
        v-if="anchor !== null"
        type="button"
        @click="viewport?.frameView('point')"
      >
        {{ t("focus") }}
      </button>
    </div>
    <div class="scene">
      <div ref="container" class="render-target"></div>
      <div class="scene-caption">
        <span v-if="unavailable" role="alert">{{ t("unavailable") }}</span>
        <span v-else-if="modelState === 'error'" role="alert">{{
          t("loadError")
        }}</span>
        <span v-else-if="modelState === 'loading'" role="status">{{
          t("loading")
        }}</span>
        <span v-else-if="anchor === null">{{
          t(anchors?.length ? "pick" : "uncalibrated")
        }}</span>
        <span v-else>{{
          anchor ? t("anchor") + " " + anchor.pointId : t(point.trigger.type)
        }}</span>
      </div>
    </div>
    <div class="spatial-footer">
      <span>{{ t(locked ? "orbit" : "hint") }}</span>
      <output v-if="anchor !== null">{{ readout }}</output>
    </div>
  </section>
</template>
<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { SlamAnchor } from "@/api/v1/experience-space";
import type { SpacePointDraft } from "./useSpaceEditor";
import {
  createSpaceViewport,
  type ModelState,
  type Tool,
  type SpatialFields,
} from "./spaceViewportScene";

const props = defineProps<{
  point: SpacePointDraft;
  anchors?: SlamAnchor[];
  modelUrl?: string;
  disabled?: boolean;
}>();
const emit = defineEmits<{
  change: [value: SpatialFields];
  "select-anchor": [id: string];
}>();
const { t } = useI18n({
  useScope: "local",
  fallbackLocale: { "zh-TW": ["zh-CN"], default: ["en-US"] },
  messages: {
    "zh-CN": {
      title: "三维点位编辑",
      move: "移动",
      turn: "旋转",
      center: "区域中心",
      size: "区域尺寸",
      undo: "撤销",
      show: "显示底图",
      hide: "隐藏底图",
      top: "俯视",
      all: "全景",
      focus: "聚焦",
      anchor: "SLAM 标定点",
      image: "图片中心",
      voice: "语音摆放锚点",
      slam: "本地锚点预览",
      uncalibrated: "底图预览 · 请先导入匹配的标定",
      pick: "点击标记选择标定点",
      unavailable: "当前环境无法启动 WebGL，可在精确调整中编辑。",
      loading: "正在加载扫描模型…",
      loadError: "扫描模型加载失败，请检查资源地址与访问权限。",
      orbit: "拖动环视，滚轮缩放",
      hint: "移动模式下点击摆放，拖动轴调整，拖空白处环视",
    },
    "en-US": {
      title: "3D placement",
      move: "Move",
      turn: "Rotate",
      center: "Area center",
      size: "Area size",
      undo: "Undo",
      show: "Show map",
      hide: "Hide map",
      top: "Top",
      all: "Fit",
      focus: "Focus",
      anchor: "SLAM point",
      image: "Image center",
      voice: "Voice placement anchor",
      slam: "Local anchor preview",
      uncalibrated: "Preview only · Import matching calibration",
      pick: "Select a calibration marker",
      unavailable: "WebGL unavailable. Use the numeric controls.",
      loading: "Loading scan…",
      loadError: "Scan unavailable. Check the model URL and access.",
      orbit: "Drag to orbit, scroll to zoom",
      hint: "Click to place in Move mode. Drag an axis to adjust, or drag the background to orbit.",
    },
  },
});
const container = ref<HTMLDivElement>();
const tool = ref<Tool>("move");
const showModel = ref(true);
const modelState = ref<ModelState>("none");
const unavailable = ref(false);
const history = ref<SpatialFields[]>([]);
let viewport: ReturnType<typeof createSpaceViewport> | undefined;
const anchor = computed(() => {
  const trigger = props.point.trigger;
  if (trigger.type !== "slam" || (!props.anchors && !props.modelUrl))
    return undefined;
  return props.anchors?.find((a) => a.pointId === trigger.pointId) ?? null;
});
const locked = computed(
  () => !!props.disabled || unavailable.value || anchor.value === null
);
const tools = computed<Tool[]>(() =>
  props.point.exit.type === "leave-area"
    ? ["move", "turn", "center", "size"]
    : ["move", "turn"]
);
const readout = computed(() => {
  const { placement, exit } = props.point;
  let values = placement.position;
  if (tool.value === "turn") values = placement.eulerAngles;
  if (
    exit.type === "leave-area" &&
    (tool.value === "size" || tool.value === "center")
  )
    values = exit[tool.value];
  return (
    values
      .map((value, i) => "XYZ"[i] + " " + Number(value).toFixed(2))
      .join(" · ") + (tool.value === "turn" ? "°" : " m")
  );
});

function update() {
  if (!tools.value.includes(tool.value)) tool.value = "move";
  viewport?.update(props.point, anchor.value, tool.value, locked.value);
}
function commit(value: SpatialFields) {
  if (locked.value) return;
  const { placement, exit } = props.point;
  const before = JSON.stringify({ placement, exit });
  if (before === JSON.stringify(value)) return;
  history.value.push(JSON.parse(before));
  if (history.value.length > 32) history.value.shift();
  emit("change", value);
}
function undo() {
  const last = history.value.pop();
  if (last) emit("change", last);
}
watch(
  [() => props.point.placement, () => props.point.exit, tool, locked],
  update,
  { deep: true }
);
watch(
  [
    () => props.point.id,
    () => props.point.trigger,
    anchor,
    () => props.modelUrl,
  ],
  () => {
    history.value = [];
    tool.value = "move";
    update();
    viewport?.frameView("point");
  },
  { deep: true }
);
watch(
  () => props.anchors,
  () => viewport?.updatePins(props.anchors ?? []),
  { deep: true }
);
watch(
  () => props.modelUrl,
  (url) => {
    showModel.value = true;
    void viewport?.loadModel(url);
  }
);
watch(showModel, (visible) => viewport?.toggleModel(visible));

onMounted(() => {
  if (!container.value) return;
  try {
    viewport = createSpaceViewport(
      container.value,
      commit,
      (id) => emit("select-anchor", id),
      (status) => (modelState.value = status)
    );
    update();
    viewport.updatePins(props.anchors ?? []);
    void viewport.loadModel(props.modelUrl);
  } catch {
    unavailable.value = true;
  }
});
onBeforeUnmount(() => viewport?.dispose());
</script>

<style scoped>
.space-viewer {
  overflow: hidden;
  border: 1px solid var(--el-border-color);
  border-radius: 10px;
}

.spatial-actions,
.spatial-footer {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
  padding: 8px;
}

.spatial-actions button {
  padding: 7px 9px;
  font-size: 13px;
  color: var(--el-text-color-regular);
  cursor: pointer;
  background: transparent;
  border: none;
  border-radius: 6px;
}

.spatial-actions button[aria-pressed="true"],
.spatial-actions button:enabled:hover {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.spatial-actions button:disabled {
  color: var(--el-text-color-disabled);
  cursor: default;
}

.spacer {
  flex: 1;
}

.scene {
  position: relative;
  height: clamp(330px, 47vh, 540px);
  background: var(--el-fill-color-light);
}

.render-target {
  position: absolute;
  inset: 0;
}

.scene-caption {
  position: absolute;
  top: 12px;
  left: 12px;
  max-width: calc(100% - 24px);
  padding: 5px 10px;
  font-size: 12px;
  pointer-events: none;
  background: var(--el-bg-color);
  border-radius: 6px;
}

.spatial-footer {
  justify-content: space-between;
  padding: 9px 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.spatial-footer output {
  font-variant-numeric: tabular-nums;
  color: var(--el-color-primary);
}
</style>
