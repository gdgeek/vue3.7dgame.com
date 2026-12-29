<template>
  <img
    :key="src"
    :src="src"
    alt=""
    referrerpolicy="no-referrer"
    @error.once="handleError"
  />
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useUserStore } from "@/store";
import { getDefaultAvatarUrl } from "@/utils/avatar";

const user = useUserStore();
const customUrl = computed(() => user.userInfo?.userInfo?.avatar?.url?.trim());
const name = computed(() => user.userInfo?.userData?.username || "user");
const failed = ref(false);
watch([customUrl, name], () => {
  failed.value = false;
});
const src = computed(() =>
  customUrl.value && !failed.value
    ? customUrl.value
    : getDefaultAvatarUrl(name.value)
);

function handleError(event: Event) {
  const image = event.currentTarget;
  if (
    image instanceof HTMLImageElement &&
    image.getAttribute("src") === customUrl.value
  ) {
    failed.value = true;
  }
}
</script>
