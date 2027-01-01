<template>
  <div>
    <el-dialog
      v-model="dialogVisible"
      width="95%"
      :show-close="false"
      @close="cancel"
    >
      <template #header>
        {{ $t("verse.view.prefabDialog.knight.title") }}
      </template>
      <template #footer>
        <vue-form
          v-model="formData"
          :schema="schema"
          :form-footer="formFooter"
          @submit="handlerSubmit"
          @cancel="handlerCancel"
          @change="handlerChange"
        ></vue-form>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import VueForm from "@lljj/vue3-form-element";

const formData = ref({});
const schema = ref<Schema>();
const dialogVisible = ref(false);
const { t } = useI18n();
let callback: ((data: Record<string, unknown>) => void | Promise<void>) | null =
  null;

interface SchemaProperty {
  type: string;
  title: string;
  default?: unknown;
  value?: unknown;
  "ui:hidden"?: string;
  "ui:options"?: {
    placeholder?: string;
    type?: string;
    rows?: number;
  };
  minLength?: number;
}
/*
{"type":"object","required":["type","style"],"properties":{"type":{"type":"string","title":"类型","default":"candy","value":"candy","ui:hidden":"true"},"uuid":{"type":"string","title":"唯一id","default":"fadb7153-92ab-01b8-d186-95be849bef5f"}}}

{"type":"object","required":["type","name"],"properties":{"type":{"type":"string","title":"类型","default":"star","value":"star","ui:hidden":"true"},"name":{"type":"string","title":"物品名称","default":"normal"}}}

*/

interface Schema {
  type: string;
  required?: string[];
  properties: Record<string, SchemaProperty>;
}

interface FormData {
  [key: string]: unknown;
}

const formFooter = computed(() => ({
  okBtn: t("verse.view.prefabDialog.knight.save"),
  cancelBtn: t("verse.view.prefabDialog.knight.cancel"),
}));

const submitting = ref(false);
const handlerSubmit = async () => {
  if (submitting.value) return;
  submitting.value = true;
  try {
    await callback?.(JSON.parse(JSON.stringify(formData.value)));
    dialogVisible.value = false;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "参数更新失败");
  } finally {
    submitting.value = false;
  }
};

const handlerCancel = () => {
  dialogVisible.value = false;
  ElMessage.warning(t("verse.view.prefabDialog.knight.warn"));
};

const handlerChange = ({
  oldValue: _oldValue,
  newValue: _newValue,
}: {
  oldValue: unknown;
  newValue: unknown;
}) => {
  // 可以根据需要处理数据变化
};

const open = ({
  schema: newSchema,
  callback: newCallback,
  data,
}: {
  schema: Schema;
  callback: (data: Record<string, unknown>) => void | Promise<void>;
  data: FormData;
}) => {
  schema.value = newSchema;
  /*
  if (currentLocale === "en") {
    newSchema.properties.name.title = "Item Name";
  } else if (currentLocale === "ja") {
    newSchema.properties.name.title = "アイテム名";
  } else {
    newSchema.properties.name.title = "物品名称";
  }
*/
  callback = newCallback;
  formData.value = data;
  dialogVisible.value = true;
};

const cancel = () => {
  dialogVisible.value = false;
};

defineExpose({
  open,
});
</script>
