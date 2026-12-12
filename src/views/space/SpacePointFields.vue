<template>
  <div class="point-workspace">
    <div class="viewport">
      <div v-if="slam" class="scan-line">
        <el-select
          :model-value="selectedScanId"
          filterable
          clearable
          :ariaLabel="t('scan')"
          :placeholder="t('scan')"
          :loading="scansLoading"
          @update:model-value="chooseScan"
        >
          <el-option
            v-for="scan in scans"
            :key="scan.id"
            :value="scan.id"
            :label="`${scan.name} · #${scan.id}`"
          >
            <span>{{ scan.name }}</span>
            <span class="scan-kind">
              · {{ scan.data?.provider || t("preview") }}</span
            >
          </el-option>
        </el-select>
        <el-button v-if="scansError" @click="loadScans">{{
          t("retry")
        }}</el-button>
        <template v-if="selectedScan && supportsCalibration(selectedScan)">
          <input
            ref="input"
            type="file"
            accept=".json,application/json"
            hidden
            @change="importCalibration"
          />
          <el-button :loading="reading" @click="input?.click()">{{
            t("import")
          }}</el-button>
        </template>
      </div>
      <p v-if="slam && scansError" class="warning" role="alert">
        {{ t("scanError") }}
      </p>
      <p v-else-if="slam && !scansLoading && !scans.length" class="hint">
        {{ t("noScans") }}
      </p>
      <p v-if="calibrationError" class="warning" role="alert">
        {{ calibrationError }}
      </p>
      <SpaceViewport
        :point="point"
        :model-url="selectedScan?.mesh?.url"
        :anchors="selectedMap?.anchors"
        :disabled="busy || (!!selectedScanId && !anchor)"
        @select-anchor="selectAnchor"
        @change="updateTransform"
      ></SpaceViewport>
      <div v-if="slam && selectedMap" class="anchors">
        <span>{{ t("anchor") }} · {{ selectedMap.regionId }}</span>
        <el-button
          v-for="mark in selectedMap.anchors"
          :key="mark.pointId"
          :type="anchor?.pointId === mark.pointId ? 'primary' : 'default'"
          :plain="anchor?.pointId !== mark.pointId"
          v-bind="{ 'aria-label': t('anchor') + ' ' + mark.pointId }"
          @click="selectAnchor(mark.pointId)"
          >{{ mark.pointId }}</el-button
        >
      </div>
      <p v-else-if="slam && selectedScan" class="hint">
        {{
          t(supportsCalibration(selectedScan) ? "importHint" : "previewOnly")
        }}
      </p>
      <p v-else-if="slam" class="hint">{{ t("legacyHint") }}</p>
      <p v-else class="hint">
        {{ t(point.trigger.type === "voice" ? "voiceHint" : "imageHint") }}
      </p>
      <details class="precision">
        <summary>{{ t("fineTune") }}</summary>
        <div class="grid">
          <SpaceVectorField
            v-model="point.placement.position"
            :label="t('position')"
          ></SpaceVectorField>
          <SpaceVectorField
            v-model="point.placement.eulerAngles"
            :label="t('rotation')"
          ></SpaceVectorField>
          <template v-if="point.exit.type === 'leave-area'">
            <SpaceVectorField
              v-model="point.exit.center"
              :label="t('areaCenter')"
            ></SpaceVectorField>
            <SpaceVectorField
              v-model="point.exit.size"
              :label="t('areaSize')"
              :minimum="0.001"
            ></SpaceVectorField>
          </template>
        </div>
      </details>
    </div>
    <aside class="inspector">
      <el-form-item :label="t('pointName')" required>
        <el-input v-model="point.name" :maxlength="120"></el-input>
      </el-form-item>
      <el-form-item :label="t('scene')" required>
        <SpaceSceneSelect v-model="point.verseId"></SpaceSceneSelect>
      </el-form-item>
      <p v-if="bindingError" class="warning" role="alert">
        {{ t("bindingError") }}
      </p>
      <p v-if="binding" :class="conflict ? 'warning' : 'hint'">
        {{ t(conflict ? "conflict" : "bound", { name: binding.spaceName }) }}
        <el-button
          v-if="conflict"
          link
          type="primary"
          @click="chooseScan(binding.spaceId)"
          >{{ t("useBound") }}</el-button
        >
      </p>
      <el-form-item :label="t('trigger')" required>
        <el-select
          :model-value="point.trigger.type"
          @update:model-value="point.trigger = newTrigger($event)"
        >
          <el-option
            v-for="type in triggerTypes"
            :key="type"
            :label="t('triggerType.' + type)"
            :value="type"
          ></el-option>
        </el-select>
      </el-form-item>
      <template v-if="slam">
        <p v-if="anchor" class="match">
          {{ t("matched", { region: slam.regionId, point: slam.pointId }) }}
        </p>
        <p v-else-if="selectedMap" class="warning">{{ t("pickAnchor") }}</p>
        <details v-else-if="!selectedScanId" :open="!!slam.regionId">
          <summary>{{ t("manual") }}</summary>
          <el-form-item :label="t('regionId')" required>
            <el-input v-model="slam.regionId" :maxlength="120"></el-input>
          </el-form-item>
          <el-form-item :label="t('pointId')" required>
            <el-input v-model="slam.pointId" :maxlength="120"></el-input>
          </el-form-item>
        </details>
      </template>
      <el-form-item
        v-else-if="point.trigger.type === 'image'"
        :label="t('imageName')"
        required
      >
        <el-input v-model="point.trigger.imageName" :maxlength="120"></el-input>
      </el-form-item>
      <template v-else-if="point.trigger.type === 'voice'">
        <el-form-item :label="t('phrase')" required>
          <el-input v-model="point.trigger.phrase" :maxlength="64"></el-input>
        </el-form-item>
        <el-form-item :label="t('pinyin')" required>
          <el-input v-model="point.trigger.pinyin" :maxlength="160"></el-input>
        </el-form-item>
      </template>
      <el-form-item :label="t('exit')" required>
        <el-select
          :model-value="point.exit.type"
          @update:model-value="point.exit = newExit($event)"
        >
          <el-option
            :label="t('exitOnSwitch')"
            value="next-trigger"
          ></el-option>
          <el-option :label="t('exitOnLeave')" value="leave-area"></el-option>
        </el-select>
      </el-form-item>
      <template v-if="point.exit.type === 'leave-area'">
        <el-form-item :label="t('delay')">
          <el-input-number
            v-model="point.exit.delaySeconds"
            :min="0"
            :max="600"
          ></el-input-number>
        </el-form-item>
        <p class="hint">
          {{ t("areaSize") }} ·
          {{
            point.exit.size
              .map((value) => Number(value?.toFixed(2)))
              .join(" × ")
          }}
        </p>
      </template>
      <el-button
        class="align"
        @click="
          point.placement = { position: [0, 0, 0], eulerAngles: [0, 0, 0] }
        "
        >{{ t("align") }}</el-button
      >
      <slot></slot>
    </aside>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { ElMessageBox } from "element-plus";
import { useI18n } from "vue-i18n";
import {
  getSlamBinding,
  getSlamScans,
  type SlamScan,
  type SlamBinding,
  type SlamMap,
} from "@/api/v1/experience-space";
import SpaceViewport from "./SpaceViewport.vue";
import SpaceSceneSelect from "./SpaceSceneSelect.vue";
import SpaceVectorField from "./SpaceVectorField.vue";
import { spaceFallback, spaceMessages } from "./messages";
import { newExit, newTrigger, type SpacePointDraft } from "./useSpaceEditor";
import {
  calibrationRegion,
  readMapHash,
  supportsCalibration,
} from "./slamCalibration";

const point = defineModel<SpacePointDraft>({ required: true });
const maps = defineModel<SlamMap[]>("maps", { required: true });
const props = defineProps<{ busy: boolean; points: SpacePointDraft[] }>();
const emit = defineEmits<{ select: [id: string]; reading: [value: boolean] }>();
const { t } = useI18n({
  useScope: "local",
  messages: spaceMessages,
  fallbackLocale: spaceFallback,
});
const triggerTypes = ["slam", "image", "voice"] as const;
const slam = computed(() =>
  point.value.trigger.type === "slam" ? point.value.trigger : null
);
const scans = ref<SlamScan[]>([]);
const scansLoading = ref(false);
const scansError = ref(false);
const binding = ref<SlamBinding>();
const bindingError = ref(false);
const selectedScanId = ref<number>();
const selectedScan = computed(() =>
  scans.value.find((scan) => scan.id === selectedScanId.value)
);
const selectedMap = computed(() =>
  maps.value.find((map) => map.slamSpaceId === selectedScanId.value)
);
const conflict = computed(
  () => binding.value && selectedScanId.value !== binding.value.spaceId
);
const anchor = computed(() =>
  selectedMap.value?.regionId === slam.value?.regionId
    ? selectedMap.value?.anchors.find((a) => a.pointId === slam.value?.pointId)
    : undefined
);
const input = ref<HTMLInputElement>();
const reading = ref(false);
const calibrationError = ref("");
let importRequest: AbortController | undefined;
let bindingRequest = 0;

async function loadScans() {
  if (scansLoading.value) return;
  scansLoading.value = true;
  scansError.value = false;
  try {
    const items: SlamScan[] = [];
    let page = 1;
    for (;;) {
      const result = await getSlamScans(page);
      items.push(...result.items);
      if (page >= result.pages || !result.items.length) break;
      page++;
    }
    scans.value = items;
  } catch {
    scansError.value = true;
  } finally {
    scansLoading.value = false;
  }
}

watch(
  [() => point.value.id, () => point.value.trigger.type],
  () => {
    const trigger = slam.value;
    calibrationError.value = "";
    selectedScanId.value = trigger
      ? maps.value.find((map) => map.regionId === trigger.regionId)?.slamSpaceId
      : undefined;
    if (trigger && !scans.value.length) void loadScans();
  },
  { immediate: true }
);
watch(
  [
    () => point.value.id,
    () => point.value.trigger.type,
    () => point.value.verseId,
  ],
  async () => {
    const request = ++bindingRequest;
    binding.value = undefined;
    bindingError.value = false;
    if (!slam.value || !point.value.verseId) return;
    try {
      const result = await getSlamBinding(point.value.verseId);
      if (request !== bindingRequest) return;
      binding.value = result;
      if (result && !selectedScanId.value)
        selectedScanId.value = result.spaceId;
    } catch {
      if (request === bindingRequest) bindingError.value = true;
    }
  },
  { immediate: true }
);

function chooseScan(value?: number) {
  calibrationError.value = "";
  selectedScanId.value = value || undefined;
  const map = selectedMap.value;
  if (map && slam.value && slam.value.regionId !== map.regionId) {
    point.value.trigger = { type: "slam", regionId: map.regionId, pointId: "" };
  }
}

function selectAnchor(pointId: string) {
  const map = selectedMap.value;
  if (
    props.busy ||
    !map ||
    !map.anchors.some((mark) => mark.pointId === pointId)
  )
    return;
  const existing = props.points.find(
    (p) =>
      p.trigger.type === "slam" &&
      p.trigger.regionId === map.regionId &&
      p.trigger.pointId === pointId
  );
  if (existing) {
    emit("select", existing.id);
    return;
  }
  point.value.trigger = { type: "slam", regionId: map.regionId, pointId };
}

function updateTransform(
  transform: Pick<SpacePointDraft, "placement" | "exit">
) {
  if (props.busy || (selectedScanId.value && !anchor.value)) return;
  point.value.placement = transform.placement;
  point.value.exit = transform.exit;
}

async function importCalibration() {
  const file = input.value?.files?.[0];
  const scan = selectedScan.value;
  if (!file || !scan?.file?.url || !slam.value || props.busy) return;
  input.value!.value = "";
  calibrationError.value = "";
  importRequest = new AbortController();
  const { signal } = importRequest;
  const timeout = window.setTimeout(() => importRequest?.abort(), 60000);
  reading.value = true;
  emit("reading", true);
  try {
    if (file.size > 4 * 1024 * 1024)
      throw new Error("Calibration file too large");
    const data: unknown = JSON.parse(await file.text());
    const hash = await readMapHash(scan.file.url, signal);
    const region = calibrationRegion(data, hash);
    if (!region) {
      calibrationError.value = t("mismatch");
      return;
    }
    const old = maps.value.find((map) => map.slamSpaceId === scan.id);
    if (
      maps.value.some((map) => map.regionId === region.regionId && map !== old)
    ) {
      calibrationError.value = t("regionConflict");
      return;
    }
    if (old) {
      if (
        old.regionId !== region.regionId &&
        props.points.some(
          (p) =>
            p.trigger.type === "slam" &&
            p.trigger.regionId === old.regionId &&
            p.id !== point.value.id
        )
      ) {
        calibrationError.value = t("mapInUse");
        return;
      }
      try {
        await ElMessageBox.confirm(
          t("replaceCalibration", { region: old.regionId }),
          t("import"),
          { type: "warning" }
        );
      } catch {
        return;
      }
    }
    if (signal.aborted || scan.id !== selectedScanId.value) return;
    maps.value = [
      ...maps.value.filter((map) => map !== old),
      { slamSpaceId: scan.id, ...region },
    ];
    if (slam.value.regionId !== region.regionId) {
      point.value.trigger = {
        type: "slam",
        regionId: region.regionId,
        pointId: "",
      };
    }
  } catch {
    calibrationError.value = t("calibrationError");
  } finally {
    window.clearTimeout(timeout);
    reading.value = false;
    emit("reading", false);
  }
}
onBeforeUnmount(() => {
  bindingRequest++;
  importRequest?.abort();
});
</script>

<style scoped>
.point-workspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 305px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.viewport,
.inspector {
  min-width: 0;
  padding: 16px;
}

.inspector {
  border-inline-start: 1px solid var(--el-border-color-lighter);
}

.inspector :deep(.el-select),
.align {
  width: 100%;
}

.scan-line,
.anchors {
  display: flex;
  gap: 8px;
  align-items: center;
}

.scan-line {
  margin-bottom: 12px;
}

.scan-line .el-select {
  flex: 1;
  min-width: 0;
}

.scan-kind,
.hint,
.anchors {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.anchors {
  flex-wrap: wrap;
  margin-top: 12px;
}

.anchors .el-button + .el-button {
  margin: 0;
}

.hint,
.warning,
.match {
  margin: 8px 0 14px;
  font-size: 13px;
  overflow-wrap: anywhere;
}

.warning {
  color: var(--el-color-warning-dark-2);
}

.match {
  color: var(--el-color-success-dark-2);
}

summary {
  padding-block: 12px;
  font-size: 13px;
  color: var(--el-color-primary);
  cursor: pointer;
}

.precision {
  margin-top: 16px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr));
  gap: 10px;
}

@container (max-width:820px) {
  .point-workspace {
    grid-template-columns: minmax(0, 1fr);
  }

  .inspector {
    border-inline-start: 0;
    border-top: 1px solid var(--el-border-color-lighter);
  }
}

@media (width <= 540px) {
  .scan-line {
    flex-wrap: wrap;
  }

  .scan-line .el-select {
    flex-basis: 100%;
  }

  .viewport,
  .inspector {
    padding: 12px;
  }
}
</style>
