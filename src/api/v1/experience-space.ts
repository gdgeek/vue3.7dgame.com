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

export interface SlamAnchor {
  pointId: string;
  position: SpaceVector;
  rotation: [number, number, number, number];
}

export interface SlamRegion {
  regionId: string;
  mapSha256: string;
  anchors: SlamAnchor[];
}

export interface SlamMap extends SlamRegion {
  slamSpaceId: number;
}

export interface SlamScan {
  id: number;
  name: string;
  data?: { provider?: string; source?: string; zipMd5?: string };
  mesh?: { url?: string };
  file?: { url?: string };
  image?: { url?: string };
}

export interface SlamBinding {
  verseId: number;
  spaceId: number;
  spaceName: string;
}

export interface SpaceConfiguration {
  slamMaps?: SlamMap[];
  revision?: number;
  name: string;
  points: SpacePoint[];
}

interface SpacePublication {
  revision: number;
  publishedVersion: number | null;
  publishedRevision: number | null;
  hasCredential: boolean;
}

export interface ExperienceSpace extends SpaceConfiguration, SpacePublication {
  id: number;
  revision: number;
  updatedAt: string;
}

export interface SpaceVersion {
  version: number;
  revision: number;
  name: string;
  pointCount: number;
  publishedAt: string;
}

export interface ExperienceSpaceSummary extends SpacePublication {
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

export async function getSlamScans(page: number) {
  const { data, headers } = await request<SlamScan[]>({
    url: "/v1/spaces",
    method: "get",
    params: { page, "per-page": 50, expand: "image,mesh,file" },
    skipErrorMessage: true,
  });
  return {
    items: data,
    pages: Number(headers["x-pagination-page-count"]) || 1,
  };
}

export async function getSlamBinding(verseId: number) {
  const { data } = await request<SlamBinding[]>({
    url: "/v1/plugin-ar-slam-localization/bindings",
    method: "get",
    params: { verseIds: String(verseId) },
    skipErrorMessage: true,
  });
  return data.find((binding) => binding.verseId === verseId);
}

export async function getSpaceVersions(
  id: number,
  page: number,
  perPage: number
) {
  const { data } = await request<Page<SpaceVersion>>({
    url: `${endpoint}/${id}/versions`,
    method: "get",
    params: { page, "per-page": perPage },
    skipErrorMessage: true,
  });
  return data;
}

export type PublicationUpdate =
  | { action: "publish"; revision: number }
  | { action: "rollback"; version: number }
  | { action: "unpublish" };

export async function changeSpacePublication(
  id: number,
  update: PublicationUpdate
) {
  const { action, ...payload } = update;
  const { data } = await request<ExperienceSpace>({
    url: `${endpoint}/${id}/${action}`,
    method: "post",
    data: payload,
    skipErrorMessage: true,
  });
  return data;
}

export async function issueSpaceCredential(id: number) {
  const { data } = await request<{ token: string }>({
    url: `${endpoint}/${id}/credential`,
    method: "post",
    skipErrorMessage: true,
  });
  return data.token;
}

export async function revokeSpaceCredential(id: number) {
  await request<void>({
    url: `${endpoint}/${id}/credential`,
    method: "delete",
    skipErrorMessage: true,
  });
}

export async function deleteExperienceSpace(id: number) {
  await request<void>({
    url: `${endpoint}/${id}`,
    method: "delete",
    skipErrorMessage: true,
  });
}
