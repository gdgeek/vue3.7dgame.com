import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createAuthoringObject,
  getAuthoringCreation,
} from "@/api/v1/authoring-create";
import { getMeta, getMetas, putMetaCode } from "@/api/v1/meta";
import { getResources } from "@/api/v1/resources";
import { getItemCoverUrl } from "@/utils/itemCover";
import { getOrganizationVerses } from "@/api/v1/verse";
import {
  copyStudioEntity,
  createStudioItem,
  listStudioItems,
} from "@/services/studio/data";

vi.mock("@/api/v1/authoring-create", () => ({
  createAuthoringObject: vi.fn(),
  getAuthoringCreation: vi.fn(),
}));
vi.mock("@/api/v1/meta", () => ({
  getMeta: vi.fn(),
  getMetas: vi.fn(),
  putMetaCode: vi.fn(),
}));
vi.mock("@/api/v1/verse", () => ({
  getOrganizationVerses: vi.fn(),
  getPublic: vi.fn(),
  getVerses: vi.fn(),
}));
vi.mock("@/api/v1/resources", () => ({ getResources: vi.fn() }));
vi.mock("@/environment", () => ({ default: { version: 1 } }));

const createId = "cf012e00-a30b-4b81-9307-5f0c11dccdf7";
const scriptId = "769fae0f-4545-4b76-a8dc-c4f20d3fc10f";
const revision = `sha256:${"a".repeat(64)}`;
const checkSession = vi.fn();

describe("Studio data adapter", () => {
  beforeEach(() => vi.resetAllMocks());

  it("shows local covers for missing entity images while preserving validated images", async () => {
    vi.mocked(getMetas).mockResolvedValueOnce({
      data: [
        { id: 1, image: null },
        { id: 2, image: { url: "https://example.com/cover.png" } },
        { id: 3, image: { url: "data:text/plain,invalid" } },
      ],
      headers: {},
    } as Awaited<ReturnType<typeof getMetas>>);
    const { items } = await listStudioItems(
      { collection: "entities" },
      { organizationScenes: false, voxels: false }
    );
    expect(items.map((item) => item.image)).toEqual([
      getItemCoverUrl({ id: 1 }, "entity"),
      "https://example.com/cover.png",
      getItemCoverUrl({ id: 3 }, "entity"),
    ]);
  });

  it("adds a default cover only to audio among resource collections", async () => {
    vi.mocked(getResources).mockResolvedValue({
      data: [
        { id: 21 },
        { id: 22, image: { url: "https://example.com/22.png" } },
      ],
      headers: {},
    } as Awaited<ReturnType<typeof getResources>>);
    const access = { organizationScenes: false, voxels: false };
    const audio = await listStudioItems({ collection: "audio" }, access);
    const video = await listStudioItems({ collection: "videos" }, access);
    expect(audio.items[0].image).toBe(getItemCoverUrl({ id: 21 }, "audio"));
    expect(video.items[0].image).toBeUndefined();
    expect(audio.items[1].image).toBe("https://example.com/22.png");
    expect(video.items[1].image).toBe("https://example.com/22.png");
  });

  it("keeps the ordinary user from requesting organization scenes", async () => {
    await expect(
      listStudioItems(
        { collection: "organization" },
        { organizationScenes: false, voxels: false }
      )
    ).rejects.toThrow("组织场景");
    expect(getOrganizationVerses).not.toHaveBeenCalled();
  });

  it("queries the original receipt once after a lost creation response", async () => {
    vi.mocked(createAuthoringObject).mockRejectedValueOnce(
      new Error("lost response")
    );
    vi.mocked(getAuthoringCreation).mockResolvedValueOnce({ id: 17 } as never);
    const result = await createStudioItem(
      { kind: "scene", title: " 新场景 ", operationId: createId },
      checkSession
    );
    expect(result).toMatchObject({
      id: 17,
      title: "新场景",
      href: "/verse/scene?id=17",
      image: getItemCoverUrl({ id: 17 }, "scene"),
    });
    expect(createAuthoringObject).toHaveBeenCalledOnce();
    expect(getAuthoringCreation).toHaveBeenCalledWith("scene", createId);
  });

  it("uses a separate guarded write when copying the entity script", async () => {
    const code = { js: "", lua: "", blockly: "{}" };
    vi.mocked(getMeta).mockResolvedValueOnce({
      data: { title: "导览牌", metaCode: code },
    } as never);
    vi.mocked(createAuthoringObject).mockResolvedValueOnce({
      id: 29,
      serverRevision: revision,
    } as never);
    await expect(
      copyStudioEntity(
        { id: 13, operationId: createId, scriptOperationId: scriptId },
        checkSession
      )
    ).resolves.toMatchObject({
      id: 29,
      title: "导览牌 副本",
      image: getItemCoverUrl({ id: 29 }, "entity"),
    });
    expect(createAuthoringObject).toHaveBeenCalledWith(
      "entity",
      createId,
      expect.objectContaining({ uuid: createId })
    );
    expect(putMetaCode).toHaveBeenCalledWith(29, code, {
      operationId: scriptId,
      expectedRevision: revision,
    });
  });
});
