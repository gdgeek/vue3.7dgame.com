<script setup lang="ts">
import { computed, ref } from "vue";
import { useElementSize } from "@vueuse/core";
import { ElSkeleton, ElSkeletonItem } from "element-plus";

const props = withDefaults(
  defineProps<{
    mode: "grid" | "list" | "table";
    cardWidth?: number;
    gutter?: number;
    breakpoints?: Record<number, { rowPerView: number }>;
  }>(),
  { cardWidth: 208, gutter: 16 }
);

// Match the waterfall's inclusive breakpoints, including those supplied by
// pickers. Measure a sibling so changing the grid height when we set columns
// cannot trigger a second ResizeObserver notification in the same frame.
const widthProbe = ref<HTMLElement>();
const { width } = useElementSize(widthProbe);
const columns = computed(() => {
  const threshold = Object.keys(props.breakpoints ?? {})
    .map(Number)
    .sort((a, b) => a - b)
    .find((size) => width.value <= size);
  const fitted = Math.floor(
    (width.value + props.gutter) / (props.cardWidth + props.gutter)
  );
  const count =
    threshold === undefined
      ? fitted
      : (props.breakpoints?.[threshold]?.rowPerView ?? fitted);
  return Math.max(1, Math.min(8, count));
});
</script>

<template>
  <ElSkeleton
    v-bind="{ 'aria-hidden': 'true' }"
    class="workspace-skeleton collection-skeleton"
    :class="'collection-skeleton--' + mode"
  >
    <template #template>
      <div v-if="mode === 'grid'" ref="widthProbe"></div>
      <div
        v-if="mode === 'grid'"
        class="placeholder-grid"
        :style="{
          gridTemplateColumns: 'repeat(' + columns + ', minmax(0, 1fr))',
          gap: gutter + 'px',
        }"
      >
        <div v-for="n in columns * 2" :key="n" class="placeholder-card">
          <ElSkeletonItem variant="rect" class="cover"></ElSkeletonItem>
          <div class="caption">
            <ElSkeletonItem class="name"></ElSkeletonItem>
            <ElSkeletonItem class="metadata"></ElSkeletonItem>
          </div>
        </div>
      </div>
      <div v-else class="placeholder-list">
        <div v-for="n in 7" :key="n" class="placeholder-row">
          <ElSkeletonItem v-if="mode === 'list'" class="thumb"></ElSkeletonItem>
          <ElSkeletonItem class="name"></ElSkeletonItem>
          <ElSkeletonItem class="size"></ElSkeletonItem>
          <ElSkeletonItem class="date"></ElSkeletonItem>
          <ElSkeletonItem class="action"></ElSkeletonItem>
        </div>
      </div>
    </template>
  </ElSkeleton>
</template>

<style scoped lang="scss">
.collection-skeleton {
  container: collection-preview / inline-size;
  max-height: min(85dvh, 870px);
  overflow: hidden;
}

.placeholder-grid {
  display: grid;
}

.placeholder-card,
.placeholder-list {
  overflow: hidden;
  background: var(--bg-card);
  border: var(--border-width, 1px) solid var(--border-color);
  border-radius: var(--radius-md, 12px);
}

.placeholder-card {
  .cover {
    width: 100%;
    height: auto;
    aspect-ratio: var(--placeholder-cover-ratio, 1);
    background: var(--skeleton-soft);
    border-radius: 0;
  }

  .caption {
    display: grid;
    gap: 10px;
    align-content: start;
    min-height: var(--placeholder-caption-height, 0);
    padding: 14px;
    border-top: 1px solid var(--border-color);
  }

  .name {
    width: 70%;
    height: 12px;
  }

  .metadata {
    width: 42%;
    height: 10px;
    background: var(--skeleton-soft);
  }

  &:nth-child(3n + 2) .name {
    width: 48%;
  }

  &:nth-child(3n) .name {
    width: 82%;
  }
}

.placeholder-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 18% 18% 8%;
  gap: 16px;
  align-items: center;
  min-height: 54px;
  padding: 0 24px;
  border-bottom: 1px solid var(--border-color);

  .el-skeleton__item {
    height: 11px;
  }

  .name {
    width: min(70%, 196px);
  }

  &:nth-child(even) .name {
    width: min(52%, 136px);
  }

  &:nth-child(3n) .name {
    width: min(84%, 252px);
  }

  .size {
    width: min(64%, 68px);
  }

  .date {
    width: min(86%, 94px);
  }

  .action {
    justify-self: end;
    width: min(100%, 34px);
  }

  &:last-child {
    border: 0;
  }
}

.collection-skeleton--list .placeholder-row {
  grid-template-columns: 52px minmax(0, 1fr) 12% 16% 5%;
  min-height: 77px;
  padding-inline-start: 64px;

  .thumb {
    width: 52px;
    height: 52px;
    background: var(--skeleton-soft);
  }
}

.placeholder-list .placeholder-row:first-child {
  min-height: 46px;
  background: var(--skeleton-soft);

  .thumb {
    visibility: hidden;
  }

  .name {
    width: 58px;
  }
}

@container collection-preview (width <= 640px) {
  .placeholder-list .placeholder-row {
    grid-template-columns: minmax(0, 1fr) 26% 8%;
    gap: 10px;
    padding: 0 12px;

    .size {
      display: none;
    }
  }

  .collection-skeleton--list .placeholder-row {
    grid-template-rows: repeat(2, 16px);
    grid-template-columns: 44px minmax(0, 1fr) 24px;
    gap: 4px 12px;
    align-content: center;
    min-height: 88px;
    padding-left: 48px;

    &:first-child {
      display: none;
    }

    .thumb,
    .action {
      grid-row: 1 / -1;
    }

    .thumb {
      width: 44px;
      height: 44px;
    }

    .date {
      grid-column: 2;
      height: 9px;
      background: var(--skeleton-soft);
    }

    .action {
      grid-column: 3;
    }
  }
}
</style>
