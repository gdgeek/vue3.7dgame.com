import {
  createApp,
  defineComponent,
  h,
  markRaw,
  onErrorCaptured,
  ref,
} from "vue";
import { createPinia } from "pinia";
import { createMemoryHistory, createRouter } from "vue-router";
import axios, {
  AxiosError,
  type AxiosAdapter,
  type InternalAxiosRequestConfig,
} from "axios";
import ElementPlus from "element-plus";
import { abilitiesPlugin } from "@casl/vue";
import { defineAbility } from "@casl/ability";
import { FontAwesomeIcon } from "@fortawesome/vue-fontawesome";
import { library } from "@fortawesome/fontawesome-svg-core";
import { fas } from "@fortawesome/free-solid-svg-icons";
import request from "@/utils/request";
import { useFileStore } from "@/store/modules/config";
import i18n from "@/lang";
import Picture from "@/views/picture/index.vue";
import Audio from "@/views/audio/index.vue";
import Video from "@/views/video/index.vue";
import Polygen from "@/views/polygen/index.vue";
import MetaList from "@/views/meta/list.vue";
import VerseList from "@/views/meta-verse/index.vue";
import PolygenView from "@/components/PolygenView.vue";
import "element-plus/dist/index.css";
import "element-plus/theme-chalk/display.css";
import "@/styles/index.scss";
import "@/styles/animate.css";
import "uno.css";

// Fixture-only harness: use the actual upgraded page templates and API functions.
// Every request through the API client (and standalone axios) stays in memory.
// Skip authentication interception to avoid reading or refreshing real login data.
request.interceptors.request.clear();
Object.assign(PolygenView, {
  setup: () => () =>
    h("div", { class: "fixture-no-preview" }, "本地回归夹具：不加载 3D 预览"),
});
library.add(fas);
i18n.global.locale.value = "zh-CN";

const logs = ref<string[]>([]);
const errors = ref<string[]>([]);
const requestCount = ref(0);
const writeCount = ref(0);
const slowReads = ref(false);
const failDelete = ref(true);
const resetVersion = ref(0);
const author = { id: 7, nickname: "本地回归用户", username: "fixture" };
const sceneIds = [91, 92];
const labels: Record<string, string> = {
  picture: "图片",
  audio: "音频",
  video: "视频",
  polygen: "模型",
};
// Fixture records cover file, resource and entity response shapes in one adapter.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Item = Record<string, any>;
let resources: Item[] = [];
let metas: Item[] = [];
let files = new Map<number, Item>();
let nextId = 90001;

function log(message: string) {
  logs.value.unshift(
    `${new Date().toLocaleTimeString("zh-CN", { hour12: false })} ${message}`
  );
  logs.value = logs.value.slice(0, 100);
}
function imageData(label: string, color = "#d9ebff") {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="${color}"/><circle cx="500" cy="80" r="46" fill="#90bdef"/><path d="M0 300L180 135L350 300Z" fill="#6a9cdb"/><text x="320" y="325" text-anchor="middle" font-family="sans-serif" font-size="30" fill="#183f70">${label}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
function seed() {
  files = new Map();
  resources = [];
  metas = [];
  nextId = 90001;
  Object.keys(labels).forEach((type, group) => {
    for (let index = 1; index <= 25; index++) {
      const id = (group + 1) * 1000 + index;
      const name = `${labels[type]}${String(index).padStart(2, "0")}${id === 1002 ? "（删除失败）" : "（回归素材）"}`;
      const image = {
        id: id + 10000,
        url: imageData(name),
        filename: `${type}-${index}.svg`,
        size: 2048,
      };
      // Mix audio defaults with uploaded covers in both grid and list views.
      const hasCover = type !== "audio" || index % 6 === 0;
      if (hasCover) files.set(image.id, image);
      resources.push({
        id,
        name,
        type,
        image: hasCover ? image : null,
        image_id: hasCover ? image.id : null,
        author,
        author_id: 7,
        uuid: `fixture-${type}-${index}`,
        editable: true,
        viewable: true,
        created_at: new Date(
          Date.UTC(2026, 9, 17, 12, 0, 60 - index)
        ).toISOString(),
        updated_at: new Date(
          Date.UTC(2026, 9, 17, 12, 0, 60 - index)
        ).toISOString(),
        info: JSON.stringify({
          width: 640,
          height: 360,
          duration: 1,
          size: { x: 1, y: 1, z: 1 },
          faces: 12,
          vertices: 8,
        }),
        file: {
          id: id + 20000,
          filename: `${type}-${index}.${type === "picture" ? "svg" : type === "audio" ? "wav" : type === "video" ? "mp4" : "glb"}`,
          url:
            type === "picture"
              ? image.url
              : type === "audio"
                ? "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAESsAAABAAgAZGF0YQAAAAA="
                : type === "video"
                  ? "data:video/mp4;base64,"
                  : "",
          size: 1024,
        },
      });
    }
  });
  for (let index = 1; index <= 25; index++) {
    const id = 500 + index;
    const image = {
      id: id + 10000,
      url: imageData(`实体${String(index).padStart(2, "0")}`, "#e7e2ff"),
    };
    const hasCover = index > 2;
    if (hasCover) files.set(image.id, image);
    metas.push({
      id,
      title: `实体${String(index).padStart(2, "0")}（关联场景甲）`,
      author,
      author_id: 7,
      image: hasCover ? image : null,
      image_id: hasCover ? image.id : null,
      data: {},
      info: null,
      prefab: 0,
      events: {
        inputs: [{ title: "开始", name: "start", type: "signal" }],
        outputs: [],
      },
      uuid: `fixture-meta-${id}`,
      editable: true,
      viewable: true,
      resourceIds:
        index === 1
          ? resources.map((resource) => resource.id)
          : resources
              .filter((resource) => resource.id % 1000 <= 3)
              .map((resource) => resource.id),
      created_at: new Date(
        Date.UTC(2026, 9, 17, 12, 0, 60 - index)
      ).toISOString(),
      updated_at: new Date(
        Date.UTC(2026, 9, 17, 12, 0, 60 - index)
      ).toISOString(),
      verseMetas: [
        { id, verse_id: 91, meta_id: id },
        ...(index <= 2 ? [{ id: id + 100, verse_id: 92, meta_id: id }] : []),
      ],
    });
  }
}
function getMetaData(item: Item) {
  const { resourceIds, ...data } = item;
  return {
    ...data,
    resources: resources.filter((resource) =>
      resourceIds.includes(resource.id)
    ),
    resource_count: resources.filter((resource) =>
      resourceIds.includes(resource.id)
    ).length,
  };
}
function sceneSummary(id: number) {
  return {
    id,
    name: id === 91 ? "场景甲（25 条每类素材）" : "场景乙（3 条每类素材）",
    image: id === 91 ? null : { id: 10092, url: imageData("场景乙") },
    author,
    public: false,
    created_at: "2026-10-17T12:00:00Z",
    updated_at: "2026-10-17T12:00:00Z",
  };
}
function sceneData(id: number) {
  const selectedMetas =
    id === 91 ? metas : metas.filter((item) => item.id <= 502);
  return {
    ...sceneSummary(id),
    metas: selectedMetas.map((item) => {
      const meta = getMetaData(item);
      if (id === 92)
        meta.resources = meta.resources.filter(
          (resource) => resource.id % 1000 <= 3
        );
      return meta;
    }),
    resources: resources.filter((item) => id === 91 || item.id % 1000 <= 3),
  };
}
function pagination(data: Item[], url: URL) {
  const search =
    url.searchParams.get("ResourceSearch[name]") ||
    url.searchParams.get("MetaSearch[title]") ||
    "";
  let result = data.filter((item) =>
    String(item.name || item.title)
      .toLowerCase()
      .includes(search.toLowerCase())
  );
  const sort = url.searchParams.get("sort") || "-created_at";
  const descending = sort.startsWith("-");
  const field = descending ? sort.slice(1) : sort;
  result = [...result].sort(
    (a, b) =>
      String(a[field] || "").localeCompare(String(b[field] || ""), "zh-CN", {
        numeric: true,
      }) * (descending ? -1 : 1)
  );
  const page = Number(url.searchParams.get("page") || 1);
  const size = Number(
    url.searchParams.get("per-page") || url.searchParams.get("perPage") || 24
  );
  return {
    data: result.slice((page - 1) * size, page * size),
    headers: {
      "x-pagination-current-page": String(page),
      "x-pagination-page-count": String(Math.ceil(result.length / size)),
      "x-pagination-total-count": String(result.length),
      "x-pagination-per-page": String(size),
    },
  };
}
const adapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
  const url = new URL(config.url || "/", "http://fixture.local");
  if (config.params)
    Object.entries(config.params).forEach(([key, value]) =>
      url.searchParams.set(key, String(value))
    );
  const path = url.pathname;
  const method = (config.method || "get").toUpperCase();
  const id = Number(path.split("/").at(-1));
  const payload =
    typeof config.data === "string"
      ? JSON.parse(config.data || "{}")
      : config.data || {};
  requestCount.value++;
  const ticket = requestCount.value;
  // The response shape varies by endpoint, including the synthetic error payload.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let data: any = [];
  let headers: Record<string, string> = {};
  let status = 200;
  if (method === "GET" && path === "/v1/resources") {
    const page = pagination(
      resources.filter(
        (item) =>
          !url.searchParams.get("type") ||
          item.type === url.searchParams.get("type")
      ),
      url
    );
    data = page.data;
    headers = page.headers;
  } else if (method === "GET" && path === "/v1/metas") {
    const page = pagination(metas.map(getMetaData), url);
    data = page.data;
    headers = page.headers;
  } else if (method === "GET" && path === "/v1/verses") {
    data = sceneIds.map(sceneSummary);
    headers = {
      "x-pagination-page-count": "1",
      "x-pagination-current-page": "1",
      "x-pagination-total-count": "2",
    };
  } else if (method === "GET" && /^\/v1\/verses\/\d+$/.test(path)) {
    data = sceneData(id);
  } else if (method === "GET" && /^\/v1\/metas\/\d+$/.test(path)) {
    const item = metas.find((item) => item.id === id);
    data = item ? getMetaData(item) : { message: "实体已被删除" };
    status = item ? 200 : 404;
  } else if (method === "GET" && /^\/v1\/resources\/\d+$/.test(path)) {
    const item = resources.find((item) => item.id === id);
    data = item || { message: "素材已被删除" };
    status = item ? 200 : 404;
  } else if (method === "PUT" && /^\/v1\/(resources|metas)\/\d+$/.test(path)) {
    const item = (path.includes("/metas/") ? metas : resources).find(
      (item) => item.id === id
    );
    if (item) {
      Object.assign(item, payload, { updated_at: new Date().toISOString() });
      if (payload.image_id !== undefined && files.has(payload.image_id))
        item.image = files.get(payload.image_id);
      data = path.includes("/metas/") ? getMetaData(item) : item;
      writeCount.value++;
    } else {
      status = 404;
      data = { message: "目标已删除" };
    }
  } else if (
    method === "DELETE" &&
    /^\/v1\/(resources|metas)\/\d+$/.test(path)
  ) {
    if (id === 1002 && failDelete.value) {
      status = 409;
      data = {
        message:
          "本地预设：图片02删除失败，检查其他成功项已移除、失败项仍保留。",
      };
    } else {
      if (path.includes("/resources/"))
        resources = resources.filter((item) => item.id !== id);
      else metas = metas.filter((item) => item.id !== id);
      writeCount.value++;
      data = {};
    }
  } else if (method === "POST" && path === "/v1/resources") {
    const type = payload.type || "picture";
    const prototype =
      resources.find((item) => item.type === type) || resources[0];
    const uploadedFile = files.get(payload.file_id);
    const item = {
      ...prototype,
      ...payload,
      id: nextId++,
      author,
      file: uploadedFile || prototype?.file,
      image: files.get(payload.image_id) || uploadedFile || prototype?.image,
    };
    resources.push(item);
    data = item;
    writeCount.value++;
  } else if (method === "POST" && path === "/v1/metas") {
    const item = {
      ...metas[0],
      ...payload,
      id: nextId++,
      resourceIds: [],
      verseMetas: [],
    };
    metas.push(item);
    data = getMetaData(item);
    writeCount.value++;
  } else if (method === "POST" && path === "/v1/files") {
    const item = {
      ...payload,
      id: nextId++,
      url: imageData("新封面（本地夹具）", "#d7f5e3"),
    };
    files.set(item.id, item);
    data = item;
    writeCount.value++;
  } else if (method === "HEAD") {
    data = {};
  } else {
    log(`fixture fallback ${method} ${path}：空响应（没有发送网络）`);
    data = method === "GET" ? [] : {};
  }
  // Capture now, then defer: late reads intentionally hold an older snapshot.
  const captured = structuredClone(data);
  const delay =
    slowReads.value &&
    method === "GET" &&
    ((path.includes("/verses/") && id === 91) ||
      (path.includes("/metas/") && id === 501) ||
      (path.includes("/resources/") && id % 1000 === 1))
      ? 1100
      : 60;
  log(`#${ticket} ${method} ${url.pathname}${url.search} → ${delay}ms`);
  await new Promise((resolve) => setTimeout(resolve, delay));
  const response = {
    data: captured,
    status,
    statusText: status === 200 ? "OK" : "Fixture error",
    headers,
    config,
  };
  if (status >= 400) {
    log(`#${ticket} ${method} ${path} 失败 ${status}`);
    throw new AxiosError(
      captured.message || "Fixture request failed",
      "ERR_BAD_RESPONSE",
      config,
      undefined,
      response
    );
  }
  log(
    `#${ticket} ${method} ${path} 完成 ${Array.isArray(captured) ? `${captured.length}条` : ""}`
  );
  return response;
};
request.defaults.adapter = adapter;
axios.defaults.adapter = adapter;
seed();

const pages = [
  { key: "picture", label: "图片", component: markRaw(Picture) },
  { key: "audio", label: "音频", component: markRaw(Audio) },
  { key: "video", label: "视频", component: markRaw(Video) },
  { key: "polygen", label: "模型", component: markRaw(Polygen) },
  { key: "meta", label: "实体", component: markRaw(MetaList) },
  { key: "verse", label: "我的场景", component: markRaw(VerseList) },
];
const selected = ref(
  new URL(location.href).searchParams.get("view") || "picture"
);
const router = createRouter({
  history: createMemoryHistory(),
  routes: [{ path: "/:pathMatch(.*)*", component: { render: () => null } }],
});
await router.push("/resource/picture");
function reset() {
  seed();
  logs.value = [];
  errors.value = [];
  requestCount.value = 0;
  writeCount.value = 0;
  resetVersion.value++;
  log("已重置内存数据；每类25条素材、25个实体、2个场景。");
}
const Harness = defineComponent({
  setup() {
    onErrorCaptured((error) => {
      errors.value.push(String(error));
      return false;
    });
    return () =>
      h("div", [
        h("header", { class: "fixture-shell" }, [
          h("h1", "第一批异步升级 · 本地真实模板回归"),
          h(
            "p",
            "全部 API 使用内存夹具；不访问业务后端。每类素材25条，实体25个；场景甲包含全部，场景乙包含前3条。模型预览在夹具内停用。"
          ),
          h(
            "p",
            "图片02（删除失败）为唯一失败项。建议：选场景甲 → 选择图片01和图片02 → 批量删除，确认成功项消失而失败项保留；最后一页只有第25条可验证删空后回到上一页。"
          ),
          h("nav", { class: "fixture-nav" }, [
            ...pages.map((page) =>
              h(
                "button",
                {
                  class: { active: selected.value === page.key },
                  onClick: async () => {
                    selected.value = page.key;
                    const url = new URL(location.href);
                    url.searchParams.set("view", page.key);
                    history.replaceState({}, "", url);
                    await router.push(
                      page.key === "meta"
                        ? "/meta/list"
                        : page.key === "verse"
                          ? "/verse/index"
                          : `/resource/${page.key}`
                    );
                  },
                },
                page.label
              )
            ),
            h("button", { onClick: reset }, "重置夹具"),
            h("label", [
              h("input", {
                type: "checkbox",
                checked: slowReads.value,
                onChange: (event: Event) => {
                  slowReads.value = (event.target as HTMLInputElement).checked;
                },
              }),
              " 启用乱序延迟（甲/01较慢）",
            ]),
            h("label", [
              h("input", {
                type: "checkbox",
                checked: failDelete.value,
                onChange: (event: Event) => {
                  failDelete.value = (event.target as HTMLInputElement).checked;
                },
              }),
              " 图片02删除失败",
            ]),
          ]),
          h("details", [
            h(
              "summary",
              `请求日志（${requestCount.value} 次 API，${writeCount.value} 次成功写入）`
            ),
            h("pre", logs.value.join("\n") || "等待页面请求…"),
          ]),
          errors.value.length
            ? h("pre", { class: "fixture-error" }, errors.value.join("\n"))
            : null,
        ]),
        h("main", { class: "fixture-main" }, [
          h(
            pages.find((page) => page.key === selected.value)?.component ||
              Picture,
            { key: `${selected.value}-${resetVersion.value}` }
          ),
        ]),
      ]);
  },
});
const app = createApp(Harness);
const pinia = createPinia();
app.use(pinia);
// Native file selection is permitted, but storage checks/uploads stay local too.
Object.assign(useFileStore(pinia).store, {
  fileMD5: async () => `fixture-${nextId++}`,
  publicHandler: async () => ({ bucket: "fixture" }),
  privateHandler: async () => ({ bucket: "fixture" }),
  fileHas: async () => true,
  fileUpload: async (
    _md5: string,
    _extension: string,
    _file: File,
    progress?: (value: number) => void
  ) => {
    progress?.(1);
  },
  fileUrl: () => imageData("本地上传封面", "#d7f5e3"),
});
app.use(router);
app.use(i18n);
app.use(ElementPlus);
app.use(
  abilitiesPlugin,
  defineAbility((can) => can("manage", "all"))
);
app.component("FontAwesomeIcon", FontAwesomeIcon);
app.config.errorHandler = (error) => {
  errors.value.push(String(error));
  console.error(error);
};
window.addEventListener("error", (event) => {
  errors.value.push(event.message);
});
app.mount("#app");
