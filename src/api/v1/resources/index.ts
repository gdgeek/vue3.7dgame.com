import request from "@/utils/request";
import { v4 as uuidv4 } from "uuid";
import { convertToHttps } from "@/assets/js/helper";
import qs from "querystringify";
import type { ApiResponse, ResourceInfo } from "./model";
import { AxiosResponse } from "axios";

type ResourceType =
  | "voxel"
  | "polygen"
  | "picture"
  | "video"
  | "audio"
  | "particle"
  | string;

// 上传资源类型
type ResourceData = {
  file_id?: number;
  name: string;
  type?: ResourceType;
  uuid?: string;
  effect_type?: string; // 添加 effect_type 字段
  info?: string;
  image_id?: number;
};

type ResourcePut = {
  name?: string;
  info?: string;
  image_id?: number;
  [key: string]: unknown;
};

// 获取资源列表
export const getResources = (
  type: ResourceType,
  sort: string = "-created_at",
  search: string = "",
  page: number = 0,
  expand: string = "image,author",
  perPage?: number,
  signal?: AbortSignal
): Promise<AxiosResponse<ResourceInfo[]>> => {
  const query: Record<string, string | number> = {
    type,
    expand,
    sort,
  };

  if (search) {
    query["ResourceSearch[name]"] = search;
  }
  if (page > 0) {
    query["page"] = page;
  }
  if (perPage && perPage > 0) {
    query["per-page"] = perPage;
  }

  const queryString = qs.stringify(query, true);
  return request<ResourceInfo[]>({
    url: `/v1/resources${queryString}`, // 拼接 URL
    method: "get",
    ...(signal && { signal }),
  });
};

const listResources =
  (type: ResourceType) =>
  (
    sort: string = "-created_at",
    search: string = "",
    page: number = 0,
    perPage?: number,
    signal?: AbortSignal
  ) =>
    getResources(type, sort, search, page, "image,author", perPage, signal);

export const getVoxels = listResources("voxel");
export const getPolygens = listResources("polygen");
export const getPictures = listResources("picture");
export const getVideos = listResources("video");
export const getAudios = listResources("audio");
export const getParticles = listResources("particle");

// 修改资源
const putResources = (id: number | string, resource: ResourcePut) => {
  return request({
    url: `/v1/resources/${id}`,
    method: "put",
    data: resource,
  });
};

export const putPolygen = (id: number | string, polygen: ResourcePut) =>
  putResources(id, polygen);

export const putVoxel = (id: number | string, voxel: ResourcePut) =>
  putResources(id, voxel);

export const putPicture = (id: number | string, picture: ResourcePut) =>
  putResources(id, picture);

export const putVideo = (id: number | string, video: ResourcePut) =>
  putResources(id, video);

export const putAudio = (id: number | string, audio: ResourcePut) =>
  putResources(id, audio);

export const putParticle = (id: number | string, particle: ResourcePut) =>
  putResources(id, particle);

// 上传资源
const postResources = (data: ResourceData) => {
  data.uuid = uuidv4(); // 生成 UUID

  return request({
    url: `/v1/resources`,
    method: "post",
    data,
  });
};

export const postPolygen = (data: Omit<ResourceData, "type">) => {
  return postResources({ ...data, type: "polygen" });
};

export const postVoxel = (data: Omit<ResourceData, "type">) => {
  return postResources({ ...data, type: "voxel" });
};

export const postPicture = (data: Omit<ResourceData, "type">) => {
  return postResources({ ...data, type: "picture" });
};

export const postVideo = (data: Omit<ResourceData, "type">) => {
  return postResources({ ...data, type: "video" });
};

export const postAudio = (data: Omit<ResourceData, "type">) => {
  return postResources({ ...data, type: "audio" });
};

export const postParticle = (data: Omit<ResourceData, "type">) =>
  postResources({ ...data, type: "particle" });

// 删除资源
const deleteResources = (id: number | string) => {
  return request({
    url: `/v1/resources/${id}`,
    method: "delete",
  });
};

export const deletePolygen = (id: number | string) => deleteResources(id);

export const deleteVoxel = (id: number | string) => deleteResources(id);

export const deletePicture = (id: number | string) => deleteResources(id);

export const deleteVideo = (id: number | string) => deleteResources(id);

export const deleteAudio = (id: number | string) => deleteResources(id);

export const deleteParticle = (id: number | string) => deleteResources(id);

// 获取特定资源
export const getResource = (
  type: ResourceType,
  id: number | string,
  expand: string = "image,author",
  signal?: AbortSignal
) => {
  const query: Record<string, string> = {
    type,
    expand,
  };
  const queryString = qs.stringify(query, true);
  const url = `/v1/resources/${id}${queryString}`;
  return request<ResourceInfo>({
    url,
    method: "get",
    ...(signal && { signal }),
  });
};

const readResource =
  (type: ResourceType) =>
  async (
    id: number | string,
    expand: string = "image,file,author",
    signal?: AbortSignal
  ): Promise<ApiResponse<ResourceInfo>> => {
    const response = await getResource(type, id, expand, signal);
    const file = response.data.file;
    if (file?.url) file.url = convertToHttps(file.url);
    return response;
  };

export const getVoxel = readResource("voxel");
export const getPolygen = readResource("polygen");
export const getPicture = readResource("picture");
export const getVideo = readResource("video");
export const getAudio = readResource("audio");
export const getParticle = readResource("particle");

export type ResourceReader = ReturnType<typeof readResource>;
export type ResourceLister = ReturnType<typeof listResources>;
