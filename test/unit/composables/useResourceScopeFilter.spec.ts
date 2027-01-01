import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick } from "vue";
import { useResourceScopeFilter } from "@/composables/useResourceScopeFilter";
import type { ResourceInfo } from "@/api/v1/resources/model";

const api = vi.hoisted(() => ({
  getVerses: vi.fn(),
  getVerse: vi.fn(),
  getMeta: vi.fn(),
}));
vi.mock("@/api/v1/verse", () => ({
  getVerses: api.getVerses,
  getVerse: api.getVerse,
}));
vi.mock("@/api/v1/meta", () => ({ getMeta: api.getMeta }));

const resource = (id: number, name = `image-${id}`): ResourceInfo =>
  ({
    id,
    name,
    type: "picture",
    created_at: `2026-10-${id + 1}`,
  }) as ResourceInfo;
const response = (data: unknown) => ({ data });
const scene = (
  id: number,
  resources: ResourceInfo[],
  metas: unknown[] = []
) => ({
  id,
  name: `scene-${id}`,
  resources,
  metas,
});
function deferred() {
  let resolve!: (value: ReturnType<typeof response>) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<ReturnType<typeof response>>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const scopes: ReturnType<typeof effectScope>[] = [];
function setup(pageSize = 2) {
  const scope = effectScope();
  scopes.push(scope);
  return {
    filter: scope.run(() => useResourceScopeFilter("picture", pageSize))!,
    scope,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  api.getVerses.mockResolvedValue({ data: [], headers: {} });
});
afterEach(() => scopes.splice(0).forEach((scope) => scope.stop()));

describe("resource scope data consistency", () => {
  it("defers catalogue reads until needed, shares the in-progress scan and caches even an empty result", async () => {
    const { filter } = setup();
    await nextTick();
    expect(api.getVerses).not.toHaveBeenCalled();
    await Promise.all([filter.loadScenes(), filter.loadScenes()]);
    await filter.loadScenes();
    expect(api.getVerses).toHaveBeenCalledTimes(1);
    expect(filter.loadingScenes.value).toBe(false);
  });

  it("stops pagination as soon as its owner unmounts", async () => {
    const { filter, scope } = setup();
    api.getVerses.mockResolvedValue({
      data: [scene(1, [])],
      headers: { "x-pagination-page-count": "12" },
    });
    const loading = filter.loadScenes();
    scope.stop();
    await loading;
    expect(api.getVerses).toHaveBeenCalledTimes(1);
    expect(api.getVerses.mock.calls[0][1].aborted).toBe(true);
    expect(filter.scenes.value).toEqual([]);
    expect(filter.loadingScenes.value).toBe(false);
  });

  it("retries a failed selection in place and rejects late failures for an old scene", async () => {
    const { filter } = setup();
    const stale = deferred();
    api.getVerse
      .mockReturnValueOnce(stale.promise)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(response(scene(3, [resource(3)])));
    const first = filter.handleSceneChange(1);
    await expect(filter.handleSceneChange(3)).rejects.toThrow("offline");
    expect(filter.scopeFailed.value).toBe(true);
    await filter.refreshSelectedScope();
    stale.reject(new Error("stale"));
    await first;
    expect(filter.scopeFailed.value).toBe(false);
    expect(filter.selectedSceneId.value).toBe(3);
    expect(filter.pagedResources.value.map((r) => r.id)).toEqual([3]);
  });

  it("retries a failed catalogue and preserves order across pages", async () => {
    const { filter } = setup();
    api.getVerses
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementation(async ({ page }) => ({
        data: [scene(page, [])],
        headers: { "x-pagination-page-count": "2" },
      }));
    await expect(filter.loadScenes()).rejects.toThrow("offline");
    await filter.loadScenes();
    expect(filter.scenes.value).toEqual([
      { id: 1, name: "scene-1" },
      { id: 2, name: "scene-2" },
    ]);
    expect(api.getVerses).toHaveBeenCalledTimes(3);
  });

  it("applies writes confirmed while a cached scene or entity is being selected", async () => {
    const { filter } = setup();
    api.getVerse.mockResolvedValue(
      response(scene(1, [resource(1)], [{ id: 10, resources: [resource(2)] }]))
    );
    await filter.handleSceneChange(1);
    await filter.handleEntityChange(10);
    await filter.handleSceneChange(null);

    const selectingScene = filter.handleSceneChange(1);
    filter.updateResourceById(1, { name: "confirmed" });
    await selectingScene;
    expect(filter.pagedResources.value.find(({ id }) => id === 1)?.name).toBe(
      "confirmed"
    );
    const selectingEntity = filter.handleEntityChange(10);
    filter.removeResourcesByIds([2]);
    await selectingEntity;
    expect(filter.pagedResources.value).toEqual([]);
  });

  it("does not turn an unexpanded entity into an empty cache after deletion", async () => {
    const { filter } = setup();
    api.getVerse.mockResolvedValue(
      response(scene(1, [resource(1)], [{ id: 10 }]))
    );
    api.getMeta.mockResolvedValue(response({ resources: [resource(2)] }));
    await filter.handleSceneChange(1);
    filter.removeResourcesByIds([1]);
    await filter.handleSceneChange(null);
    await filter.handleSceneChange(1);
    await filter.handleEntityChange(10);
    expect(api.getMeta).toHaveBeenCalledWith(10, { expand: "resources" });
    expect(filter.pagedResources.value.map((item) => item.id)).toEqual([2]);
  });

  it("preserves search, sort and pagination while updating all cached copies", async () => {
    const { filter } = setup();
    api.getVerse.mockImplementation(async (id: number) =>
      response(
        scene(
          id,
          [resource(1), resource(2), resource(3)],
          [{ id: 10, title: "entity", resources: [resource(1)] }]
        )
      )
    );
    await filter.handleSceneChange(1);
    await filter.handleSceneChange(2);
    filter.handleScopedSort("name");
    filter.handleScopedPageChange(2);
    filter.updateResourceById(1, { name: "updated", image_id: 77 });
    expect(filter.localPage.value).toBe(2);
    await filter.handleSceneChange(1);
    filter.handleScopedSearch("updated");
    expect(filter.pagedResources.value).toMatchObject([
      { id: 1, name: "updated", image_id: 77 },
    ]);
    await filter.handleEntityChange(10);
    expect(filter.pagedResources.value).toMatchObject([
      { id: 1, name: "updated" },
    ]);
    expect(api.getVerse).toHaveBeenCalledTimes(2);
  });

  it("removes successful IDs from scene/entity caches and clamps the last page", async () => {
    const { filter } = setup();
    api.getVerse.mockResolvedValue(
      response(
        scene(
          1,
          [resource(1), resource(2), resource(3)],
          [{ id: 10, title: "entity", resources: [resource(3)] }]
        )
      )
    );
    await filter.handleSceneChange(1);
    filter.handleScopedPageChange(2);
    const last = filter.pagedResources.value[0].id;
    filter.removeResourcesByIds([last]);
    await nextTick();
    expect(filter.localPage.value).toBe(1);
    expect(filter.pagedResources.value.map((item) => item.id)).not.toContain(
      last
    );
    filter.removeResourcesByIds([3]);
    await filter.handleEntityChange(10);
    expect(filter.pagedResources.value).toEqual([]);
    await filter.handleSceneChange(1);
    expect(filter.pagedResources.value.map((item) => item.id)).not.toContain(3);
    expect(api.getVerse).toHaveBeenCalledTimes(1);
  });

  it("does not let scene A overwrite B or finish B's loading", async () => {
    const { filter } = setup();
    const a = deferred();
    const b = deferred();
    api.getVerse.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const loadingA = filter.handleSceneChange(1);
    const loadingB = filter.handleSceneChange(2);
    a.resolve(response(scene(1, [resource(1)])));
    await loadingA;
    expect(filter.loadingSceneDetail.value).toBe(true);
    expect(filter.pagedResources.value).toEqual([]);
    b.resolve(response(scene(2, [resource(2)])));
    await loadingB;
    expect(filter.pagedResources.value.map((item) => item.id)).toEqual([2]);
    expect(filter.loadingSceneDetail.value).toBe(false);
  });

  it("ignores a late scene error after B has succeeded", async () => {
    const { filter } = setup();
    const a = deferred();
    api.getVerse
      .mockReturnValueOnce(a.promise)
      .mockResolvedValueOnce(response(scene(2, [resource(2)])));
    const loadingA = filter.handleSceneChange(1);
    await filter.handleSceneChange(2);
    a.reject(new Error("old request"));
    await expect(loadingA).resolves.toBeUndefined();
    expect(filter.pagedResources.value.map((item) => item.id)).toEqual([2]);
  });

  it("invalidates pending reads when switching to all or disposing", async () => {
    const { filter, scope } = setup();
    const a = deferred();
    api.getVerse.mockReturnValueOnce(a.promise);
    const pending = filter.handleSceneChange(1);
    await filter.handleScopeModeChange("all");
    a.resolve(response(scene(1, [resource(1)])));
    await pending;
    expect(filter.isFilterActive.value).toBe(false);
    expect(filter.entities.value).toEqual([]);
    expect(filter.pagedResources.value).toEqual([]);
    await filter.handleScopeModeChange("scene");
    const b = deferred();
    api.getVerse.mockReturnValueOnce(b.promise);
    const pendingB = filter.handleSceneChange(2);
    scope.stop();
    b.resolve(response(scene(2, [resource(2)])));
    await pendingB;
    expect(filter.pagedResources.value).toEqual([]);
    expect(filter.loadingSceneDetail.value).toBe(false);
  });

  it("fetches missing entity resources and ignores late entity responses", async () => {
    const { filter } = setup();
    api.getVerse.mockResolvedValue(
      response(scene(1, [], [{ id: 10 }, { id: 20 }]))
    );
    await filter.handleSceneChange(1);
    const a = deferred();
    const b = deferred();
    api.getMeta.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const pendingA = filter.handleEntityChange(10);
    const pendingB = filter.handleEntityChange(20);
    b.resolve(response({ resources: [resource(2)] }));
    await pendingB;
    a.resolve(response({ resources: [resource(1)] }));
    await pendingA;
    expect(filter.selectedEntityId.value).toBe(20);
    expect(filter.pagedResources.value.map((item) => item.id)).toEqual([2]);
    expect(filter.loadingEntityDetail.value).toBe(false);
  });

  it("does not restore an entity response after clearing the selected scene", async () => {
    const { filter } = setup();
    api.getVerse.mockResolvedValue(response(scene(1, [], [{ id: 10 }])));
    await filter.handleSceneChange(1);
    const a = deferred();
    api.getMeta.mockReturnValueOnce(a.promise);
    const pending = filter.handleEntityChange(10);
    await filter.handleSceneChange(null);
    a.resolve(response({ resources: [resource(1)] }));
    await pending;
    expect(filter.pagedResources.value).toEqual([]);
    expect(filter.loadingEntityDetail.value).toBe(false);
  });

  it("reconciles confirmed rename/deletion with reads already in flight", async () => {
    const { filter } = setup();
    const a = deferred();
    api.getVerse.mockReturnValueOnce(a.promise);
    const pending = filter.handleSceneChange(1);
    filter.updateResourceById(1, { name: "confirmed" });
    filter.removeResourcesByIds([2]);
    a.resolve(
      response(
        scene(
          1,
          [resource(1), resource(2)],
          [{ id: 10, resources: [resource(1), resource(2)] }]
        )
      )
    );
    await pending;
    expect(filter.pagedResources.value).toMatchObject([
      { id: 1, name: "confirmed" },
    ]);
    await filter.handleEntityChange(10);
    expect(filter.pagedResources.value).toMatchObject([
      { id: 1, name: "confirmed" },
    ]);
  });

  it("revalidates the selected scope without resetting its query or entity", async () => {
    const { filter } = setup();
    const resources = [1, 2, 3, 4].map((id) => resource(id, `match-${id}`));
    api.getVerse.mockResolvedValue(
      response(scene(1, resources, [{ id: 10, resources }]))
    );
    await filter.handleSceneChange(1);
    await filter.handleEntityChange(10);
    filter.handleScopedSearch("match");
    filter.handleScopedSort("name");
    filter.handleScopedPageChange(2);
    api.getVerse.mockResolvedValue(
      response(scene(1, resources, [{ id: 10, resources }]))
    );
    await filter.refreshSelectedScope();
    expect(filter.selectedSceneId.value).toBe(1);
    expect(filter.selectedEntityId.value).toBe(10);
    expect(filter.localPage.value).toBe(2);
    expect(filter.pagedResources.value.map((item) => item.id)).toEqual([3, 4]);
    api.getVerse.mockResolvedValue(
      response(
        scene(
          1,
          [resource(1, "match-1")],
          [{ id: 10, resources: [resource(1, "match-1")] }]
        )
      )
    );
    await filter.refreshSelectedScope();
    await nextTick();
    expect(filter.localPage.value).toBe(1);
    expect(filter.pagedResources.value.map((item) => item.id)).toEqual([1]);
  });

  it("accepts newer server values on a read started after a local update", async () => {
    const { filter } = setup();
    api.getVerse.mockResolvedValue(response(scene(1, [resource(1)])));
    await filter.handleSceneChange(1);
    filter.updateResourceById(1, { name: "local-confirmed" });
    api.getVerse.mockResolvedValue(
      response(scene(1, [resource(1, "newer-server-value")]))
    );
    await filter.refreshSelectedScope();
    expect(filter.pagedResources.value[0].name).toBe("newer-server-value");
  });
});
