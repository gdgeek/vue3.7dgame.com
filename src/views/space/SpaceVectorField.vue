<template>
  <fieldset class="vector-field">
    <legend>{{ props.label }}</legend>
    <div class="vector-inputs">
      <label v-for="(axis, index) in axes" :key="axis">
        <span>{{ axis }}</span>
        <el-input-number
          v-model="vector[index]"
          :ariaLabel="`${props.label} ${axis}`"
          :controls="false"
          :min="props.minimum"
        ></el-input-number>
      </label>
    </div>
  </fieldset>
</template>

<script setup lang="ts">
import type { SpaceVector } from "@/api/v1/experience-space";

const props = defineProps<{ label: string; minimum?: number }>();
const vector = defineModel<SpaceVector>({ required: true });
const axes = ["X", "Y", "Z"] as const;
</script>

<style scoped>
.vector-field {
  margin: 0 0 16px;
  padding: 0;
  min-width: 0;
  border: 0;
}

.vector-field legend {
  margin-bottom: 6px;
  padding: 0;
  font-size: 14px;
  color: var(--el-text-color-regular);
}

.vector-inputs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.vector-inputs label {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 5px;
  align-items: center;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.vector-inputs :deep(.el-input-number) {
  width: 100%;
}

.vector-inputs :deep(.el-input__wrapper) {
  padding-inline: 8px;
}
</style>
