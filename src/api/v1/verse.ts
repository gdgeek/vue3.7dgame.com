import { publicationWarning } from "./publication-warning";
import { guardedWrite, type WriteOptions } from "./write-protocol";
import request from "@/utils/request";
import qs from "querystringify";
import { v4 as uuidv4 } from "uuid";
import environment from "@/environment";
import type {
  VerseData,
  VerseCode,
  PostVerseData,
  PutVerseData,
  VersesParams,
  AllVersesParams,
} from "./types/verse";

import type { JsonValue } from "./types/common";
import { ResourceInfo } from "@/api/v1/resources/model";

// Re-export types for consumers that import directly from this module
export type {
  VerseData,
  VerseCode,
  PostVerseData,
  PutVerseData,
  VersesParams,
  AllVersesParams,
} from "./types/verse";

export type meta = {
  id: number;
  data: JsonValue;
  uuid: string;
  events: string;
  title: string;
  prefabs: number;
  type: string;
  script?: string;
  lua?: string;
  js?: string;
  code?:
    | string
    | {
        blockly?: string;
        lua?: string;
        js?: string;
      };
  metaCode?: {
    blockly?: string;
    lua?: string;
    js?: string;
  };
};

export type VerseMetasWithJsCode = {
  id: number;
  metas: meta[];
  name: string;
  description: string;
  uuid: string;
  data: string;
  code: string;
  verseCode?: { lua?: string; js?: string; blockly?: unknown };
  resources: ResourceInfo[];
};

export const postVerse = (data: PostVerseData) => {
  data.version = environment.version;
  data.uuid = data.uuid || uuidv4();
  return request({
    url: `/v1/verses`,
    method: "post",
    data,
  });
};

export const putVerseCode = (
  id: number,
  data: VerseCode,
  write?: WriteOptions
) => {
  if (write)
    return guardedWrite<VerseCode>(
      `/v1/verses/${id}/code`,
      "put",
      data,
      { targetType: "verse", targetId: id },
      "save_code",
      write
    );
  return request<VerseCode>({
    url: `/v1/verses/${id}/code`,
    data,
    method: "put",
  });
};
export const getVerse = (
  id: number,
  expand = "metas,share",
  cl = "lua",
  signal?: AbortSignal,
  options: { skipErrorMessage?: boolean } = {}
) => {
  // Visibility is a Yii extraField: omitting it makes public scenes appear
  // private when a detail panel reloads with its own expansion list.
  const fields = new Set(
    expand
      .split(",")
      .map((field) => field.trim())
      .filter(Boolean)
  );
  fields.add("public");
  return request<VerseData>({
    ...options,
    url: `/v1/verses/${id}${qs.stringify({ expand: [...fields].join(","), cl }, true)}`,
    method: "get",
    signal,
  });
};
/*
export const getVerseMetasWithJsCode = (
  id: number,
  expand = "id,name,description,data,metas,resources,code,uuid,code",
  cl = "js"
) => {
  return request({
    url: `/v1/system/verse${qs.stringify(
      { verse_id: id, expand: expand, cl },
      true
    )}`,
    method: "get",
  });
};*/
export const createVerseQueryParams = ({
  sort,
  search,
  page,
  perPage,
  expand,
  tags,
}: VersesParams): Record<string, unknown> => {
  const query: Record<string, unknown> = {};
  query["expand"] = expand;
  query["sort"] = sort;
  if (search && search !== "") {
    query["VerseSearch[name]"] = search;
  }

  if (page && page > 1) {
    query["page"] = page;
  }
  if (perPage && perPage > 0) {
    query["per-page"] = perPage;
  }
  if (tags && tags.length > 0) {
    query["tags"] = tags;
  }
  return query;
};

export const getPublic = (params: VersesParams, signal?: AbortSignal) => {
  const query = createVerseQueryParams(params);

  //expand = "id,name,description,data,metas,resources,code,uuid,code",
  return request<VerseData[]>({
    url: `/v1/verses/public${qs.stringify(query, true)}`,
    method: "get",
    ...(signal && { signal }),
  });
};

/** Read-only scenes created by members of the manager's or admin's organizations. */
export const getOrganizationVerses = (
  params: VersesParams,
  signal?: AbortSignal
) => {
  return request<VerseData[]>({
    url: `/v1/verses/organization${qs.stringify(createVerseQueryParams(params), true)}`,
    method: "get",
    ...(signal && { signal }),
  });
};

export const getOrganizationVerse = (
  id: number,
  expand = "image,author,tags"
) => {
  return request<VerseData>({
    url: `/v1/verses/organization/${id}${qs.stringify({ expand }, true)}`,
    method: "get",
  });
};
export const getVerses = (params: VersesParams, signal?: AbortSignal) => {
  const query = createVerseQueryParams(params);
  return request<VerseData[]>({
    url: `/v1/verses${qs.stringify(query, true)}`,
    method: "get",
    ...(signal && { signal }),
  });
};

/** Root-only list of all scenes, including private scenes. */
export const getAllVerses = (params: AllVersesParams, signal?: AbortSignal) => {
  const query = createVerseQueryParams(params);
  if (params.authorSearch) query.authorSearch = params.authorSearch;
  if (params.authorId !== undefined) query.authorId = params.authorId;
  if (params.propertyId !== undefined) query.propertyId = params.propertyId;
  if (params.public !== undefined) query.public = params.public;
  return request<VerseData[]>({
    url: `/v1/verses/all${qs.stringify(query, true)}`,
    method: "get",
    ...(signal && { signal }),
  });
};

/** Root detail scope for the all-scenes list; visibility must be expanded. */
export const getAllVerse = (id: number, expand = "metas,share") => {
  const fields = new Set(
    expand
      .split(",")
      .map((field) => field.trim())
      .filter(Boolean)
  );
  fields.add("public");
  return request<VerseData>({
    url: `/v1/verses/all/${id}${qs.stringify({ expand: [...fields].join(","), cl: "lua" }, true)}`,
    method: "get",
  });
};

export const putVerse = (
  id: number,
  data: PutVerseData,
  write?: WriteOptions
) => {
  if (write)
    return guardedWrite<VerseData>(
      `/v1/verses/${id}`,
      "put",
      { ...data, version: environment.version },
      { targetType: "verse", targetId: id },
      "save",
      write
    );
  data.version = environment.version;
  return request({
    url: `/v1/verses/${id}`,
    method: "put",
    data,
  });
};

export const deleteVerse = (id: number | string) => {
  return request({
    url: `/v1/verses/${id}`,
    method: "delete",
  });
};

/**
 * 为 verse 添加标签
 * POST /v1/verses/{id}/tag?tags_id={tags_id}
 */
export const addTag = (id: number | string, tagsId: number | string) => {
  return request({
    url: `/v1/verses/${id}/tag${qs.stringify({ tags_id: tagsId }, true)}`,
    method: "post",
  });
};

/**
 * 移除 verse 的标签
 * DELETE /v1/verses/{id}/tag?tags_id={tags_id}
 */
export const removeTag = (id: number | string, tagsId: number | string) => {
  return request({
    url: `/v1/verses/${id}/tag${qs.stringify({ tags_id: tagsId }, true)}`,
    method: "delete",
  });
};

/**
 * 为 verse 拍照生成快照
 * POST /v1/verses/{id}/take-photo
 */
export const takePhoto = async (
  verseId: number,
  write?: WriteOptions,
  isCurrent?: () => boolean | Promise<boolean>
) => {
  const url = `/v1/verses/${verseId}/take-photo`;
  const submit = (data: { confirmResourceInfo?: string }) =>
    write
      ? guardedWrite<Record<string, unknown>>(
          url,
          "post",
          data,
          { targetType: "verse", targetId: verseId },
          "publish",
          write
        )
      : request({ url, method: "post", data });

  // A 422 challenge writes no snapshot. Keep the original operation and revision.
  let confirmation: string | undefined;
  for (;;) {
    try {
      return await submit(
        confirmation ? { confirmResourceInfo: confirmation } : {}
      );
    } catch (error) {
      const warning = publicationWarning(error);
      if (!warning || warning.confirmationKey === confirmation) throw error;
      const { confirmResourceInfo } = await import(
        "@/utils/confirmResourceInfo"
      );
      if (isCurrent && !(await isCurrent())) throw "cancel";
      if (!(await confirmResourceInfo(warning.warnings))) throw "cancel";
      if (isCurrent && !(await isCurrent())) throw "cancel";
      confirmation = warning.confirmationKey;
    }
  }
};
