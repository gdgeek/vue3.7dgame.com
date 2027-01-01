<template>
  <PageFilter
    v-model="value"
    :label="$t('ui.filter')"
    :options="options"
    :placeholder="$t('ui.filter')"
    @change="handleChange"
  ></PageFilter>
</template>

<script lang="ts" setup>
import { ref, onMounted, onBeforeUnmount } from "vue";
import { PageFilter } from "@/components/StandardPage";
import { getTags } from "@/api/v1/tags";

const emit = defineEmits(["tagsChange"]);

const value = ref<(string | number)[]>([]);
const options = ref<{ label: string; value: string | number }[]>([]);
type TagRecord = { id: number; name: string };

const handleChange = (val: (string | number)[]) => {
  emit("tagsChange", val);
};

const controller = new AbortController();
onBeforeUnmount(() => controller.abort());

onMounted(async () => {
  try {
    const { data } = await getTags(controller.signal);
    if (controller.signal.aborted || !Array.isArray(data)) return;
    options.value = data
      .filter(
        (item): item is TagRecord =>
          Number.isInteger(item?.id) && typeof item?.name === "string"
      )
      .map(({ name, id }) => ({ label: name, value: id }));
  } catch {
    // 请求层负责提示网络错误，筛选不可用时保留已有列表。
    options.value = [];
  }
});
</script>
