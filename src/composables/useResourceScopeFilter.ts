import { computed, getCurrentScope, onScopeDispose, ref, watch } from "vue";
import { useSceneOptions } from "./useSceneOptions";
import { getVerse, type VerseData } from "@/api/v1/verse";
import { getMeta } from "@/api/v1/meta";
import type { MetaInfo } from "@/api/v1/types/meta";
import type { ResourceInfo } from "@/api/v1/resources/model";
import { sortByMultilingualField } from "@/utils/multilingualSort";

type ScopeMode = "all" | "scene";

type EntityOption = {
  id: number;
  name: string;
  resources?: ResourceInfo[];
};

type SceneDetail = Omit<VerseData, "resources" | "metas"> & {
  resources?: ResourceInfo[];
  metas?: (Omit<MetaInfo, "resources"> & { resources?: ResourceInfo[] })[];
};

const RESOURCE_TYPE_ALIASES: Record<string, string[]> = {
  polygen: ["polygen", "model"],
  picture: ["picture", "image"],
  audio: ["audio", "sound"],
  video: ["video"],
};

const normalizeText = (value: unknown) =>
  String(value || "")
    .trim()
    .toLowerCase();

const dedupeResources = (resources: ResourceInfo[]) => {
  const map = new Map<number, ResourceInfo>();
  resources.forEach((resource) => {
    if (typeof resource?.id === "number") {
      map.set(resource.id, resource);
    }
  });
  return Array.from(map.values());
};

const matchesResourceType = (resourceType: string, expectedType: string) => {
  const aliases = RESOURCE_TYPE_ALIASES[expectedType] || [expectedType];
  return aliases.includes(resourceType);
};

const toEntityName = (meta: Pick<MetaInfo, "id" | "title" | "name">) =>
  String(meta.title || meta.name || `Meta-${meta.id}`).trim();

const sortResources = (resources: ResourceInfo[], sortValue: string) => {
  const descending = sortValue.startsWith("-");
  const field = descending ? sortValue.slice(1) : sortValue;
  const list = [...resources];

  if (field === "name" || field === "title") {
    return sortByMultilingualField(list, "name", descending);
  }

  list.sort((a, b) => {
    const aVal = new Date(
      String((a as Record<string, unknown>)[field] || 0)
    ).getTime();
    const bVal = new Date(
      String((b as Record<string, unknown>)[field] || 0)
    ).getTime();
    return descending ? bVal - aVal : aVal - bVal;
  });

  return list;
};

export function useResourceScopeFilter(resourceType: string, pageSize = 24) {
  const scopeMode = ref<ScopeMode>("scene");
  const selectedSceneId = ref<number | null>(null);
  const selectedEntityId = ref<number | null>(null);

  const { scenes, loadingScenes, loadScenes } = useSceneOptions();
  const entities = ref<EntityOption[]>([]);

  const scopeFailed = ref(false);
  const loadingSceneDetail = ref(false);
  const loadingEntityDetail = ref(false);

  const scopedSceneResources = ref<ResourceInfo[]>([]);
  const scopedEntityResources = ref<ResourceInfo[]>([]);

  const localSearch = ref("");
  const localSort = ref("-created_at");
  const localPage = ref(1);

  const sceneCache = new Map<number, SceneDetail>();
  const entityResourcesCache = new Map<number, ResourceInfo[]>();
  let sceneRequest = 0;
  let entityRequest = 0;
  let disposed = false;
  let mutationVersion = 0;
  let loadSequence = 0;
  const sceneLoads = new Map<number, number>();
  const entityLoads = new Map<number, number>();
  let pendingReads = 0;
  const mutations: Array<{
    version: number;
    id: number;
    patch: Partial<ResourceInfo> | null;
  }> = [];

  // The journal only bridges requests that started before a confirmed write.
  // Do not retain every past rename, deletion or thumbnail for the page lifetime.
  const trackRead = async <T>(read: () => Promise<T>) => {
    pendingReads++;
    try {
      return await read();
    } finally {
      pendingReads--;
      if (!pendingReads) mutations.length = 0;
    }
  };

  // Reconcile reads started before a confirmed write, including cached copies.
  const reconcileResources = (resources: ResourceInfo[] = [], since = 0) => {
    let result = resources;
    for (const mutation of mutations) {
      if (mutation.version <= since) continue;
      result = mutation.patch
        ? result.map((item) =>
            item.id === mutation.id
              ? { ...item, ...mutation.patch, id: item.id }
              : item
          )
        : result.filter((item) => item.id !== mutation.id);
    }
    return result;
  };

  const reconcileScene = (detail: SceneDetail, since: number): SceneDetail => ({
    ...detail,
    resources: reconcileResources(detail.resources, since),
    metas: detail.metas?.map((meta) => ({
      ...meta,
      // An absent expansion must remain absent so entity selection can fetch it.
      resources: Array.isArray(meta.resources)
        ? reconcileResources(meta.resources, since)
        : undefined,
    })),
  });

  const invalidateRequests = () => {
    scopeFailed.value = false;
    sceneRequest += 1;
    entityRequest += 1;
    loadingSceneDetail.value = false;
    loadingEntityDetail.value = false;
  };

  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true;
      invalidateRequests();
    });
  }

  const isFilterActive = computed(
    () => scopeMode.value === "scene" && selectedSceneId.value !== null
  );

  const showSceneSelect = computed(() => scopeMode.value === "scene");
  const showEntitySelect = computed(
    () => scopeMode.value === "scene" && selectedSceneId.value !== null
  );

  const scopedResources = computed(() =>
    selectedEntityId.value
      ? scopedEntityResources.value
      : scopedSceneResources.value
  );

  const typeFilteredResources = computed(() =>
    scopedResources.value.filter((item) =>
      matchesResourceType(String(item.type || ""), resourceType)
    )
  );

  const searchedResources = computed(() => {
    const keyword = normalizeText(localSearch.value);
    if (!keyword) return typeFilteredResources.value;
    return typeFilteredResources.value.filter((item) =>
      normalizeText(item.name).includes(keyword)
    );
  });

  const sortedResources = computed(() =>
    sortResources(searchedResources.value, localSort.value)
  );

  const totalPages = computed(() =>
    Math.max(1, Math.ceil(sortedResources.value.length / pageSize))
  );

  const pagedResources = computed(() => {
    const start = (localPage.value - 1) * pageSize;
    return sortedResources.value.slice(start, start + pageSize);
  });

  watch(totalPages, (count) => {
    if (localPage.value > count) {
      localPage.value = count;
    }
  });

  const resetLocalState = () => {
    localSearch.value = "";
    localSort.value = "-created_at";
    localPage.value = 1;
  };

  const clearSceneScopedData = () => {
    invalidateRequests();
    selectedSceneId.value = null;
    selectedEntityId.value = null;
    entities.value = [];
    scopedSceneResources.value = [];
    scopedEntityResources.value = [];
    resetLocalState();
  };

  const loadSceneDetail = async (sceneId: number, force = false) => {
    if (!force && sceneCache.has(sceneId)) {
      return sceneCache.get(sceneId)!;
    }
    const version = mutationVersion;
    const load = ++loadSequence;
    sceneLoads.set(sceneId, load);
    return trackRead(async () => {
      const response = await getVerse(sceneId, "metas,resources");
      const detail = reconcileScene(response.data as SceneDetail, version);
      if (!disposed && sceneLoads.get(sceneId) === load)
        sceneCache.set(sceneId, detail);
      return detail;
    });
  };

  const syncSceneScopedData = (detail: SceneDetail) => {
    const sceneResources = Array.isArray(detail.resources)
      ? detail.resources
      : [];
    const metaList = Array.isArray(detail.metas) ? detail.metas : [];
    const metaResources = metaList.flatMap((meta) =>
      Array.isArray(meta.resources) ? meta.resources : []
    );

    scopedSceneResources.value = dedupeResources([
      ...sceneResources,
      ...metaResources,
    ]);

    entities.value = metaList.map((meta) => ({
      id: meta.id,
      name: toEntityName(meta),
      resources: Array.isArray(meta.resources) ? meta.resources : undefined,
    }));
  };

  const handleScopeModeChange = async (mode: ScopeMode) => {
    scopeMode.value = mode;
    if (mode === "all") {
      clearSceneScopedData();
      return;
    }
    resetLocalState();
    if (scenes.value.length === 0) {
      await loadScenes();
    }
  };

  const handleSceneChange = async (sceneId: number | null) => {
    invalidateRequests();
    const request = sceneRequest;
    selectedSceneId.value = sceneId;
    selectedEntityId.value = null;
    entities.value = [];
    scopedSceneResources.value = [];
    scopedEntityResources.value = [];
    resetLocalState();

    if (!sceneId) {
      entities.value = [];
      scopedSceneResources.value = [];
      return;
    }

    loadingSceneDetail.value = true;
    try {
      const detail = await loadSceneDetail(sceneId);
      if (
        disposed ||
        request !== sceneRequest ||
        selectedSceneId.value !== sceneId ||
        scopeMode.value !== "scene"
      )
        return;
      // A confirmed write may have replaced a cache entry during the await,
      // even if this read was fulfilled from the local cache.
      syncSceneScopedData(sceneCache.get(sceneId) ?? detail);
    } catch (error) {
      if (!disposed && request === sceneRequest) {
        scopeFailed.value = true;
        throw error;
      }
    } finally {
      if (request === sceneRequest) loadingSceneDetail.value = false;
    }
  };

  const loadEntityResources = async (entityId: number) => {
    if (entityResourcesCache.has(entityId)) {
      return entityResourcesCache.get(entityId)!;
    }
    const selectedEntity = entities.value.find((item) => item.id === entityId);
    if (selectedEntity && Array.isArray(selectedEntity.resources)) {
      const resources = dedupeResources(selectedEntity.resources);
      entityResourcesCache.set(entityId, resources);
      return resources;
    }
    const version = mutationVersion;
    const load = ++loadSequence;
    entityLoads.set(entityId, load);
    return trackRead(async () => {
      const response = await getMeta(entityId, { expand: "resources" });
      const resources = dedupeResources(
        reconcileResources(response.data.resources || [], version)
      );
      if (!disposed && entityLoads.get(entityId) === load)
        entityResourcesCache.set(entityId, resources);
      return resources;
    });
  };

  const handleEntityChange = async (entityId: number | null) => {
    scopeFailed.value = false;
    const request = ++entityRequest;
    const sceneId = selectedSceneId.value;
    loadingEntityDetail.value = false;
    selectedEntityId.value = entityId;
    scopedEntityResources.value = [];
    resetLocalState();

    if (!entityId || !isFilterActive.value) return;

    loadingEntityDetail.value = true;
    try {
      const resources = await loadEntityResources(entityId);
      if (
        disposed ||
        request !== entityRequest ||
        selectedSceneId.value !== sceneId ||
        selectedEntityId.value !== entityId ||
        !isFilterActive.value
      )
        return;
      scopedEntityResources.value =
        entityResourcesCache.get(entityId) ?? resources;
    } catch (error) {
      if (!disposed && request === entityRequest) {
        scopeFailed.value = true;
        throw error;
      }
    } finally {
      if (request === entityRequest) loadingEntityDetail.value = false;
    }
  };

  const refreshSelectedScope = async () => {
    const sceneId = selectedSceneId.value;
    if (!sceneId || !isFilterActive.value || disposed) return;
    scopeFailed.value = false;
    const request = ++sceneRequest;
    const selectedEntity = selectedEntityId.value;
    const entityVersion = ++entityRequest;
    loadingSceneDetail.value = true;
    loadingEntityDetail.value = false;
    try {
      const loaded = await loadSceneDetail(sceneId, true);
      if (
        disposed ||
        request !== sceneRequest ||
        selectedSceneId.value !== sceneId ||
        !isFilterActive.value
      )
        return;
      const detail = sceneCache.get(sceneId) ?? loaded;
      syncSceneScopedData(detail);
      detail.metas?.forEach((meta) => {
        entityResourcesCache.delete(meta.id);
        entityLoads.set(meta.id, ++loadSequence);
      });
      if (selectedEntity && entityVersion === entityRequest) {
        if (!entities.value.some((entity) => entity.id === selectedEntity)) {
          selectedEntityId.value = null;
          scopedEntityResources.value = [];
        } else {
          const resources = await loadEntityResources(selectedEntity);
          if (
            !disposed &&
            request === sceneRequest &&
            entityVersion === entityRequest &&
            selectedEntityId.value === selectedEntity
          )
            scopedEntityResources.value =
              entityResourcesCache.get(selectedEntity) ?? resources;
        }
      }
    } catch (error) {
      if (
        !disposed &&
        request === sceneRequest &&
        entityVersion === entityRequest
      ) {
        scopeFailed.value = true;
        throw error;
      }
    } finally {
      if (request === sceneRequest) loadingSceneDetail.value = false;
    }
  };

  const handleScopedSearch = (value: string) => {
    if (!isFilterActive.value) return false;
    localSearch.value = value;
    localPage.value = 1;
    return true;
  };

  const handleScopedSort = (value: string) => {
    if (!isFilterActive.value) return false;
    localSort.value = value;
    localPage.value = 1;
    return true;
  };

  const handleScopedPageChange = (page: number) => {
    if (!isFilterActive.value) return false;
    localPage.value = page;
    return true;
  };

  const filterDeletedResources = (
    resources: ResourceInfo[] | undefined,
    deletedIds: Set<number>
  ): ResourceInfo[] => {
    if (!Array.isArray(resources)) return [];
    return resources.filter((resource) => !deletedIds.has(resource.id));
  };

  const removeResourcesByIds = (ids: Array<number | string>) => {
    const deletedIds = new Set(
      ids.map((id) => Number(id)).filter((id) => Number.isFinite(id))
    );

    if (deletedIds.size === 0) return;
    if (pendingReads) {
      for (const id of deletedIds) {
        mutations.push({ version: ++mutationVersion, id, patch: null });
      }
    }

    scopedSceneResources.value = filterDeletedResources(
      scopedSceneResources.value,
      deletedIds
    );
    scopedEntityResources.value = filterDeletedResources(
      scopedEntityResources.value,
      deletedIds
    );

    entities.value = entities.value.map((entity) => ({
      ...entity,
      resources: Array.isArray(entity.resources)
        ? filterDeletedResources(entity.resources, deletedIds)
        : undefined,
    }));

    sceneCache.forEach((detail) => {
      detail.resources = filterDeletedResources(detail.resources, deletedIds);
      detail.metas = detail.metas?.map((meta) => ({
        ...meta,
        resources: Array.isArray(meta.resources)
          ? filterDeletedResources(meta.resources, deletedIds)
          : undefined,
      }));
    });

    entityResourcesCache.forEach((resources, entityId) => {
      entityResourcesCache.set(
        entityId,
        filterDeletedResources(resources, deletedIds)
      );
    });
  };

  const updateResourceById = (
    id: number | string,
    patch: Partial<ResourceInfo>
  ) => {
    const resourceId = Number(id);
    if (!Number.isFinite(resourceId)) return;
    const since = mutationVersion;
    mutations.push({ version: ++mutationVersion, id: resourceId, patch });
    scopedSceneResources.value = reconcileResources(
      scopedSceneResources.value,
      since
    );
    scopedEntityResources.value = reconcileResources(
      scopedEntityResources.value,
      since
    );
    entities.value = entities.value.map((entity) => ({
      ...entity,
      resources: Array.isArray(entity.resources)
        ? reconcileResources(entity.resources, since)
        : undefined,
    }));
    sceneCache.forEach((detail, sceneId) => {
      sceneCache.set(sceneId, reconcileScene(detail, since));
    });
    entityResourcesCache.forEach((resources, entityId) => {
      entityResourcesCache.set(entityId, reconcileResources(resources, since));
    });
    if (!pendingReads) mutations.length = 0;
  };

  return {
    scopeMode,
    selectedSceneId,
    selectedEntityId,
    scenes,
    entities,
    loadingScenes,
    scopeFailed,
    loadingSceneDetail,
    loadingEntityDetail,
    isFilterActive,
    showSceneSelect,
    showEntitySelect,
    pagedResources,
    totalPages,
    localPage,
    handleScopeModeChange,
    handleSceneChange,
    handleEntityChange,
    handleScopedSearch,
    handleScopedSort,
    handleScopedPageChange,
    removeResourcesByIds,
    updateResourceById,
    refreshSelectedScope,
    loadScenes,
  };
}
