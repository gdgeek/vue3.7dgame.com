<template>
  <el-dropdown :disabled="busy" trigger="click">
    <el-button :disabled="busy">{{ t("manage") }} ▾</el-button>
    <template #dropdown>
      <el-dropdown-menu>
        <el-dropdown-item :disabled="dirty" @click="emit('download')">{{
          t("download")
        }}</el-dropdown-item>
        <el-dropdown-item @click="device = true">{{
          t("device")
        }}</el-dropdown-item>
        <el-dropdown-item @click="list(1)">{{ t("history") }}</el-dropdown-item>
        <el-dropdown-item :disabled="dirty" @click="emit('copy')">{{
          t("copy")
        }}</el-dropdown-item>
        <el-dropdown-item
          v-if="space.publishedVersion"
          divided
          :disabled="dirty"
          @click="publish({ action: 'unpublish' })"
          >{{ t("unpublish") }}</el-dropdown-item
        >
        <el-dropdown-item v-else divided :disabled="dirty" @click="remove">{{
          t("delete")
        }}</el-dropdown-item>
      </el-dropdown-menu>
    </template>
  </el-dropdown>
  <el-button
    type="primary"
    :disabled="busy || dirty"
    @click="publish({ action: 'publish', revision: space.revision })"
  >
    {{ t(space.publishedVersion ? "republish" : "publish") }}
  </el-button>
  <el-dialog
    v-model="history"
    :title="t('history')"
    width="min(92%, 540px)"
    append-to-body
  >
    <p class="note">{{ t("rollbackHint") }}</p>
    <p v-if="!versions.length">{{ t("noVersions") }}</p>
    <div v-for="item in versions" :key="item.version" class="history-row">
      <div>
        <strong>v{{ item.version }} · {{ item.name }}</strong>
        <div class="note">
          {{ t("count", { count: item.pointCount }) }} ·
          {{ new Date(item.publishedAt).toLocaleString() }}
        </div>
      </div>
      <span v-if="space.publishedVersion === item.version">{{
        t("online")
      }}</span>
      <el-button
        v-else
        :disabled="busy || dirty"
        @click="publish({ action: 'rollback', version: item.version })"
        >{{ t("rollback") }}</el-button
      >
    </div>
    <template v-if="pageCount > 1" #footer>
      <el-button :disabled="busy || page <= 1" @click="list(page - 1)">{{
        t("previous")
      }}</el-button>
      <el-button
        :disabled="busy || page >= pageCount"
        @click="list(page + 1)"
        >{{ t("next") }}</el-button
      >
    </template>
  </el-dialog>
  <el-dialog
    v-model="device"
    :title="t('device') + ' · Space ID ' + space.id"
    width="min(92%,540px)"
    append-to-body
    :close-on-click-modal="false"
    :show-close="!processing"
    :close-on-press-escape="!processing"
    @closed="token = ''"
  >
    <el-form label-position="top" :disabled="processing">
      <el-form-item :label="t('platform')"
        ><el-input v-model="apiBaseUrl" placeholder="https://…/api"></el-input
      ></el-form-item>
      <el-form-item :label="t('programme')"
        ><el-input
          v-model="programmeBaseUrl"
          placeholder="https://…/"
        ></el-input
      ></el-form-item>
      <el-form-item v-if="token" :label="t('credential')">
        <el-input
          :model-value="token"
          type="password"
          show-password
          readonly
          autocomplete="off"
        ></el-input>
      </el-form-item>
      <p class="note">
        {{
          t(
            token
              ? "tokenHint"
              : space.hasCredential
                ? "credentialExists"
                : "credentialMissing"
          )
        }}
      </p>
      <p v-if="!validUrls" class="note">{{ t("invalidUrls") }}</p>
    </el-form>
    <template #footer>
      <div class="credential-actions">
        <el-button
          v-if="space.hasCredential"
          text
          type="danger"
          :disabled="processing"
          @click="credential(true)"
          >{{ t("revoke") }}</el-button
        >
        <el-button
          v-if="!token"
          type="primary"
          :disabled="processing || !validUrls"
          @click="credential(false)"
          >{{ t(space.hasCredential ? "rotate" : "issue") }}</el-button
        >
        <el-button
          v-else
          type="primary"
          :disabled="processing || !validUrls"
          @click="downloadConfig"
          >{{ t("deviceDownload") }}</el-button
        >
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { ElMessage, ElMessageBox } from "element-plus";
import env from "@/environment";
import {
  changeSpacePublication,
  deleteExperienceSpace,
  getSpaceVersions,
  issueSpaceCredential,
  revokeSpaceCredential,
  type ExperienceSpace,
  type PublicationUpdate,
  type SpaceVersion,
} from "@/api/v1/experience-space";
import { downloadJson, errorMessage } from "./spaceFiles";
import { spaceFallback, spaceMessages } from "./messages";

const props = defineProps<{
  space: ExperienceSpace;
  dirty: boolean;
  busy: boolean;
}>();
const processing = defineModel<boolean>("processing", { required: true });
const emit = defineEmits<{
  published: [space: ExperienceSpace];
  deleted: [];
  copy: [];
  download: [];
  credential: [enabled: boolean];
}>();
const { t } = useI18n({
  useScope: "local",
  messages: spaceMessages,
  fallbackLocale: spaceFallback,
});
const history = ref(false);
const device = ref(false);
const versions = ref<SpaceVersion[]>([]);
const page = ref(1);
const pageCount = ref(1);
const pageSize = 10;
const token = ref("");
const apiBaseUrl = ref(
  new URL(env.api || "/", window.location.origin).href.replace(/\/+$/, "")
);
const programmeBaseUrl = ref("");
const validUrls = computed(() =>
  [apiBaseUrl.value, programmeBaseUrl.value].every((value) => {
    try {
      const url = new URL(value.trim());
      return (
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        !url.hash &&
        !url.search
      );
    } catch {
      return false;
    }
  })
);

async function run(task: () => Promise<void>) {
  if (props.busy) return;
  processing.value = true;
  try {
    await task();
  } catch (error) {
    ElMessage.error(errorMessage(error, t("operationFailed")));
  } finally {
    processing.value = false;
  }
}

async function confirm(title: string, details: string) {
  try {
    await ElMessageBox.confirm(details, title, {
      confirmButtonText: title,
      cancelButtonText: t("cancel"),
      type: "warning",
    });
    return true;
  } catch {
    return false;
  }
}

async function publish(update: PublicationUpdate) {
  if (props.dirty) return;
  const title = t(update.action);
  const details = t(update.action + "Confirm", {
    name: props.space.name,
    count: props.space.points.length,
    version:
      update.action === "rollback" ? update.version : props.space.revision,
  });
  if (!(await confirm(title, details))) return;
  await run(async () => {
    const result = await changeSpacePublication(props.space.id, update);
    emit("published", result);
    history.value = false;
    ElMessage.success(
      result.publishedVersion
        ? t("published", { version: result.publishedVersion })
        : t("offline")
    );
  });
}

async function remove() {
  if (
    props.dirty ||
    props.space.publishedVersion ||
    !(await confirm(
      t("delete"),
      t("deleteConfirm", { name: props.space.name })
    ))
  )
    return;
  await run(async () => {
    await deleteExperienceSpace(props.space.id);
    emit("deleted");
  });
}

async function list(target: number) {
  await run(async () => {
    const result = await getSpaceVersions(props.space.id, target, pageSize);
    page.value = target;
    pageCount.value = Math.ceil(result.total / pageSize);
    versions.value = result.items;
    history.value = true;
  });
}

async function credential(revoke: boolean) {
  if (
    props.space.hasCredential &&
    !(await confirm(t(revoke ? "revoke" : "rotate"), t("rotateConfirm")))
  )
    return;
  await run(async () => {
    if (revoke) {
      await revokeSpaceCredential(props.space.id);
      token.value = "";
    } else {
      token.value = await issueSpaceCredential(props.space.id);
    }
    emit("credential", !revoke);
  });
}

function downloadConfig() {
  if (!token.value || !validUrls.value) return;
  downloadJson("space-online.json", {
    spaceId: props.space.id,
    apiBaseUrl: apiBaseUrl.value.trim().replace(/\/+$/, ""),
    programmeBaseUrl: programmeBaseUrl.value.trim().replace(/\/+$/, "") + "/",
    token: token.value,
  });
}
</script>

<style scoped>
.history-row,
.credential-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  overflow-wrap: anywhere;
}

.history-row {
  padding: 12px 0;
  border-top: 1px solid var(--el-border-color-lighter);
}

.note {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.credential-actions {
  justify-content: flex-end;
}
</style>
