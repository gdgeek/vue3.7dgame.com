<template>
  <main class="space-page">
    <header class="space-page-header">
      <h1>{{ t("title") }}</h1>
      <el-button
        :type="draft ? 'default' : 'primary'"
        :disabled="busy"
        @click="createSpace"
      >
        {{ t("newSpace") }}
      </el-button>
    </header>
    <div class="space-workspace">
      <aside
        class="space-list"
        :aria-label="t('mySpaces')"
        :aria-busy="loading"
      >
        <h2>{{ t("mySpaces") }}</h2>
        <p v-if="loading" role="status" class="empty-state">
          {{ t("loading") }}
        </p>
        <div v-else-if="listError" class="list-error">
          <p role="alert">{{ listError }}</p>
          <el-button text @click="loadSpaces(page)">{{ t("retry") }}</el-button>
        </div>
        <p v-else-if="!spaces.length" class="empty-state">{{ t("empty") }}</p>
        <ul v-else class="space-list-items">
          <li v-for="space in spaces" :key="space.id">
            <button
              type="button"
              class="space-list-button"
              :aria-current="space.id === id ? 'true' : undefined"
              :disabled="busy"
              @click="openSpace(space.id)"
            >
              <strong>{{ space.name }}</strong>
              <span>{{ t("count", { count: space.pointCount }) }}</span>
            </button>
          </li>
        </ul>
        <PagePagination
          v-if="totalPages > 1"
          :current-page="page"
          :total-pages="totalPages"
          @page-change="loadSpaces"
        ></PagePagination>
      </aside>
      <section class="space-editor" :aria-busy="busy">
        <p v-if="error" class="editor-error" role="alert">{{ error }}</p>
        <template v-if="draft">
          <header class="editor-header">
            <h2>{{ draft.name.trim() || t("unnamedSpace") }}</h2>
            <span v-if="dirty" role="status">{{ t("notSaved") }}</span>
            <span v-else-if="id !== null" role="status">{{ t("saved") }}</span>
          </header>
          <div @submit.prevent="save">
            <el-form label-position="top" :disabled="busy">
              <el-form-item :label="t('spaceName')" required>
                <el-input v-model="draft.name" :maxlength="120"></el-input>
              </el-form-item>
              <section class="point-section">
                <header class="point-header">
                  <h3>{{ t("points") }}</h3>
                  <el-button
                    :disabled="draft.points.length >= 100"
                    @click="add"
                  >
                    {{ t("addPoint") }}
                  </el-button>
                </header>
                <ul v-if="draft.points.length" class="point-list">
                  <li v-for="(point, index) in draft.points" :key="point.id">
                    <el-button
                      :type="
                        point.id === selectedPointId ? 'primary' : 'default'
                      "
                      v-bind="{ 'aria-pressed': point.id === selectedPointId }"
                      plain
                      @click="selectedPointId = point.id"
                    >
                      {{
                        point.name.trim() || t("point", { number: index + 1 })
                      }}
                    </el-button>
                  </li>
                </ul>
                <p v-else class="empty-state">{{ t("needPoint") }}</p>
                <div v-if="pointIndex >= 0" class="point-detail">
                  <SpacePointFields
                    v-model="draft.points[pointIndex]"
                  ></SpacePointFields>
                  <el-button
                    type="danger"
                    text
                    :disabled="draft.points.length <= 1"
                    @click="removePoint"
                  >
                    {{ t("removePoint") }}
                  </el-button>
                </div>
              </section>
              <footer class="editor-actions">
                <span v-if="!canDownload">{{ t("downloadNeedsSave") }}</span>
                <el-button
                  :disabled="!canDownload"
                  :loading="downloading"
                  @click="download"
                >
                  {{ t("download") }}
                </el-button>
                <el-button
                  type="primary"
                  native-type="submit"
                  :loading="saving"
                  :disabled="!dirty"
                >
                  {{ t("save") }}
                </el-button>
              </footer>
            </el-form>
          </div>
        </template>
        <p v-else class="empty-state">{{ t("openOrCreate") }}</p>
      </section>
    </div>
  </main>
</template>

<script setup lang="ts">
import { isAxiosError } from "axios";
import { ElMessageBox } from "element-plus";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { onBeforeRouteLeave } from "vue-router";
import PagePagination from "@/components/StandardPage/PagePagination.vue";
import {
  getExperienceSpace,
  getExperienceSpaces,
  type ExperienceSpaceSummary,
} from "@/api/v1/experience-space";
import SpacePointFields from "./SpacePointFields.vue";
import { spaceFallback, spaceMessages } from "./messages";
import { useSpaceEditor } from "./useSpaceEditor";

const { t } = useI18n({
  useScope: "local",
  messages: spaceMessages,
  fallbackLocale: spaceFallback,
});
const {
  id,
  draft,
  dirty,
  canDownload,
  startNew,
  open,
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
const downloading = ref(false);
const busy = computed(() => opening.value || saving.value || downloading.value);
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

function message(cause: unknown, fallback: string) {
  if (isAxiosError<{ message?: string }>(cause)) {
    return cause.response?.data?.message || t(fallback);
  }
  return t(fallback);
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
    if (saved) void loadSpaces(1);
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
    const blob = new Blob([JSON.stringify(manifest, null, 2) + "\n"], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `space-${manifest.spaceId}.json`;
    document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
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
  max-width: 1200px;
  margin: 0 auto;
  padding: 24px;
  color: var(--el-text-color-primary);
}

.space-page-header,
.editor-header,
.point-header,
.editor-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.space-page-header {
  margin-bottom: 16px;
}

.space-page h1,
.space-page h2,
.space-page h3 {
  margin: 0;
  line-height: 1.4;
}

.space-page h1 {
  font-size: 24px;
  font-weight: 650;
}

.space-page h2 {
  font-size: 17px;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.space-page h3 {
  font-size: 15px;
  font-weight: 600;
}

.space-workspace {
  display: grid;
  grid-template-columns: minmax(212px, 260px) minmax(0, 1fr);
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color);
  border-radius: var(--el-border-radius-base);
}

.space-list {
  padding: 20px 14px;
  border-inline-end: 1px solid var(--el-border-color);
}

.space-list h2 {
  margin-inline: 8px;
}

.space-list-items,
.point-list {
  padding: 0;
  list-style: none;
}

.space-list-items {
  margin: 12px 0 0;
}

.space-list-button {
  display: grid;
  gap: 4px;
  width: 100%;
  padding: 10px 8px;
  text-align: start;
  color: inherit;
  border: 0;
  border-radius: var(--el-border-radius-base);
  background: transparent;
  cursor: pointer;
}

.space-list-button strong {
  overflow-wrap: anywhere;
}

.space-list-button:hover,
.space-list-button[aria-current="true"] {
  background: var(--el-fill-color-light);
}

.space-list-button[aria-current="true"] strong {
  color: var(--el-color-primary);
}

.space-list-button span,
.empty-state,
.editor-header span,
.editor-actions span {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.space-list :deep(.page-pagination) {
  gap: 6px;
}

.space-list :deep(.page-pagination .el-button) {
  padding-inline: 8px;
}

.space-list :deep(.page-pagination .btn-icon) {
  display: none;
}

.space-editor {
  min-width: 0;
  padding: 20px;
}

.editor-header {
  margin-bottom: 16px;
}

.point-section {
  padding-top: 16px;
  border-top: 1px solid var(--el-border-color-light);
}

.point-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 12px 0 16px;
}

.point-list li {
  max-width: 100%;
}

.point-list :deep(button) {
  max-width: 100%;
}

.point-list :deep(button span) {
  overflow: hidden;
  text-overflow: ellipsis;
}

.editor-actions {
  justify-content: flex-end;
  padding-top: 16px;
  margin-top: 16px;
  border-top: 1px solid var(--el-border-color-light);
}

.editor-actions span {
  margin-inline-end: auto;
}

.editor-actions :deep(.el-button + .el-button) {
  margin-inline-start: 0;
}

.editor-error,
.list-error p {
  margin: 0 0 12px;
  color: var(--el-color-danger);
  font-size: 14px;
}

@media (max-width: 720px) {
  .space-page {
    padding: 12px;
  }

  .space-workspace {
    grid-template-columns: minmax(0, 1fr);
  }

  .space-list {
    border-inline-end: 0;
    border-bottom: 1px solid var(--el-border-color);
  }

  .space-list-items {
    display: flex;
    flex-wrap: wrap;
  }

  .space-list-items li {
    max-width: 100%;
  }

  .space-editor {
    padding: 14px;
  }
}
</style>
