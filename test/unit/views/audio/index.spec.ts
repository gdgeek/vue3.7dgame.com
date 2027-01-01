import { afterEach, describe, expect, it, vi } from "vitest";
import { getAudioCoverUrl } from "@/views/audio/cover";

describe("audio library covers", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps a custom cover and treats blank URLs as missing", () => {
    const custom = "/covers/21.png?version=2";
    expect(getAudioCoverUrl(21, custom)).toBe(custom);
    expect(getAudioCoverUrl(21, "  ")).toBe(getAudioCoverUrl("21"));
    expect(getAudioCoverUrl(21, null)).toBe(getAudioCoverUrl(21));
  });

  it("renders repeatable Thumbs locally with different shapes across IDs", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const shapes = new Set<string>();
    for (const id of [2001, 2002, 2003, 2004, 2005]) {
      const url = getAudioCoverUrl(id);
      expect(url).toBe(getAudioCoverUrl(String(id)));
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
    expect(getAudioCoverUrl(21)).toBe("/icon.png");
  });
});
