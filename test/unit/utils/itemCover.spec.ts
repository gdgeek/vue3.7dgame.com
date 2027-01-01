import { afterEach, describe, expect, it, vi } from "vitest";
import { getItemCoverUrl } from "@/utils/itemCover";

const kinds = ["entity", "audio", "scene"] as const;

function parseCover(url: string) {
  return new DOMParser().parseFromString(
    decodeURIComponent(url.slice(url.indexOf(",") + 1)),
    "image/svg+xml"
  );
}

describe("item cover themes", () => {
  it("keeps three distinct covers for the same ID in the cache", () => {
    const covers = kinds.map((kind) => getItemCoverUrl({ id: 502 }, kind));
    expect(new Set(covers).size).toBe(3);
    for (const [index, kind] of kinds.entries()) {
      expect(getItemCoverUrl({ id: "502" }, kind)).toBe(covers[index]);
    }
  });

  it("gives an ID the same gentle tilt in all themes, in both directions across IDs", () => {
    const angles = new Set<number>();
    for (let id = 1; id <= 20; id++) {
      const poses = kinds.map((kind) => {
        const svg = parseCover(getItemCoverUrl({ id }, kind));
        const transform = svg
          .querySelector('g[transform^="rotate("]')
          ?.getAttribute("transform");
        const angle = Number(transform?.match(/^rotate\((-?\d+) 50 60\)/)?.[1]);
        expect(Math.abs(angle)).toBeGreaterThanOrEqual(4);
        expect(Math.abs(angle)).toBeLessThanOrEqual(10);
        return angle;
      });
      expect(new Set(poses).size).toBe(1);
      angles.add(poses[0]);
    }
    expect(Math.min(...angles)).toBeLessThan(0);
    expect(Math.max(...angles)).toBeGreaterThan(0);
    expect(angles.size).toBeGreaterThan(2);
  });

  it("turns accessories with the head and keeps the scenery still", () => {
    for (const kind of kinds) {
      const svg = parseCover(getItemCoverUrl({ id: 456 }, kind));
      const head = svg.querySelector('g[transform^="rotate("]');
      expect(
        head?.querySelector('g[transform="translate(29 33)"]')
      ).toBeTruthy();
      if (kind === "audio") {
        expect(head?.querySelectorAll("rect")).toHaveLength(2);
        expect(head?.querySelector('path[stroke-width="5"]')).toBeTruthy();
        expect(head?.contains(svg.querySelector("ellipse"))).toBe(false);
      } else if (kind === "entity") {
        expect(head?.querySelector('path[d^="M50 5l8"]')).toBeTruthy();
        expect(head?.contains(svg.querySelector('path[d^="M17 20"]'))).toBe(
          false
        );
      } else {
        expect(head?.contains(svg.querySelector("circle"))).toBe(false);
        expect(head?.contains(svg.querySelector('path[d^="M0 74"]'))).toBe(
          false
        );
      }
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
      const svg = parseCover(url);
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
