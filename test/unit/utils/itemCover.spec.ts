import { afterEach, describe, expect, it, vi } from "vitest";
import { getItemCoverUrl } from "@/utils/itemCover";

const kinds = ["entity", "audio", "scene"] as const;

describe("item cover themes", () => {
  it("keeps three distinct covers for the same ID in the cache", () => {
    const covers = kinds.map((kind) => getItemCoverUrl({ id: 502 }, kind));
    expect(new Set(covers).size).toBe(3);
    for (const [index, kind] of kinds.entries()) {
      expect(getItemCoverUrl({ id: "502" }, kind)).toBe(covers[index]);
    }
  });

  it("keeps new drafts empty until a cover is selected or an ID is assigned", () => {
    expect(getItemCoverUrl(null, "scene")).toBe("");
    expect(getItemCoverUrl({}, "scene")).toBe("");
    expect(getItemCoverUrl({ image: { url: "/draft.png" } }, "scene")).toBe(
      "/draft.png"
    );
  });
});

describe.each(kinds)("%s covers", (kind) => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps a custom cover and treats blank URLs as missing", () => {
    const custom = "/covers/21.png?version=2";
    const original = getItemCoverUrl({ id: 21 }, kind);
    expect(getItemCoverUrl({ id: 21, image: { url: custom } }, kind)).toBe(
      custom
    );
    expect(getItemCoverUrl({ id: 21, image: { url: "  " } }, kind)).toBe(
      original
    );
    expect(getItemCoverUrl({ id: 21, image: null }, kind)).toBe(original);
  });

  it("stays the same on rename without writing a generated image into the record", () => {
    const record = Object.freeze({ id: 31, title: "Old", image: null });
    const original = getItemCoverUrl(record, kind);
    const renamed = { ...record, title: "New" };
    expect(getItemCoverUrl(renamed, kind)).toBe(original);
    expect(record.image).toBeNull();
  });

  it("renders repeatable Thumbs locally with different shapes across IDs", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const shapes = new Set<string>();
    for (const id of [2001, 2002, 2003, 2004, 2005]) {
      const url = getItemCoverUrl({ id }, kind);
      expect(url).toBe(getItemCoverUrl({ id: String(id) }, kind));
      expect(url).toMatch(/^data:image\/svg\+xml[;,]/);
      const svg = new DOMParser().parseFromString(
        decodeURIComponent(url.slice(url.indexOf(",") + 1)),
        "image/svg+xml"
      );
      expect(svg.documentElement.localName).toBe("svg");
      expect(svg.querySelector("metadata")?.textContent).toContain("Thumbs");
      expect(svg.querySelector("image, script, foreignObject")).toBeNull();
      shapes.add(
        Array.from(svg.querySelectorAll("path"), (path) =>
          path.getAttribute("d")
        ).join(" ")
      );
    }
    expect(shapes.size).toBeGreaterThan(1);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps the isolated preflight fallback", () => {
    vi.stubGlobal("__task51RecordForbiddenChannel", () => {});
    expect(getItemCoverUrl({ id: 21 }, kind)).toBe("/icon.png");
  });
});
