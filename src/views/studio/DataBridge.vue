<template><div hidden></div></template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted } from "vue";
import { TOKEN_KEY } from "@/enums/CacheEnum";
import authClient from "@/services/auth/authClient";
import {
  copyStudioEntity,
  createStudioItem,
  listStudioItems,
  StudioDataError,
} from "@/services/studio/data";
import { useDomainStore } from "@/store/modules/domain";
import { useUserStore } from "@/store/modules/user";
import { canViewOrganizationScenes } from "@/utils/organizationSceneAccess";

const user = useUserStore();
const domain = useDomainStore();
let sessionGeneration = 0;
let unsubscribe: (() => void) | undefined;

function isStudioParent() {
  if (window.parent === window) return false;
  try {
    return (
      window.parent.location.origin === window.location.origin &&
      window.parent.location.pathname === "/studio/"
    );
  } catch {
    return false;
  }
}

function post(message: Record<string, unknown>) {
  if (isStudioParent())
    window.parent.postMessage(message, window.location.origin);
}

function notifySessionChange() {
  sessionGeneration++;
  post({ type: "xrugc:studio:data-session-changed" });
}

function onStorage(event: StorageEvent) {
  if (event.key === TOKEN_KEY || event.key === null) notifySessionChange();
}

function loginRequired() {
  return new StudioDataError("请登录 XRUGC 后继续。", "unauthenticated");
}

async function session() {
  const token = authClient.getAccessToken();
  if (!token) throw loginRequired();
  const current = await user.getUserInfo().catch(async (error: unknown) => {
    const status = (error as { response?: { status?: number } })?.response
      ?.status;
    if (status !== 401) throw error;
    if (authClient.getAccessToken() !== token) throw loginRequired();
    if (authClient.getRefreshToken()) {
      try {
        await authClient.refresh();
        return await user.getUserInfo();
      } catch (refreshError) {
        const refreshStatus = (
          refreshError as { response?: { status?: number } }
        )?.response?.status;
        if (refreshStatus !== 401 && refreshStatus !== 403) throw refreshError;
      }
    }
    if (authClient.getAccessToken() === token)
      authClient.clearToken("unauthorized");
    throw loginRequired();
  });
  if (!current?.id) throw loginRequired();
  return current;
}

async function run(action: string, payload: Record<string, unknown>) {
  if (!authClient.getAccessToken()) throw loginRequired();
  const generation = sessionGeneration;
  const assertCurrentSession = () => {
    if (
      !isStudioParent() ||
      sessionGeneration !== generation ||
      !authClient.getAccessToken()
    )
      throw loginRequired();
  };
  if (action === "signOut") {
    try {
      await user.logout();
    } finally {
      notifySessionChange();
    }
    return null;
  }
  const current = await session();
  assertCurrentSession();
  const access = {
    organizationScenes: canViewOrganizationScenes(current),
    voxels: false,
  };
  if (
    action === "session" ||
    (action === "list" && payload.collection === "voxels")
  ) {
    await domain.fetchDefaultInfo().catch(() => undefined);
    access.voxels = domain.voxelEnabled;
    assertCurrentSession();
  }
  let value: unknown;
  switch (action) {
    case "session":
      value = {
        id: current.id,
        name:
          current.userData?.nickname || current.userData?.username || "XRUGC",
        ...access,
      };
      break;
    case "list":
      value = await listStudioItems(payload, access);
      break;
    case "create":
      value = await createStudioItem(payload, assertCurrentSession);
      break;
    case "copyEntity":
      value = await copyStudioEntity(payload, assertCurrentSession);
      break;
    default:
      throw new StudioDataError("不支持此工作台操作。");
  }
  assertCurrentSession();
  return value;
}

async function receive(event: MessageEvent) {
  if (
    event.origin !== window.location.origin ||
    event.source !== window.parent ||
    !isStudioParent()
  )
    return;
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "xrugc:studio:data-hello") {
    post({ type: "xrugc:studio:data-ready" });
    return;
  }
  if (
    data.type !== "xrugc:studio:data-request" ||
    typeof data.requestId !== "string" ||
    data.requestId.length > 100 ||
    typeof data.action !== "string"
  )
    return;
  const { requestId, action } = data;
  const payload =
    data.payload && typeof data.payload === "object" ? data.payload : {};
  const reply = { type: "xrugc:studio:data-result", requestId };
  try {
    post({ ...reply, ok: true, value: await run(action, payload) });
  } catch (error) {
    const status = (error as { response?: { status?: number } })?.response
      ?.status;
    const publicError = status === 401 ? loginRequired() : error;
    post({
      ...reply,
      ok: false,
      error:
        publicError instanceof StudioDataError
          ? publicError.message
          : status === 403
            ? "当前账号没有此操作的权限。"
            : "操作失败，请稍后重试。",
      code:
        publicError instanceof StudioDataError ? publicError.code : undefined,
    });
  }
}

onMounted(() => {
  if (!isStudioParent()) return;
  window.addEventListener("message", receive);
  window.addEventListener("storage", onStorage);
  unsubscribe = authClient.onTokenChanged((_token, { reason }) => {
    if (reason !== "refresh") notifySessionChange();
  });
  post({ type: "xrugc:studio:data-ready" });
});

onBeforeUnmount(() => {
  sessionGeneration++;
  unsubscribe?.();
  window.removeEventListener("message", receive);
  window.removeEventListener("storage", onStorage);
});
</script>
