<template>
  <div class="point-fields">
    <div class="field-grid">
      <el-form-item :label="t('pointName')" required>
        <el-input v-model="point.name" :maxlength="120"></el-input>
      </el-form-item>
      <el-form-item :label="t('scene')" required>
        <SpaceSceneSelect v-model="point.verseId"></SpaceSceneSelect>
      </el-form-item>
    </div>
    <el-form-item :label="t('trigger')" required>
      <el-select
        :model-value="point.trigger.type"
        @update:model-value="point.trigger = newTrigger($event)"
      >
        <el-option
          v-for="type in triggerTypes"
          :key="type"
          :label="t(`triggerType.${type}`)"
          :value="type"
        ></el-option>
      </el-select>
    </el-form-item>
    <div v-if="point.trigger.type === 'slam'" class="field-grid">
      <el-form-item :label="t('regionId')" required>
        <el-input v-model="point.trigger.regionId" :maxlength="120"></el-input>
      </el-form-item>
      <el-form-item :label="t('pointId')" required>
        <el-input v-model="point.trigger.pointId" :maxlength="120"></el-input>
      </el-form-item>
    </div>
    <el-form-item
      v-else-if="point.trigger.type === 'image'"
      :label="t('imageName')"
      required
    >
      <el-input v-model="point.trigger.imageName" :maxlength="120"></el-input>
    </el-form-item>
    <template v-else>
      <div class="field-grid">
        <el-form-item :label="t('phrase')" required>
          <el-input v-model="point.trigger.phrase" :maxlength="64"></el-input>
        </el-form-item>
        <el-form-item :label="t('pinyin')" required>
          <el-input v-model="point.trigger.pinyin" :maxlength="160"></el-input>
        </el-form-item>
      </div>
      <p class="field-hint">{{ t("voiceHint") }}</p>
    </template>
    <div class="field-grid">
      <SpaceVectorField
        v-model="point.placement.position"
        :label="t('position')"
      ></SpaceVectorField>
      <SpaceVectorField
        v-model="point.placement.eulerAngles"
        :label="t('rotation')"
      ></SpaceVectorField>
    </div>
    <el-form-item :label="t('exit')" required>
      <el-select
        :model-value="point.exit.type"
        @update:model-value="point.exit = newExit($event)"
      >
        <el-option :label="t('exitOnSwitch')" value="next-trigger"></el-option>
        <el-option :label="t('exitOnLeave')" value="leave-area"></el-option>
      </el-select>
    </el-form-item>
    <template v-if="point.exit.type === 'leave-area'">
      <div class="field-grid">
        <SpaceVectorField
          v-model="point.exit.center"
          :label="t('areaCenter')"
        ></SpaceVectorField>
        <SpaceVectorField
          v-model="point.exit.size"
          :label="t('areaSize')"
          :minimum="0"
        ></SpaceVectorField>
      </div>
      <el-form-item :label="t('delay')">
        <el-input-number
          v-model="point.exit.delaySeconds"
          :min="0"
          :max="600"
        ></el-input-number>
      </el-form-item>
    </template>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from "vue-i18n";
import SpaceSceneSelect from "./SpaceSceneSelect.vue";
import SpaceVectorField from "./SpaceVectorField.vue";
import { spaceFallback, spaceMessages } from "./messages";
import { newExit, newTrigger, type SpacePointDraft } from "./useSpaceEditor";

const point = defineModel<SpacePointDraft>({ required: true });
const { t } = useI18n({
  useScope: "local",
  messages: spaceMessages,
  fallbackLocale: spaceFallback,
});
const triggerTypes = ["slam", "image", "voice"] as const;
</script>

<style scoped>
.field-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 16px;
}

.field-hint {
  margin: -6px 0 16px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

@media (max-width: 850px) {
  .field-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
