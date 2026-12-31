<template>
  <main class="space-page" @submit.prevent="save">
    <header class="toolbar">
      <div class="row">
        <el-button v-if="draft" :disabled="busy" text @click="back"
          >‹ {{ t("mySpaces") }}</el-button
        >
        <h1 v-else>{{ t("mySpaces") }}</h1>
        <template v-if="draft">
          <span v-if="id" class="space-id">Space ID {{ id }}</span>
          <span role="status" class="muted">{{
            dirty ? t("notSaved") : current ? status(current) : t("newSpace")
          }}</span>
        </template>
      </div>
      <div class="row actions">
        <el-button
          v-if="!draft"
          type="primary"
          :disabled="busy"
          @click="createSpace"
          >{{ t("newSpace") }}</el-button
        >
        <template v-else>
          <el-button
            :type="dirty ? 'primary' : 'default'"
            :loading="saving"
            :disabled="busy || !dirty"
            @click="save"
            >{{ t("save") }}</el-button
          >
          <SpacePublishing
            v-if="current"
            :key="current.id"
            v-model:processing="processing"
            :space="current"
            :busy="busy"
            :dirty="dirty"
            @credential="current.hasCredential = $event"
            @published="updated"
            @copy="duplicate"
            @download="download"
            @deleted="deleted"
          ></SpacePublishing>
        </template>
      </div>
    </header>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <section v-if="!draft" :aria-label="t('mySpaces')" :aria-busy="loading">
      <p v-if="loading" role="status" class="muted">{{ t("loading") }}</p>
      <div v-else-if="listError">
        <p role="alert" class="error">{{ listError }}</p>
        <el-button text @click="loadSpaces(page)">{{ t("retry") }}</el-button>
      </div>
      <p v-else-if="!spaces.length" class="muted">{{ t("empty") }}</p>
      <template v-else>
        <div class="list">
          <button
            v-for="space in spaces"
            :key="space.id"
            class="entry"
            :disabled="busy"
            @click="openSpace(space.id)"
          >
            <strong>{{ space.name }}</strong>
            <span class="muted"
              >#{{ space.id }} ·
              {{ t("count", { count: space.pointCount }) }}</span
            >
            <span :class="space.publishedVersion ? 'online' : 'muted'">{{
              status(space)
            }}</span>
            <time :datetime="space.updatedAt" class="muted">{{
              new Date(space.updatedAt).toLocaleString()
            }}</time>
          </button>
        </div>
        <PagePagination
          v-if="totalPages > 1"
          :current-page="page"
          :total-pages="totalPages"
          @page-change="loadSpaces"
        ></PagePagination>
      </template>
    </section>
    <el-form v-else label-position="top" :disabled="busy" class="workspace">
      <div class="header">
        <div class="toolbar">
          <el-input
            v-model="draft.name"
            class="space-name"
            :maxlength="120"
            :ariaLabel="t('spaceName')"
            :placeholder="t('spaceName')"
          ></el-input>
          <el-button :disabled="draft.points.length >= 100" @click="add"
            >+ {{ t("addPoint") }}</el-button
          >
        </div>
        <div class="points">
          <span class="muted">{{ t("priority") }}</span>
          <el-button
            v-for="(point, index) in draft.points"
            :key="point.id"
            :type="point.id === selectedPointId ? 'primary' : 'default'"
            plain
            v-bind="{ 'aria-pressed': point.id === selectedPointId }"
            @click="select(point.id)"
          >
            {{ point.name.trim() || t("point", { number: index + 1 }) }}
          </el-button>
        </div>
      </div>
      <SpacePointFields
        v-if="pointIndex >= 0"
        v-model="draft.points[pointIndex]"
        v-model:maps="draft.slamMaps"
        :busy="busy"
        :points="draft.points"
        @reading="reading = $event"
        @select="select"
      >
        <div class="point-actions row">
          <el-button
            :disabled="pointIndex === 0"
            text
            @click="reorderPoint(pointIndex, -1)"
            >{{ t("earlier") }}</el-button
          >
          <el-button
            :disabled="pointIndex === draft.points.length - 1"
            text
            @click="reorderPoint(pointIndex, 1)"
            >{{ t("later") }}</el-button
          >
          <el-button
            text
            type="danger"
            :disabled="draft.points.length <= 1"
            @click="removePoint"
            >{{ t("removePoint") }}</el-button
          >
        </div>
      </SpacePointFields>
    </el-form>
  </main>
</template>

<script setup lang="ts">
import { ElMessageBox } from "element-plus";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { onBeforeRouteLeave } from "vue-router";
import PagePagination from "@/components/StandardPage/PagePagination.vue";
import {
  getExperienceSpace,
  getExperienceSpaces,
  type ExperienceSpaceSummary,
  type ExperienceSpace,
} from "@/api/v1/experience-space";
import SpacePointFields from "./SpacePointFields.vue";
import SpacePublishing from "./SpacePublishing.vue";
import { spaceFallback, spaceMessages } from "./messages";
import { useSpaceEditor } from "./useSpaceEditor";
import { downloadJson, errorMessage } from "./spaceFiles";

const { t } = useI18n({
  useScope: "local",
  messages: spaceMessages,
  fallbackLocale: spaceFallback,
});
const {
  id,
  current,
  draft,
  dirty,
  canDownload,
  startNew,
  open,
  close,
  copySpace,
  reorderPoint,
  addPoint,
  save: saveDraft,
  readManifest,
} = useSpaceEditor();
const pageSize = 12;
const page = ref(1);
const spaces = ref<ExperienceSpaceSummary[]>([]);
const totalPages = ref(1);
const loading = ref(false);
const opening = ref(false);
const saving = ref(false);
const reading = ref(false);
const downloading = ref(false);
const processing = ref(false);
const busy = computed(
  () =>
    opening.value ||
    saving.value ||
    downloading.value ||
    processing.value ||
    reading.value
);
const selectedPointId = ref("");
const pointIndex = computed(
  () =>
    draft.value?.points.findIndex(
      (point) => point.id === selectedPointId.value
    ) ?? -1
);
const listError = ref("");
const error = ref("");
let listRequest = 0;

function status(space: ExperienceSpace | ExperienceSpaceSummary) {
  if (!space.publishedVersion) return t("saved");
  return t(
    space.publishedRevision === space.revision ? "published" : "pending",
    { version: space.publishedVersion }
  );
}
function message(cause: unknown, fallback: string) {
  return errorMessage(cause, t(fallback));
}
async function loadSpaces(target: number) {
  const generation = ++listRequest;
  page.value = target;
  loading.value = true;
  listError.value = "";
  try {
    const data = await getExperienceSpaces(target, pageSize);
    if (generation !== listRequest) return;
    spaces.value = data.items;
    totalPages.value = Math.max(1, Math.ceil(data.total / pageSize));
  } catch (cause) {
    if (generation === listRequest)
      listError.value = message(cause, "listError");
  } finally {
    if (generation === listRequest) loading.value = false;
  }
}

async function allowDiscard() {
  if (busy.value) return false;
  if (!dirty.value) return true;
  try {
    await ElMessageBox.confirm(t("discard"), t("discardTitle"), {
      type: "warning",
      confirmButtonText: t("discardConfirm"),
      cancelButtonText: t("discardCancel"),
    });
    return true;
  } catch {
    return false;
  }
}

function select(pointId: string) {
  if (!busy.value) selectedPointId.value = pointId;
}

function duplicate() {
  if (!draft.value || busy.value || dirty.value) return;
  copySpace();
  draft.value.name = t("copyName", { name: draft.value.name }).slice(0, 120);
  selectedPointId.value = draft.value.points[0].id;
  error.value = "";
}

function updated(space: ExperienceSpace) {
  open(space);
  if (pointIndex.value < 0) selectedPointId.value = space.points[0]?.id ?? "";
  error.value = "";
}

async function back() {
  if (!(await allowDiscard())) return;
  close();
  error.value = "";
  void loadSpaces(page.value);
}

function deleted() {
  close();
  error.value = "";
  void loadSpaces(1);
}

async function createSpace() {
  if (!(await allowDiscard()) || busy.value) return;
  error.value = "";
  startNew();
  selectedPointId.value = draft.value?.points[0]?.id ?? "";
}

async function openSpace(spaceId: number) {
  if (spaceId === id.value || !(await allowDiscard()) || busy.value) return;
  opening.value = true;
  error.value = "";
  try {
    const space = await getExperienceSpace(spaceId);
    open(space);
    selectedPointId.value = space.points[0]?.id ?? "";
  } catch (cause) {
    error.value = message(cause, "openError");
  } finally {
    opening.value = false;
  }
}

function add() {
  selectedPointId.value = addPoint().id;
}

function removePoint() {
  const points = draft.value?.points;
  const index = pointIndex.value;
  if (!points || points.length <= 1 || index < 0) return;
  points.splice(index, 1);
  selectedPointId.value = points[Math.min(index, points.length - 1)].id;
}

async function save() {
  if (busy.value || !draft.value || !dirty.value) return;
  error.value = "";
  const noSceneIndex = draft.value.points.findIndex(
    (point) => point.verseId === null
  );
  if (noSceneIndex !== -1) {
    const missing = draft.value.points[noSceneIndex];
    selectedPointId.value = missing.id;
    error.value = t("needScene", {
      point: missing.name || t("point", { number: noSceneIndex + 1 }),
    });
    return;
  }
  saving.value = true;
  try {
    const saved = await saveDraft();
    if (saved) page.value = 1;
  } catch (cause) {
    error.value = message(cause, "saveError");
  } finally {
    saving.value = false;
  }
}

async function download() {
  if (busy.value || !canDownload.value) return;
  downloading.value = true;
  error.value = "";
  try {
    const manifest = await readManifest();
    if (!manifest) return;
    downloadJson(`space-${manifest.spaceId}.json`, manifest);
  } catch (cause) {
    error.value = message(cause, "downloadError");
  } finally {
    downloading.value = false;
  }
}

onMounted(() => void loadSpaces(1));
onBeforeRouteLeave(allowDiscard);
onBeforeUnmount(() => listRequest++);
</script>

<style scoped>
.space-page {
  max-width: 1540px;
  padding: 18px;
  margin: 0 auto;
  color: var(--el-text-color-primary);
  container-type: inline-size;
}

.toolbar,
.row,
.points {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
}

.toolbar {
  justify-content: space-between;
  margin-bottom: 14px;
}

h1 {
  margin: 0;
  font-size: 22px;
}

.space-id {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.space-name {
  width: min(380px, 100%);
}

.workspace,
.list {
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 10px;
}

.header {
  padding: 16px;
}

.entry {
  display: grid;
  grid-template-columns: minmax(140px, 2fr) 1fr 1fr minmax(150px, 1fr);
  gap: 10px;
  align-items: center;
  width: 100%;
  padding: 18px;
  color: inherit;
  text-align: start;
  overflow-wrap: anywhere;
  cursor: pointer;
  background: transparent;
  border: 0;
}

.entry + .entry {
  border-top: 1px solid var(--el-border-color-lighter);
}

.entry:hover {
  background: var(--el-fill-color-light);
}

.entry strong {
  font-size: 15px;
  color: var(--el-color-primary);
}

.muted,
.online {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.online {
  color: var(--el-color-success-dark-2);
}

.points :deep(.el-button + .el-button),
.row :deep(.el-button + .el-button) {
  margin-inline-start: 0;
}

.points :deep(.el-button) {
  max-width: 100%;
}

.points :deep(.el-button span) {
  overflow: hidden;
  text-overflow: ellipsis;
}

.point-actions {
  gap: 3px;
  margin-top: 10px;
}

.point-actions :deep(.el-button) {
  padding-inline: 7px;
}

.error {
  margin: 0 0 12px;
  font-size: 14px;
  color: var(--el-color-danger);
}

@container (max-width:710px) {
  .entry {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }

  .entry strong {
    grid-column: 1/-1;
  }

  .entry time {
    grid-column: 1/-1;
  }
}

@media (width <= 540px) {
  .space-page {
    padding: 8px;
  }

  .header {
    padding: 12px;
  }

  .row {
    gap: 6px;
  }

  .actions :deep(.el-button) {
    padding-inline: 9px;
  }
}
</style>
