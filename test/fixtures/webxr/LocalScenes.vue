<template>
  <main>
    <header>
      <small>XRUGC &nbsp;/&nbsp; WEBXR</small>
      <h1>本地场景测试</h1>
      <p>
        选择场景开始预览。鼠标拖动空白处旋转视角，滚轮缩放。关闭预览可切换场景。
      </p>
    </header>
    <div class="summary">
      <strong>{{ items.length }} 个场景</strong><span>素材按文件指纹匹配</span>
    </div>
    <div class="list">
      <button
        v-for="item in items"
        :key="item.id"
        :disabled="busy !== null"
        @click="openScene(item)"
      >
        <span class="index">{{ String(item.id).padStart(2, "0") }}</span>
        <strong>{{ item.name }}</strong>
        <span :class="{ missing: item.missing.length }"
          >{{ item.total - item.missing.length }} / {{ item.total }} 份素材{{
            item.missing.length ? " · 缺 " + item.missing.length + " 份" : ""
          }}</span
        >
        <b>{{ busy === item.id ? "载入中…" : "预览 →" }}</b>
      </button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="!items.length" role="status">正在读取本地场景…</p>
    <footer>
      基础测试 <a href="./index.html">脚本与事件</a
      ><a href="./index.html?motion">拖动与磁吸</a>
    </footer>
  </main>
  <WebXRPreviewDialog
    v-if="payload"
    :payload="payload"
    :schools="schools"
    @close="closeScene"
  ></WebXRPreviewDialog>
</template>
<script setup lang="ts">
import { onMounted, ref, shallowRef } from "vue";
import WebXRPreviewDialog from "@/components/WebXRPreviewDialog.vue";
import {
  normalizeUnityPreviewData,
  normalizeUnityPreviewMetas,
  type UnityPreviewPayload,
} from "@/utils/unityPreviewPayload";
import { normalizeUnityPreviewVerseLua } from "@/utils/unityPreviewLua";

type Entry = { id: number; name: string; total: number; missing: string[] };
type LocalScene = {
  schools?: string[];
  verse: UnityPreviewPayload["scene"] & {
    verseCode?: { lua?: string; blockly?: unknown };
  };
  metas: UnityPreviewPayload["metas"];
  resources: {
    id: number | string;
    type: string;
    info: unknown;
    md5: string;
  }[];
};
const items = ref<Entry[]>([]);
const payload = shallowRef<UnityPreviewPayload>();
const schools = shallowRef<ReadonlyMap<string, Blob>>();
const busy = ref<number | null>(null);
const error = ref("");

async function get(path: string) {
  const response = await fetch("/__webxr_local/" + path, {
    headers: { "X-WebXR-Local": "1" },
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok)
    throw Error("无法载入本地场景或素材。请重新启动 webxr:local。");
  return response;
}
function closeScene() {
  payload.value = undefined;
  schools.value = undefined;
  history.replaceState(null, "", location.pathname);
}
async function openScene(item: Entry) {
  if (busy.value !== null) return;
  busy.value = item.id;
  error.value = "";
  try {
    const {
      verse,
      metas,
      resources,
      schools: keys = [],
    }: LocalScene = await (await get("scene/" + item.id)).json();
    const missing = new Set(item.missing.map(String));
    const required = resources.filter(
      (r) => missing.has(String(r.id)) && r.type.toLowerCase() !== "audio"
    );
    if (required.length)
      throw Error(
        "缺少必要素材，资源编号 " + required.map((r) => r.id).join("、")
      );
    const files = new Map<string, Promise<Blob>>();
    const resolved = await Promise.all(
      resources.map(async (r) => {
        if (missing.has(String(r.id))) return { ...r, file: { missing: true } };
        if (!/^[a-f0-9]{32}$/i.test(r.md5))
          throw Error("素材指纹无效 #" + r.id);
        const key = r.md5.toLowerCase();
        if (!files.has(key))
          files.set(
            key,
            get("asset/" + key).then((response) => response.blob())
          );
        return { ...r, file: { blob: await files.get(key) } };
      })
    );
    schools.value = new Map(
      await Promise.all(
        keys.map(
          async (name) =>
            [
              name,
              await (await get("school/" + encodeURIComponent(name))).blob(),
            ] as const
        )
      )
    );
    payload.value = {
      protocolVersion: 1,
      sceneType: "verse",
      source: "xrugc-local",
      scene: {
        id: verse.id,
        uuid: verse.uuid,
        name: verse.name,
        description: "",
        data: normalizeUnityPreviewData(verse.data),
      },
      metas: normalizeUnityPreviewMetas(metas),
      resources: resolved,
      script: {
        blockly: verse.verseCode?.blockly ?? null,
        lua: normalizeUnityPreviewVerseLua(verse.verseCode?.lua),
        javascript: "",
        metasJavaScript: "",
      },
    };
    history.replaceState(null, "", "?scene=" + item.id);
  } catch (e) {
    error.value = e instanceof Error ? e.message : "未能读取场景";
  } finally {
    busy.value = null;
  }
}
onMounted(async () => {
  try {
    items.value = await (await get("list")).json();
    if (!items.value.length) throw Error("目录内没有场景。");
    const id = new URLSearchParams(location.search).get("scene");
    const item = items.value.find((s) => String(s.id) === id);
    if (item) await openScene(item);
  } catch {
    error.value = "没有可用的本地场景。请从 webxr:local 启动页进入。";
  }
});
</script>
<style scoped>
:global(body) {
  margin: 0;
  font:
    15px/1.6 system-ui,
    sans-serif;
  color: #f1f4f9;
  background: #0e1520;
}

main {
  max-width: 900px;
  padding: 0 24px;
  margin: clamp(36px, 9vh, 120px) auto;
}

small,
.index {
  font:
    600 13px/1.6 ui-monospace,
    monospace;
  color: #70dece;
  letter-spacing: 1px;
}

h1 {
  margin: 8px 0;
  font-size: clamp(28px, 4vw, 40px);
}

p {
  margin: 0;
  color: #b2c1d5;
}

.summary,
footer {
  display: flex;
  gap: 20px;
  align-items: center;
  font-size: 14px;
  color: #aabbd1;
}

.summary {
  justify-content: space-between;
  margin: 40px 0 12px;
}

.list {
  overflow: hidden;
  border: 1px solid #354253;
  border-radius: 14px;
}

button {
  display: grid;
  grid-template-columns: 3ch minmax(0, 1fr) auto 94px;
  gap: 16px;
  align-items: center;
  width: 100%;
  padding: 20px 24px;
  font: inherit;
  color: #b6c3d6;
  text-align: left;
  cursor: pointer;
  background: #172231;
  border: 0;
}

button + button {
  border-top: 1px solid #303d50;
}

button:hover:enabled,
button:focus-visible {
  background: #22344a;
}

button:disabled {
  cursor: progress;
}

strong {
  font-size: 16px;
  color: #f3f6fb;
  overflow-wrap: anywhere;
}

b,
a {
  color: #89dcff;
}

b {
  text-align: right;
}

footer,
[role] {
  margin-top: 24px;
}

[role="alert"],
.missing {
  color: #ffc478;
}

@media (width <= 650px) {
  button {
    grid-template-columns: 3ch minmax(0, 1fr) auto;
    gap: 4px 10px;
    padding: 14px;
  }

  button span:not(.index) {
    grid-row: 2;
    grid-column: 2;
    font-size: 13px;
  }

  b {
    grid-row: 1/3;
    grid-column: 3;
  }

  footer {
    gap: 12px;
  }
}
</style>
