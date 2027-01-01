<template>
  <el-dialog
    v-model="dialogVisible"
    append-to-body
    :show-close="!submitting"
    :close-on-press-escape="!submitting"
    :close-on-click-modal="!submitting && closeOnClickModal"
    width="min(680px, calc(100vw - 32px))"
  >
    <template #header>
      {{ dialogTitle }}
    </template>
    <el-form
      ref="formRef"
      :rules="rules"
      :model="item"
      label-width="auto"
      :disabled="submitting"
      v-bind="{ onSubmit: preventSubmit }"
    >
      <el-form-item :label="$t('verse.page.form.picture')">
        <ImageSelector
          :item-id="item.id"
          :image-url="getItemCoverUrl(item, 'scene')"
          @image-selected="handleImageSelected"
          @image-upload-success="handleImageSelected"
        ></ImageSelector>
      </el-form-item>
      <el-form-item prop="name" :label="$t('verse.page.form.name')">
        <el-input v-model="item.name" @keydown.enter="submitName"></el-input>
      </el-form-item>

      <el-form-item :label="$t('verse.page.form.description')">
        <el-input v-model="item.description" type="textarea"></el-input>
      </el-form-item>
    </el-form>

    <template #footer>
      <span class="dialog-footer">
        <el-button :disabled="submitting" @click="dialogVisible = false">{{
          $t("verse.page.form.cancel")
        }}</el-button>
        <el-button type="primary" :loading="submitting" @click="submitForm">
          {{ dialogSubmit }}
        </el-button>
      </span>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { VerseData } from "@/api/v1/verse";
import { FormInstance, ElMessage } from "element-plus";
import { ref, computed, defineAsyncComponent } from "vue";
import { useI18n } from "vue-i18n";
import { formatSceneName } from "@/utils/sceneName";
import { getItemCoverUrl } from "@/utils/itemCover";

const ImageSelector = defineAsyncComponent(
  async () => (await import("@/components/MrPP/ImageSelector.vue")).default
);

const { t } = useI18n();
const props = defineProps({
  submitting: Boolean,
  dialogTitle: String,
  dialogSubmit: String,
  closeOnClickModal: {
    type: Boolean,
    default: false,
  },
});

const dialogTitle = computed(
  () => props.dialogTitle || t("verse.page.form.dialogTitle")
);
const dialogSubmit = computed(
  () => props.dialogSubmit || t("verse.page.form.dialogSubmit")
);

const emit = defineEmits(["submit"]);

const dialogVisible = ref(false);
const imageId = ref<number | null>(null);

interface SceneDraft {
  id?: number;
  name: string;
  description: string;
  image?: { id: number; url: string };
}
const item = ref<SceneDraft>({ name: "", description: "" });
const preventSubmit = (event: Event) => event.preventDefault();

const rules = computed(() => ({
  name: [
    {
      required: true,
      message: t("verse.page.form.rules.message1"),
      trigger: "blur",
    },
    {
      min: 3,
      max: 64,
      message: t("verse.page.form.rules.message2"),
      trigger: "blur",
    },
  ],
}));

const formRef = ref<FormInstance>();

const generateDefaultName = () =>
  formatSceneName(t("verse.create.defaultName"));

const submitName = (event: KeyboardEvent) => {
  if (event.isComposing) return;
  event.preventDefault();
  submitForm();
};

const submitForm = () => {
  if (!dialogVisible.value || props.submitting) return;
  const draft = item.value;
  formRef.value?.validate((valid: boolean) => {
    if (!dialogVisible.value || props.submitting || draft !== item.value)
      return;
    if (valid) {
      emit("submit", item.value, imageId.value);
    } else {
      ElMessage.error(t("verse.page.form.error"));
    }
  });
};

const show = (selected: VerseData | null = null) => {
  // 只复制可编辑字段，避免对场景树建立深层响应式代理或修改列表原值。
  item.value = selected
    ? {
        id: selected.id,
        name: selected.name,
        description: selected.description ?? "",
        image: selected.image
          ? { id: selected.image.id, url: selected.image.url }
          : undefined,
      }
    : { name: generateDefaultName(), description: "" };
  imageId.value = null;
  dialogVisible.value = true;
};

const hide = () => {
  dialogVisible.value = false;
};

const handleImageSelected = (data: {
  imageId: number;
  itemId: number | null;
  imageUrl?: string;
}) => {
  imageId.value = data.imageId;
  if (data.imageUrl)
    item.value.image = { id: data.imageId, url: data.imageUrl };
};

defineExpose({
  show,
  hide,
});
</script>
