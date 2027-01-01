<template>
  <div class="empty-state">
    <div class="empty-icon" aria-hidden="true">
      <font-awesome-icon :icon="icon"></font-awesome-icon>
    </div>
    <p class="empty-text">{{ text }}</p>
    <p v-if="hint" class="empty-hint">{{ hint }}</p>
    <button
      v-if="actionText"
      type="button"
      class="empty-action"
      @click="$emit('action')"
    >
      {{ actionText }}
    </button>
  </div>
</template>

<script setup lang="ts">
withDefaults(
  defineProps<{
    icon?: string | string[];
    text?: string;
    hint?: string;
    actionText?: string;
  }>(),
  {
    icon: () => ["fas", "folder-open"],
    text: "暂无数据",
    actionText: "",
  }
);

defineEmits<{
  (e: "action"): void;
}>();
</script>

<style scoped lang="scss">
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: clamp(200px, 42dvh, 360px);
  padding: 36px 20px;
  text-align: center;
  overflow-wrap: anywhere;
}

.empty-icon {
  margin-bottom: 16px;

  .svg-inline--fa {
    font-size: 36px;
    font-weight: 300;
    color: var(--text-muted, #94a3b8);
  }
}

.empty-text {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary);
}

.empty-hint {
  max-width: 34em;
  margin: 6px 0 0;
  font-size: 14px;
  line-height: 1.6;
  color: var(--text-secondary, #64748b);
}

.empty-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 38px;
  padding: 6px 16px;
  margin-top: 18px;
  font-size: 14px;
  font-weight: 500;
  color: var(--primary-color, #00baff);
  cursor: pointer;
  background: transparent;
  border: 1px solid var(--border-color);
  border-radius: var(
    --standard-page-max-radius,
    calc(var(--radius-lg, 24px) / 3)
  );
  transition: background-color var(--transition-fast, 0.15s ease);

  &:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 3px;
  }

  &:hover {
    background: var(--primary-light, rgb(0 186 255 / 10%));
  }
}
</style>
