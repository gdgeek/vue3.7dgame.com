/**
 * Unit tests for src/api/v1/person.ts
 * Covers shared getPerson lookups
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/utils/request", () => ({ default: vi.fn() }));

describe("Person API", () => {
  let request: ReturnType<typeof vi.fn>;
  let personApi: typeof import("@/api/v1/person");

  beforeEach(async () => {
    vi.clearAllMocks();
    request = (await import("@/utils/request")).default as ReturnType<
      typeof vi.fn
    >;
    request.mockResolvedValue({ data: {} });
    personApi = await import("@/api/v1/person");
  });

  // -------------------------------------------------------------------------
  // getPerson()
  // -------------------------------------------------------------------------
  describe("getPerson()", () => {
    it("calls GET /v1/people", async () => {
      await personApi.getPerson();
      const { url, method } = request.mock.calls[0][0];
      expect(method).toBe("get");
      expect(url).toContain("/v1/people");
    });

    it("includes default sort and expand in query", async () => {
      await personApi.getPerson();
      const { url } = request.mock.calls[0][0];
      expect(url).toContain("sort=");
      expect(url).toContain("expand=");
    });

    it("includes PersonSearch[username] when search is provided", async () => {
      await personApi.getPerson("-created_at", "bob");
      const { url } = request.mock.calls[0][0];
      expect(url).toContain("PersonSearch");
      expect(url).toContain("bob");
    });

    it("omits PersonSearch[username] when search is empty", async () => {
      await personApi.getPerson("-created_at", "");
      expect(request.mock.calls[0][0].url).not.toContain("PersonSearch");
    });

    it("includes page when page > 1", async () => {
      await personApi.getPerson("-created_at", "", 2);
      expect(request.mock.calls[0][0].url).toContain("page=2");
    });

    it("omits page when page === 1", async () => {
      await personApi.getPerson("-created_at", "", 1);
      expect(request.mock.calls[0][0].url).not.toContain("page=");
    });

    it("includes custom expand param", async () => {
      await personApi.getPerson("-created_at", "", 1, "avatar");
      expect(request.mock.calls[0][0].url).toContain("expand=avatar");
    });

    it("returns the request result", async () => {
      const mockResp = { data: [{ id: 1, username: "alice" }] };
      request.mockResolvedValue(mockResp);
      const result = await personApi.getPerson();
      expect(result).toEqual(mockResp);
    });
  });
});
