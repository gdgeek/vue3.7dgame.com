import type { AxiosResponse } from "axios";
import {
  createAuthoringObject,
  getAuthoringCreation,
} from "@/api/v1/authoring-create";
import { getMeta, getMetas, putMetaCode } from "@/api/v1/meta";
import { getResources } from "@/api/v1/resources";
import { getOrganizationVerses, getPublic, getVerses } from "@/api/v1/verse";
import { validOperationId } from "@/api/v1/write-contract";
import environment from "@/environment";
import { getItemCoverUrl, type CoverKind } from "@/utils/itemCover";

const PAGE_SIZE = 24;
const resourceTypes = new Map([
  ["models", "polygen"],
  ["images", "picture"],
  ["videos", "video"],
  ["audio", "audio"],
  ["voxels", "voxel"],
  ["particles", "particle"],
]);

type CardData = {
  id: number;
  name?: string;
  title?: string;
  description?: string | null;
  image?: { url?: string } | null;
  updated_at?: string;
  created_at?: string;
  editable?: boolean;
};

export class StudioDataError extends Error {
  constructor(
    message: string,
    readonly code?: "unauthenticated" | "unknown_write"
  ) {
    super(message);
  }
}

const sceneUrl = (id: number, scope?: string) =>
  `/verse/scene?id=${id}${scope ? `&scope=${scope}` : ""}`;
const entityUrl = (id: number) => `/meta/scene?id=${id}`;

function coverUrl(url?: string) {
  if (!url?.trim()) return undefined;
  try {
    const parsed = new URL(url, window.location.origin);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      if (window.location.protocol === "https:") parsed.protocol = "https:";
      return parsed.href;
    }
  } catch {
    return undefined;
  }
}

function card(
  item: CardData,
  href: string,
  kind?: CoverKind,
  editable?: boolean
) {
  return {
    id: item.id,
    title: item.title || item.name || "未命名",
    description: item.description || undefined,
    // Keep untrusted URLs out of the local SVG fallback.
    image:
      coverUrl(item.image?.url) ??
      (kind && getItemCoverUrl({ id: item.id }, kind)),
    updatedAt: item.updated_at || item.created_at,
    href,
    editable,
  };
}

function positiveNumber(value: unknown, fallback: number) {
  if (typeof value !== "string" && typeof value !== "number") return fallback;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : fallback;
}

function listPage(
  result: Pick<AxiosResponse<CardData[]>, "data" | "headers">,
  page: number,
  toCard: (item: CardData) => ReturnType<typeof card>
) {
  return {
    items: result.data.map(toCard),
    page: positiveNumber(result.headers["x-pagination-current-page"], page),
    totalPages: positiveNumber(result.headers["x-pagination-page-count"], 1),
  };
}

export async function listStudioItems(
  payload: Record<string, unknown>,
  access: { organizationScenes: boolean; voxels: boolean }
) {
  const { collection } = payload;
  const search =
    typeof payload.search === "string"
      ? payload.search.trim().slice(0, 155)
      : "";
  const page = positiveNumber(payload.page, 1);
  if (collection === "entities") {
    const response = await getMetas(
      "-updated_at",
      search,
      page,
      "image",
      "id,title,created_at,updated_at,image,editable",
      PAGE_SIZE
    );
    return listPage(response, page, (item) =>
      card(item, entityUrl(item.id), "entity", item.editable)
    );
  }
  if (
    collection === "scenes" ||
    collection === "examples" ||
    collection === "organization"
  ) {
    if (collection === "organization" && !access.organizationScenes) {
      throw new StudioDataError("当前账号无法查看组织场景。");
    }
    const loader =
      collection === "organization"
        ? getOrganizationVerses
        : collection === "examples"
          ? getPublic
          : getVerses;
    const response = await loader({
      sort: "-updated_at",
      search,
      page,
      perPage: PAGE_SIZE,
      expand: "image,author",
    });
    return listPage(response, page, (item) =>
      card(
        item,
        sceneUrl(
          item.id,
          collection === "organization" ? "organization" : undefined
        ),
        "scene",
        collection !== "organization" && item.editable === true
      )
    );
  }
  const resource =
    typeof collection === "string" ? resourceTypes.get(collection) : undefined;
  if (!resource || (resource === "voxel" && !access.voxels)) {
    throw new StudioDataError("当前站点未开放此类素材。");
  }
  const response = await getResources(
    resource,
    "-updated_at",
    search,
    page,
    "image,author",
    PAGE_SIZE
  );
  return listPage(response, page, (item) =>
    card(
      item,
      `/resource/${resource}/view?id=${item.id}`,
      resource === "audio" ? "audio" : undefined
    )
  );
}

async function createWithReceipt(
  kind: "scene" | "entity",
  operationId: unknown,
  data: Record<string, unknown>,
  assertCurrentSession: () => void
) {
  if (!validOperationId(operationId))
    throw new StudioDataError("操作标识无效。");
  assertCurrentSession();
  try {
    return await createAuthoringObject(kind, operationId, {
      ...data,
      uuid: operationId,
    });
  } catch (error) {
    assertCurrentSession();
    const status = (error as { response?: { status?: number } })?.response
      ?.status;
    if (status && status >= 400 && status < 500 && status !== 408) throw error;
    try {
      return await getAuthoringCreation(kind, operationId);
    } catch {
      throw new StudioDataError(
        "尚未取得创建回执。请刷新列表核对结果后再操作。",
        "unknown_write"
      );
    }
  }
}

export async function createStudioItem(
  payload: Record<string, unknown>,
  assertCurrentSession: () => void
) {
  const { kind, operationId } = payload;
  const title = typeof payload.title === "string" ? payload.title.trim() : "";
  const description =
    typeof payload.description === "string" ? payload.description.trim() : "";
  if (kind !== "scene" && kind !== "entity")
    throw new StudioDataError("作品类型无效。");
  if (!title || title.length > 120 || description.length > 1000)
    throw new StudioDataError("请输入有效的名称和简介。");
  const data =
    kind === "scene"
      ? { name: title, description, version: environment.version }
      : { title, info: description };
  const result = await createWithReceipt(
    kind,
    operationId,
    data,
    assertCurrentSession
  );
  return card(
    { id: result.id, title, description },
    kind === "scene" ? sceneUrl(result.id) : entityUrl(result.id),
    kind,
    true
  );
}

export async function copyStudioEntity(
  payload: Record<string, unknown>,
  assertCurrentSession: () => void
) {
  const id = positiveNumber(payload.id, 0);
  const { operationId, scriptOperationId } = payload;
  if (
    !id ||
    !validOperationId(operationId) ||
    !validOperationId(scriptOperationId) ||
    operationId.toLowerCase() === scriptOperationId.toLowerCase()
  )
    throw new StudioDataError("实体或操作标识无效。");
  const { data } = await getMeta(id, { expand: "image,metaCode" });
  const title = `${(data.title || data.name || "未命名").slice(0, 110)} 副本`;
  const copy = await createWithReceipt(
    "entity",
    operationId,
    {
      title,
      image_id: data.image_id,
      data: data.data,
      info: data.info,
      events: data.events,
      prefab: data.prefab,
    },
    assertCurrentSession
  );
  let warning: string | undefined;
  if (data.metaCode) {
    assertCurrentSession();
    try {
      await putMetaCode(copy.id, data.metaCode, {
        operationId: scriptOperationId,
        expectedRevision: copy.serverRevision,
      });
    } catch {
      warning = "实体副本已创建。请在编辑器中检查脚本的保存状态。";
    }
  }
  return {
    ...card(
      { id: copy.id, title, image: data.image },
      entityUrl(copy.id),
      "entity",
      true
    ),
    warning,
  };
}
