import { afterEach, describe, expect, it, vi } from "vitest";
import { getDefaultAvatarUrl, getUserAvatarUrl } from "@/utils/avatar";

describe("local profile and audio placeholders", () => {
  it("never embeds the identity or raw input in the image", () => {
    const name = 'private-user"><image href="https://outside.test"/>';
    const result = getUserAvatarUrl(" ", name);
    expect(result).toMatch(/^data:image\/svg\+xml,/);
    expect(decodeURIComponent(result)).not.toMatch(/private-user|outside.test/);
    expect(result).toBe(getDefaultAvatarUrl(name));
  });

  it("uses repeatable colors and distinguishes audio from a user", () => {
    expect(getDefaultAvatarUrl(21)).toBe(getDefaultAvatarUrl("21"));
    expect(getDefaultAvatarUrl(21)).not.toBe(getDefaultAvatarUrl(22));
    expect(getDefaultAvatarUrl(21, "thumbs")).not.toBe(getDefaultAvatarUrl(21));
  });

  it("keeps a supplied image URL including its original query", () => {
    const url = "/user/profile.jpg?variant=small";
    expect(getUserAvatarUrl(url, "user")).toBe(url);
  });
});

describe("avatar URLs", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it("uses only the local icon inside the isolated attestor", () => {
    vi.stubGlobal("__task51RecordForbiddenChannel", () => {});

    expect(getDefaultAvatarUrl("alice")).toBe("/icon.png");
    expect(getUserAvatarUrl(null, "alice")).toBe("/icon.png");
    expect(getUserAvatarUrl("https://example.com/avatar.png", "alice")).toBe(
      "/icon.png"
    );
  });

  it("does not switch avatars for an invalid attestor marker", () => {
    vi.stubGlobal("__task51RecordForbiddenChannel", true);

    expect(getDefaultAvatarUrl("alice")).toMatch(/^data:image\/svg\+xml/);
  });
});
