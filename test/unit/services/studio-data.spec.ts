import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createAuthoringObject,
  getAuthoringCreation,
} from "@/api/v1/authoring-create";
import { getMeta, putMetaCode } from "@/api/v1/meta";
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
    ).resolves.toMatchObject({ id: 29, title: "导览牌 副本" });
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
