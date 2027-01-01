import { beforeEach, describe, expect, it, vi } from "vitest";
import { searchPublishedSpaceScenes } from "@/api/v1/experience-space";
import { useSpaceEditor } from "@/views/space/useSpaceEditor";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/utils/request", () => ({ default: request }));

const path = "/v1/experience-spaces";

beforeEach(() => request.mockReset());

describe("space editor", () => {
  it("saves multiple trigger types before reading the server-generated manifest", async () => {
    const editor = useSpaceEditor();
    editor.startNew();
    editor.draft.value!.name = "城市博物馆";
    const points = [
      {
        id: "entry",
        name: "入口",
        verseId: 42,
        trigger: {
          type: "slam" as const,
          regionId: "Floor1",
          pointId: "Entry",
        },
        placement: { position: [0, 0, 1], eulerAngles: [0, 0, 0] },
        exit: {
          type: "leave-area" as const,
          center: [0, 0, 0],
          size: [3, 3, 3],
          delaySeconds: 5,
        },
      },
      {
        id: "archive",
        name: "档案",
        verseId: 43,
        trigger: { type: "image" as const, imageName: "Archive Marker" },
        placement: { position: [0, 0, 0], eulerAngles: [0, 180, 0] },
        exit: { type: "next-trigger" as const },
      },
      {
        id: "guide",
        name: "导览",
        verseId: 44,
        trigger: {
          type: "voice" as const,
          phrase: "打开导览",
          pinyin: "da kai dao lan",
        },
        placement: { position: [0, 0, 0], eulerAngles: [0, 0, 0] },
        exit: { type: "next-trigger" as const },
      },
    ] satisfies NonNullable<typeof editor.draft.value>["points"];
    editor.draft.value!.points = points;
    const detail = {
      id: 8,
      name: "城市博物馆",
      points,
      updatedAt: "2026-12-12T00:00:00Z",
    };

    expect(editor.canDownload.value).toBe(false);
    expect(await editor.readManifest()).toBeNull();
    expect(request).not.toHaveBeenCalled();

    request.mockResolvedValueOnce({ data: detail });
    await editor.save();
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "post",
        url: path,
        data: { name: detail.name, points },
      })
    );
    expect(editor.canDownload.value).toBe(true);

    editor.draft.value!.points[1].name = "城市档案";
    expect(editor.canDownload.value).toBe(false);
    expect(await editor.readManifest()).toBeNull();

    const updated = {
      ...detail,
      points: points.map((point, i) =>
        i === 1 ? { ...point, name: "城市档案" } : point
      ),
    };
    request.mockResolvedValueOnce({ data: updated });
    await editor.save();
    expect(request).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: "put",
        url: path + "/8",
        data: { name: detail.name, points: updated.points },
      })
    );

    const manifest = {
      schemaVersion: 1,
      spaceId: 8,
      name: detail.name,
      maxActiveScenes: 1,
      points: updated.points.map((point, index) => ({
        ...point,
        programmeId: 100 + index,
      })),
    };
    request.mockResolvedValueOnce({ data: manifest });
    expect(await editor.readManifest()).toEqual(manifest);
    expect(request).toHaveBeenLastCalledWith(
      expect.objectContaining({ method: "get", url: path + "/8/manifest" })
    );
  });

  it("keeps the user's edited point when the server rejects the save", async () => {
    const editor = useSpaceEditor();
    editor.startNew();
    editor.draft.value!.name = "临时空间";
    const point = editor.draft.value!.points[0];
    point.name = "保留点位";
    point.verseId = 42;
    point.trigger = { type: "image", imageName: "Museum Entry" };
    const error = new Error("Scene #42 is unavailable");
    request.mockRejectedValueOnce(error);

    await expect(editor.save()).rejects.toThrow(error.message);
    expect(editor.draft.value!.points[0].name).toBe("保留点位");
    expect(editor.canDownload.value).toBe(false);
  });

  it("offers only the API's published-scene search results", async () => {
    const result = { items: [{ id: 42, name: "展览" }], total: 1 };
    request.mockResolvedValueOnce({ data: result });
    expect(await searchPublishedSpaceScenes("展览", 1, 20)).toEqual(result);
    expect(request).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: "get",
        url: path + "/published-scenes",
        params: { search: "展览", page: 1, "per-page": 20 },
      })
    );
  });

  it("keeps the selected scan when reordering, checks the draft revision, and copies without its publication", async () => {
    const editor = useSpaceEditor();
    const point = {
      id: "anchor-a",
      name: "A",
      verseId: 12,
      trigger: { type: "slam" as const, regionId: "154014", pointId: "A" },
      placement: { position: [0, 0, 0], eulerAngles: [0, 0, 0] },
      exit: { type: "next-trigger" as const },
    };
    const slamMaps = [
      {
        slamSpaceId: 77,
        regionId: "154014",
        mapSha256: "0".repeat(64),
        anchors: [
          { pointId: "A", position: [0, 0, 0], rotation: [0, 0, 0, 1] },
        ],
      },
    ];
    const detail = {
      id: 42,
      name: "Demo",
      revision: 2,
      updatedAt: "2026-12-12T00:00:00Z",
      publishedRevision: 1,
      publishedVersion: 1,
      hasCredential: true,
      slamMaps,
      points: [
        point,
        {
          ...point,
          id: "voice",
          trigger: { type: "voice", phrase: "入口", pinyin: "ru kou" },
        },
      ],
    } satisfies Parameters<typeof editor.open>[0];
    editor.open(detail);
    editor.reorderPoint(1, -1);
    expect(editor.draft.value!.points[0].id).toBe("voice");
    request.mockResolvedValueOnce({ data: { ...detail, revision: 3 } });
    await editor.save();
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: "put",
        data: expect.objectContaining({ revision: 2, slamMaps }),
      })
    );
    editor.copySpace();
    expect(editor.current.value).toBeNull();
    expect(editor.dirty.value).toBe(true);
    expect(editor.draft.value!.points[0].id).not.toBe("voice");
    expect(editor.draft.value!.slamMaps).toEqual(slamMaps);
  });
});
