<template>
  <span
    v-if="name === 'standard'"
    class="theme-preview-mini standard"
    aria-hidden="true"
  ></span>
  <img
    v-else
    class="theme-preview-mini"
    :src="`/media/themes/${name}-small.webp`"
    alt=""
  />
</template>

<script setup lang="ts">
defineProps<{ name: string }>();
</script>

<style scoped lang="scss">
.theme-preview-mini {
  position: relative;
  display: flex;
  flex-shrink: 0;
  width: 40px;
  height: 28px;
  overflow: hidden;
  object-fit: cover;
  object-position: 73% center;
  border: 1px solid var(--border-color);
  border-radius: 6px;

  &.standard {
    background: linear-gradient(90deg, #f3f3f3 30%, #fff 30%);
    border-color: #d9d9d9;

    &::after {
      position: absolute;
      top: 10px;
      left: 17px;
      width: 16px;
      height: 5px;
      content: "";
      background: #202020;
      border-radius: 3px;
    }
  }
}
</style>
