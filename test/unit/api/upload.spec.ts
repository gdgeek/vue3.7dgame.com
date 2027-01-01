/**
 * Unit tests for src/api/v1/upload.ts
 * Covers: uploadFile
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/utils/request", () => ({ default: vi.fn() }));

describe("Upload API", () => {
  let request: ReturnType<typeof vi.fn>;
  let uploadApi: typeof import("@/api/v1/upload");

  beforeEach(async () => {
    vi.clearAllMocks();
    request = (await import("@/utils/request")).default as ReturnType<
      typeof vi.fn
    >;
    request.mockResolvedValue({ data: {} });
    uploadApi = await import("@/api/v1/upload");
  });

  describe("uploadFile()", () => {
    it("sends the file bytes as multipart instead of applying the JSON default", async () => {
      const data = new FormData();
      const file = new File(["model bytes"], "scene.glb");
      data.set("file", file);
      await uploadApi.uploadFile(data);
      expect(request).toHaveBeenCalledWith({
        url: "/v1/upload/file",
        method: "post",
        data,
        headers: { "Content-Type": "multipart/form-data" },
      });
      expect(request.mock.calls[0][0].data.get("file")).toBe(file);
    });

    it("returns the request result", async () => {
      const mockResp = {
        data: { id: 42, url: "https://cdn.example.com/model.fbx" },
      };
      request.mockResolvedValue(mockResp);
      const result = await uploadApi.uploadFile(new FormData());
      expect(result).toEqual(mockResp);
    });
  });
});
