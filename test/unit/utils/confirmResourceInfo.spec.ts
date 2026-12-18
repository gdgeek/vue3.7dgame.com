import { describe, expect, it, vi } from "vitest";
import { render } from "vue";
import { confirmResourceInfo } from "@/utils/confirmResourceInfo";

const { confirm } = vi.hoisted(() => ({ confirm: vi.fn() }));
vi.mock("element-plus", () => ({ ElMessageBox: { confirm } }));
vi.mock("@/lang", async () => {
  const { createI18n } = await import("vue-i18n");
  const { default: zh } = await import("@/lang/zh-CN/verse");
  return {
    default: createI18n({
      legacy: false,
      locale: "zh-CN",
      messages: { "zh-CN": zh },
    }),
  };
});

const audio = {
  resourceId: 4418,
  entityId: 904,
  type: "audio",
  name: "汽车开门.MP3",
  reason: "duration",
};

describe("confirmResourceInfo", () => {
  it("lists incomplete assets as text and only proceeds on explicit confirmation", async () => {
    confirm.mockResolvedValueOnce("confirm");
    await expect(
      confirmResourceInfo([
        audio,
        {
          ...audio,
          type: "picture",
          resourceId: 2,
          name: "<img src=x>",
          reason: "size",
        },
        {
          ...audio,
          type: "polygen",
          resourceId: 3,
          name: "车身",
          reason: "bounds",
        },
        {
          ...audio,
          type: "video",
          resourceId: 4,
          entityId: 12,
          name: "",
          reason: "unknown",
        },
      ])
    ).resolves.toBe(true);
    const [message, title, options] = confirm.mock.lastCall!;
    expect(title).toBe("素材信息不完整");
    expect(options).toMatchObject({
      type: "warning",
      autofocus: false,
      confirmButtonText: "继续发布",
      cancelButtonText: "取消",
    });
    const host = document.createElement("div");
    render(message, host);
    expect(host.textContent).toContain("发布后可能无法正常播放或显示");
    expect(host.querySelector("ul")?.style.overflowY).toBe("auto");
    const items = Array.from(
      host.querySelectorAll("li"),
      (li) => li.textContent
    );
    expect(items[0]).toContain("汽车开门.MP3 素材 #4418 · 实体 #904");
    expect(items[0]).toContain("时长");
    expect(items[1]).toContain("<img src=x>");
    expect(host.querySelector("img")).toBeNull();
    expect(items[1]).toContain("像素宽高");
    expect(items[2]).toContain("模型尺寸或中心点");
    expect(items[3]).toContain("素材 #4 · 实体 #12");
    expect(items[3]).toContain("素材信息缺失或无效");
    render(null, host);
  });

  it.each(["cancel", "close"])("does not consent on %s", async (action) => {
    confirm.mockRejectedValueOnce(action);
    await expect(confirmResourceInfo([audio])).resolves.toBe(false);
  });

  it("does not swallow dialog errors", async () => {
    confirm.mockRejectedValueOnce(new Error("dialog unavailable"));
    await expect(confirmResourceInfo([audio])).rejects.toThrow(
      "dialog unavailable"
    );
  });
});
