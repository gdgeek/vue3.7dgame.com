<template>
  <el-select
    :model-value="sceneId ?? undefined"
    :ariaLabel="t('scene')"
    :placeholder="t('searchScene')"
    :loading="loading"
    :remote-method="search"
    filterable
    remote
    :teleported="false"
    @visible-change="opened"
    @update:model-value="updateScene"
  >
    <el-option
      v-for="scene in options"
      :key="scene.id"
      :label="`${scene.name} (#${scene.id})`"
      :value="scene.id"
    ></el-option>
    <template v-if="failed || total > pageSize" #footer>
      <div class="scene-pages">
        <span v-if="failed" role="alert">{{ t("sceneUnavailable") }}</span>
        <el-button v-if="failed" text @click="load(query, page)">
          {{ t("retry") }}
        </el-button>
        <template v-else-if="total > pageSize">
          <el-button
            text
            :disabled="loading || page <= 1"
            @click="load(query, page - 1)"
          >
            {{ t("previous") }}
          </el-button>
          <span>{{ page }} / {{ Math.ceil(total / pageSize) }}</span>
          <el-button
            text
            :disabled="loading || page * pageSize >= total"
            @click="load(query, page + 1)"
          >
            {{ t("next") }}
          </el-button>
        </template>
      </div>
    </template>
  </el-select>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import {
  searchPublishedSpaceScenes,
  type PublishedSpaceScene,
} from "@/api/v1/experience-space";
import { spaceFallback, spaceMessages } from "./messages";

const { t } = useI18n({
  useScope: "local",
  messages: spaceMessages,
  fallbackLocale: spaceFallback,
});
const sceneId = defineModel<number | null>({ required: true });
const pageSize = 20;
const page = ref(1);
const query = ref("");
const total = ref(0);
const results = ref<PublishedSpaceScene[]>([]);
const sceneNames = reactive(new Map<number, string>());
const loading = ref(false);
const failed = ref(false);
let request = 0;
let namesRequest = 0;

const options = computed(() => {
  const current = sceneId.value;
  if (current === null || results.value.some((scene) => scene.id === current)) {
    return results.value;
  }
  const name = sceneNames.get(current) ?? t("scene");
  return [{ id: current, name }, ...results.value];
});

async function load(nextQuery: string, nextPage: number) {
  const generation = ++request;
  loading.value = true;
  failed.value = false;
  query.value = nextQuery.trim();
  page.value = nextPage;
  try {
    const data = await searchPublishedSpaceScenes(
      query.value,
      nextPage,
      pageSize
    );
    if (generation !== request) return;
    results.value = data.items;
    total.value = data.total;
    for (const scene of data.items) sceneNames.set(scene.id, scene.name);
  } catch {
    if (generation !== request) return;
    results.value = [];
    total.value = 0;
    failed.value = true;
  } finally {
    if (generation === request) loading.value = false;
  }
}

function updateScene(value: unknown) {
  sceneId.value = typeof value === "number" ? value : null;
}

function search(value: string) {
  void load(value, 1);
}

function opened(visible: boolean) {
  if (visible) void load("", 1);
}

watch(
  sceneId,
  async (current) => {
    const generation = ++namesRequest;
    if (current === null || sceneNames.has(current)) return;
    try {
      const { items } = await searchPublishedSpaceScenes(
        String(current),
        1,
        pageSize
      );
      if (generation !== namesRequest) return;
      const scene = items.find((item) => item.id === current);
      if (scene) sceneNames.set(scene.id, scene.name);
    } catch {
      // Keep the saved scene ID visible when its title cannot be resolved.
    }
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  request++;
  namesRequest++;
});
</script>

<style scoped>
.scene-pages {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  font-size: 12px;
}
</style>
