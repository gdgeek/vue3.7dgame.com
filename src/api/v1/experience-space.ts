import request from "@/utils/request";

export type SpaceVector = [number, number, number];

export type SpaceTrigger =
  | { type: "slam"; regionId: string; pointId: string }
  | { type: "image"; imageName: string }
  | { type: "voice"; phrase: string; pinyin: string };

export type SpaceExit =
  | { type: "next-trigger" }
  | {
      type: "leave-area";
      center: SpaceVector;
      size: SpaceVector;
      delaySeconds: number;
    };

export interface SpacePoint {
  id: string;
  name: string;
  verseId: number;
  trigger: SpaceTrigger;
  placement: { position: SpaceVector; eulerAngles: SpaceVector };
  exit: SpaceExit;
}

export interface SpaceConfiguration {
  name: string;
  points: SpacePoint[];
}

export interface ExperienceSpace extends SpaceConfiguration {
  id: number;
  updatedAt: string;
}

export interface ExperienceSpaceSummary {
  id: number;
  name: string;
  pointCount: number;
  updatedAt: string;
}

export interface PublishedSpaceScene {
  id: number;
  name: string;
}

export interface SpaceManifest {
  schemaVersion: 1;
  spaceId: number;
  name: string;
  maxActiveScenes: 1;
  points: (SpacePoint & { programmeId: number })[];
}

interface Page<T> {
  items: T[];
  total: number;
}

const endpoint = "/v1/experience-spaces";

export async function getExperienceSpaces(page: number, perPage: number) {
  const { data } = await request<Page<ExperienceSpaceSummary>>({
    method: "get",
    url: endpoint,
    params: { page, "per-page": perPage },
    skipErrorMessage: true,
  });
  return data;
}

export async function getExperienceSpace(id: number) {
  const { data } = await request<ExperienceSpace>({
    method: "get",
    url: `${endpoint}/${id}`,
    skipErrorMessage: true,
  });
  return data;
}

export async function saveExperienceSpace(
  id: number | null,
  configuration: SpaceConfiguration
) {
  const { data } = await request<ExperienceSpace>({
    method: id === null ? "post" : "put",
    url: id === null ? endpoint : `${endpoint}/${id}`,
    data: configuration,
    skipErrorMessage: true,
  });
  return data;
}

export async function searchPublishedSpaceScenes(
  search: string,
  page: number,
  perPage: number
) {
  const { data } = await request<Page<PublishedSpaceScene>>({
    method: "get",
    url: `${endpoint}/published-scenes`,
    params: { search, page, "per-page": perPage },
    skipErrorMessage: true,
  });
  return data;
}

export async function getExperienceSpaceManifest(id: number) {
  const { data } = await request<SpaceManifest>({
    method: "get",
    url: `${endpoint}/${id}/manifest`,
    skipErrorMessage: true,
  });
  return data;
}
