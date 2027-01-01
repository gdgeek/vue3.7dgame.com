<script setup lang="ts">
import { ref, watch } from "vue";
import { Picture } from "@element-plus/icons-vue";

defineOptions({ inheritAttrs: false });
const props = defineProps<{ src?: string | null; alt?: string }>();
const emit = defineEmits<{ load: [event: Event] }>();
const image = ref<HTMLImageElement>();
const state = ref<"pending" | "ready" | "failed">("pending");

watch(
  () => props.src,
  () => {
    state.value = "pending";
  }
);

// The same row can receive a replacement image before its old request ends.
function settle(event: Event) {
  if (event.currentTarget !== image.value || state.value !== "pending") return;
  state.value = event.type === "load" ? "ready" : "failed";
  if (state.value === "ready") emit("load", event);
}
</script>

<template>
  <span v-if="src && state !== 'failed'" class="thumbnail-image">
    <span v-if="state === 'pending'" class="thumbnail-wait" aria-hidden="true">
      <Picture></Picture>
    </span>
    <img
      :key="src"
      ref="image"
      v-bind="$attrs"
      :src="src"
      :alt="alt ?? ''"
      loading="lazy"
      decoding="async"
      :class="state === 'ready' ? 'content-reveal' : 'is-pending'"
      @load="settle"
      @error="settle"
    />
  </span>
  <slot v-else></slot>
</template>

<style scoped lang="scss">
.thumbnail-image {
  display: grid;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  width: 100%;
  height: 100%;

  img,
  .thumbnail-wait {
    grid-area: 1 / 1;
    width: 100%;
    height: 100%;
  }

  img {
    display: block;
    object-fit: contain;
  }

  .is-pending {
    opacity: 0;
  }
}

.thumbnail-wait {
  display: grid;
  place-items: center;
  color: var(--text-muted, #777);
  pointer-events: none;
  background: color-mix(in srgb, currentcolor 5%, transparent);

  svg {
    width: min(24%, 30px);
    opacity: 0.38;
  }
}
</style>
