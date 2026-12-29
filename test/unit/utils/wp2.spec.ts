import { AxiosError, type AxiosAdapter } from "axios";
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "@/utils/wp";

const mocks = vi.hoisted(() => ({
  locale: "zh-CN",
  blog: "",
  toast: vi.fn(),
}));

vi.mock("@/store/modules/domain", () => ({
  useDomainStoreHook: () => ({ blog: mocks.blog }),
}));
vi.mock("@/lang", () => ({
  default: {
    global: { t: (key: string) => `${mocks.locale}:${key}` },
  },
}));
vi.mock("element-plus", () => ({ ElMessage: { error: mocks.toast } }));

const adapter = vi.fn<AxiosAdapter>(async (config) => ({
  config,
  data: null,
  status: 200,
  statusText: "OK",
  headers: {},
}));

describe("public document requests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.locale = "zh-CN";
    mocks.blog = "";
    request.defaults.adapter = adapter;
  });

  it.each(["en-US", "ja-JP", "zh-TW", "th-TH", "zh-CN"])(
    "uses the current language %s for transport errors without reloading",
    async (locale) => {
      mocks.locale = locale;
      adapter.mockRejectedValueOnce(new AxiosError("Network Error"));
      await expect(request.get("/posts")).rejects.toThrow();
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ message: `${locale}:request.networkError` })
      );
    }
  );

  it("does not send application authentication to a white-label document server", async () => {
    mocks.blog = "https://docs.example.test/site/";
    const { config } = await request.get("/posts", {
      headers: { Authorization: "Bearer current" },
      auth: { username: "user", password: "example" },
      withCredentials: true,
      withXSRFToken: true,
    });
    expect(config.baseURL).toBe(
      "https://docs.example.test/site/wp-json/wp/v2/"
    );
    expect(config.headers.has("Authorization")).toBe(false);
    expect(config.auth).toBeUndefined();
    expect(config.withCredentials).toBe(false);
    expect(config.withXSRFToken).toBe(false);
  });

  it.each([
    "https://[",
    "https://user@example.test/",
    "data:text/plain,example",
  ])(
    "keeps the existing document proxy for invalid white-label value %s",
    async (value) => {
      mocks.blog = value;
      const { config } = await request.get("/posts", { baseURL: "/api-doc" });
      expect(config.baseURL).toBe("/api-doc");
    }
  );

  it("silently passes through canceled requests", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      request.get("/posts", { signal: controller.signal })
    ).rejects.toMatchObject({ code: "ERR_CANCELED" });
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(adapter).not.toHaveBeenCalled();
  });
});
