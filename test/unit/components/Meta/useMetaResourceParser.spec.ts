/**
 * Unit tests for src/components/Meta/useMetaResourceParser.ts
 * Covers: buildMetaResourceIndex, event normalization (via events),
 *         parseAction, parsePoint, walk (via entity/polygen/picture/…).
 */
import { describe, it, expect } from "vitest";
import {
  buildMetaResourceIndex,
  type MetaResourceIndex,
  type ActionInfo,
} from "@/components/Meta/useMetaResourceParser";

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** Build a minimal server fixture for the parser. */
function makeMeta(data?: unknown, events?: unknown) {
  return { data, events } as Parameters<typeof buildMetaResourceIndex>[0];
}

/** Build a minimal scene node. */
function makeNode(
  type: string | undefined,
  uuid: string,
  extra: Record<string, unknown> = {},
  children?: Record<string, unknown>
) {
  return {
    type,
    parameters: { uuid, ...extra },
    ...(children ? { children } : {}),
  };
}

// ---------------------------------------------------------------------------
// suite
// ---------------------------------------------------------------------------

describe("buildMetaResourceIndex", () => {
  // ─── empty / base cases ───────────────────────────────────────────────────

  it("returns all-empty arrays when data is undefined", () => {
    const result = buildMetaResourceIndex(makeMeta(undefined));
    expect(result.action).toEqual([]);
    expect(result.trigger).toEqual([]);
    expect(result.polygen).toEqual([]);
    expect(result.picture).toEqual([]);
    expect(result.video).toEqual([]);
    expect(result.voxel).toEqual([]);
    expect(result.phototype).toEqual([]);
    expect(result.text).toEqual([]);
    expect(result.sound).toEqual([]);
    expect(result.entity).toEqual([]);
  });

  it("returns empty events when meta.events is null/absent", () => {
    const r1 = buildMetaResourceIndex(makeMeta(undefined, null));
    const r2 = buildMetaResourceIndex(makeMeta(undefined, undefined));
    expect(r1.events).toEqual({ inputs: [], outputs: [] });
    expect(r2.events).toEqual({ inputs: [], outputs: [] });
  });

  it("contains all expected top-level keys", () => {
    const result = buildMetaResourceIndex(makeMeta(undefined));
    const expectedKeys: (keyof MetaResourceIndex)[] = [
      "action",
      "trigger",
      "polygen",
      "picture",
      "video",
      "voxel",
      "phototype",
      "text",
      "sound",
      "entity",
      "events",
    ];
    for (const key of expectedKeys) {
      expect(result).toHaveProperty(key);
    }
  });

  // ─── events normalization ─────────────────────────────────────────────────

  it("normalizes string event names as displayable event items", () => {
    const events = { inputs: ["clickA", "hoverB"], outputs: ["done"] };
    const result = buildMetaResourceIndex(makeMeta(undefined, events));
    expect(result.events.inputs).toEqual([
      { title: "clickA", uuid: "clickA", name: "clickA" },
      { title: "hoverB", uuid: "hoverB", name: "hoverB" },
    ]);
    expect(result.events.outputs).toEqual([
      { title: "done", uuid: "done", name: "done" },
    ]);
  });

  it("normalizes object events that have a name property", () => {
    const events = {
      inputs: [{ name: "start", type: "void" }],
      outputs: [{ name: "finish", type: "bool" }],
    };
    const result = buildMetaResourceIndex(makeMeta(undefined, events));
    expect(result.events.inputs).toEqual([
      { title: "start", uuid: "void", name: "start", type: "void" },
    ]);
    expect(result.events.outputs).toEqual([
      { title: "finish", uuid: "bool", name: "finish", type: "bool" },
    ]);
  });

  it("preserves editor signal objects that use title and uuid", () => {
    const events = {
      inputs: [{ title: "111", uuid: "uuid-input-1" }],
      outputs: [{ title: "222", uuid: "uuid-output-1" }],
    };
    const result = buildMetaResourceIndex(makeMeta(undefined, events));
    expect(result.events.inputs).toEqual([
      { title: "111", uuid: "uuid-input-1" },
    ]);
    expect(result.events.outputs).toEqual([
      { title: "222", uuid: "uuid-output-1" },
    ]);
  });

  it("filters out null, number, and nameless-object event entries", () => {
    const events = {
      inputs: [null, 42, { label: "nope" }, "valid"],
      outputs: [],
    };
    const result = buildMetaResourceIndex(makeMeta(undefined, events));
    expect(result.events.inputs).toEqual([
      { title: "valid", uuid: "valid", name: "valid" },
    ]);
  });

  it("returns empty events when events.inputs/outputs are not arrays", () => {
    const events = { inputs: "notAnArray", outputs: null };
    const result = buildMetaResourceIndex(makeMeta(undefined, events));
    expect(result.events.inputs).toEqual([]);
    expect(result.events.outputs).toEqual([]);
  });

  // ─── action parsing ───────────────────────────────────────────────────────

  it("parses action from node that has an action field", () => {
    const node = makeNode("Button", "btn-1", {
      action: "doClick",
      parameter: { delay: 0 },
    });
    const result = buildMetaResourceIndex(makeMeta(node));
    expect(result.action).toHaveLength(1);
    const action = result.action[0] as ActionInfo;
    expect(action.uuid).toBe("btn-1");
    expect(action.name).toBe("doClick");
    expect(action.parameter).toEqual({ delay: 0 });
    expect(action.type).toBe("Button");
  });

  it("does not add action when node has no action field", () => {
    const node = makeNode("Polygen", "poly-0", { name: "Shape" });
    const result = buildMetaResourceIndex(makeMeta(node));
    expect(result.action).toEqual([]);
  });

  it("preserves a legacy Voice action and its original scene data", () => {
    const voice = makeNode("Voice", "voice-legacy", {
      action: "nextStep",
      parameter: { target: "existing-target" },
      existingField: { enabled: true },
    });
    const before = JSON.stringify(voice);

    expect(buildMetaResourceIndex(makeMeta(voice)).action).toEqual([
      {
        uuid: "voice-legacy",
        name: "nextStep",
        parameter: { target: "existing-target" },
        type: "Voice",
      },
    ]);
    expect(JSON.stringify(voice)).toBe(before);
  });

  it("projects Voice phrase and pinyin without replacing its action or UUID", () => {
    const scene = makeNode(
      "Meta",
      "meta-1",
      {},
      {
        commands: [
          makeNode("Voice", "voice-custom", {
            action: "nextStep",
            parameter: "original-parameter",
            phrase: "打开灯光",
            pinyin: "da kai deng guang",
            existingField: "keep",
          }),
        ],
      }
    );
    const before = JSON.stringify(scene);

    expect(buildMetaResourceIndex(makeMeta(scene)).action).toEqual([
      {
        uuid: "voice-custom",
        name: "nextStep",
        parameter: "original-parameter",
        type: "Voice",
        phrase: "打开灯光",
        pinyin: "da kai deng guang",
      },
    ]);
    expect(JSON.stringify(scene)).toBe(before);
  });

  it.each([undefined, ""])(
    "indexes a custom Voice with action=%s and a valid phrase",
    (action) => {
      const voice = makeNode("Voice", "voice-custom", {
        ...(action === undefined ? {} : { action }),
        phrase: "关闭灯光",
        pinyin: "guan bi deng guang",
      });
      const before = JSON.stringify(voice);
      expect(buildMetaResourceIndex(makeMeta(voice)).action).toEqual([
        {
          uuid: "voice-custom",
          name: action ?? null,
          parameter: null,
          type: "Voice",
          phrase: "关闭灯光",
          pinyin: "guan bi deng guang",
        },
      ]);
      expect(JSON.stringify(voice)).toBe(before);
    }
  );

  it("projects canonical action+pinyin without rewriting scene data", () => {
    const voice = makeNode("Voice", "voice-canonical", {
      action: "打开灯光",
      pinyin: "da kai deng guang",
      parameter: { target: "light" },
    });
    const before = JSON.stringify(voice);
    const restored = JSON.parse(before);
    expect(buildMetaResourceIndex(makeMeta(restored)).action).toEqual([
      {
        uuid: "voice-canonical",
        name: "打开灯光",
        phrase: "打开灯光",
        pinyin: "da kai deng guang",
        parameter: { target: "light" },
        type: "Voice",
      },
    ]);
    expect(JSON.stringify(restored)).toBe(before);
    expect(restored.parameters).not.toHaveProperty("phrase");
  });

  it.each([undefined, null, "", "   ", 42])(
    "preserves custom-field presence for invalid phrase=%s instead of using an old action",
    (phrase) => {
      const voice = makeNode("Voice", "voice-invalid", {
        action: "nextStep",
        phrase,
        pinyin: "xia yi bu",
      });
      expect(buildMetaResourceIndex(makeMeta(voice)).action).toEqual([
        {
          uuid: "voice-invalid",
          name: "nextStep",
          type: "Voice",
          parameter: null,
          phrase: typeof phrase === "string" ? phrase : "",
          pinyin: "xia yi bu",
        },
      ]);
    }
  );

  it.each([undefined, null, "", 42])(
    "does not reinterpret present invalid pinyin=%s as an action-only command",
    (pinyin) => {
      const voice = makeNode("Voice", "voice-invalid", {
        action: "scaleUp",
        pinyin,
      });
      const action = buildMetaResourceIndex(makeMeta(voice)).action[0];
      expect(action).toMatchObject({
        name: "scaleUp",
        phrase: "scaleUp",
        pinyin: "",
      });
    }
  );

  it("preserves an incomplete custom command's UUID without inventing a legacy action", () => {
    const voice = makeNode("Voice", "voice-incomplete", { phrase: "" });
    expect(buildMetaResourceIndex(makeMeta(voice)).action).toEqual([
      {
        uuid: "voice-incomplete",
        name: null,
        phrase: "",
        pinyin: "",
        parameter: null,
        type: "Voice",
      },
    ]);
  });

  it.each(["Button", "Action", "Gesture"])(
    "does not change %s action projection when voice fields are present",
    (type) => {
      const button = makeNode(type, "button-1", {
        action: "click",
        phrase: "打开灯光",
        pinyin: "da kai deng guang",
      });
      expect(buildMetaResourceIndex(makeMeta(button)).action).toEqual([
        { uuid: "button-1", name: "click", parameter: null, type },
      ]);
      const withoutAction = makeNode(type, "button-2", {
        phrase: "打开灯光",
      });
      expect(buildMetaResourceIndex(makeMeta(withoutAction)).action).toEqual(
        []
      );
    }
  );

  it("keeps voice-only legacy keys visible without overriding custom data or non-voice actions", () => {
    const meta = makeMeta(
      makeNode(
        "Entity",
        "root",
        {},
        {
          commands: [
            makeNode("Voice", "old", { voice: "openFilm3" }),
            makeNode("Voice", "named", { voice: "打开下一个" }),
            makeNode("Voice", "current", {
              voice: "openFilm1",
              action: "openFilm5",
            }),
            makeNode("Voice", "custom", {
              voice: "openFilm2",
              phrase: "",
              pinyin: "",
            }),
            makeNode("Gesture", "gesture", { voice: "openFilm2" }),
            makeNode("Voice", "invalid", { voice: 42 }),
          ],
        }
      )
    );
    const before = JSON.stringify(meta);
    expect(
      buildMetaResourceIndex(meta).action.map(({ uuid, name }) => [uuid, name])
    ).toEqual([
      ["old", "openFilm3"],
      ["named", "打开下一个"],
      ["current", "openFilm5"],
      ["custom", null],
    ]);
    expect(JSON.stringify(meta)).toBe(before);
  });

  it("sets parentUuid on Tooltip component action", () => {
    const parent = {
      type: "Polygen",
      parameters: { uuid: "parent-uuid" },
      children: {
        components: [
          {
            type: "Tooltip",
            parameters: { uuid: "tip-uuid", action: "showTip" },
          },
        ],
      },
    };
    const result = buildMetaResourceIndex(makeMeta(parent));
    const tipAction = result.action.find((a) => a.uuid === "tip-uuid");
    expect(tipAction).toBeDefined();
    expect(tipAction!.parentUuid).toBe("parent-uuid");
  });

  it("does NOT set parentUuid on non-Tooltip component action", () => {
    const parent = {
      type: "Entity",
      parameters: { uuid: "e-uuid" },
      children: {
        components: [
          {
            type: "Button",
            parameters: { uuid: "btn-uuid", action: "click" },
          },
        ],
      },
    };
    const result = buildMetaResourceIndex(makeMeta(parent));
    const btnAction = result.action.find((a) => a.uuid === "btn-uuid");
    expect(btnAction).toBeDefined();
    expect(btnAction!.parentUuid).toBeUndefined();
  });

  // ─── entity / resource parsing ────────────────────────────────────────────

  it("parses Polygen node into polygen and entity", () => {
    const node = makeNode("Polygen", "pg-1", {
      name: "MyPoly",
      animations: [{ clip: "walk" }],
    });
    const result = buildMetaResourceIndex(makeMeta(node));
    expect(result.polygen).toHaveLength(1);
    expect(result.polygen[0]).toMatchObject({ uuid: "pg-1", name: "MyPoly" });
    expect(result.entity).toHaveLength(1);
  });

  it("polygen with Moved / Rotate / Tooltip components sets flags", () => {
    const node = {
      type: "Polygen",
      parameters: { uuid: "pg-2", name: "FlagPoly" },
      children: {
        components: [
          { type: "Moved", parameters: { uuid: "c1" } },
          { type: "Rotate", parameters: { uuid: "c2" } },
          { type: "Tooltip", parameters: { uuid: "c3", action: "tip" } },
        ],
      },
    };
    const result = buildMetaResourceIndex(makeMeta(node));
    expect(result.polygen[0].moved).toBe(true);
    expect(result.polygen[0].rotate).toBe(true);
    expect(result.polygen[0].hasTooltips).toBe(true);
  });

  it("polygen without components has all flags false", () => {
    const node = makeNode("Polygen", "pg-3", { name: "Plain" });
    const result = buildMetaResourceIndex(makeMeta(node));
    expect(result.polygen[0].moved).toBe(false);
    expect(result.polygen[0].rotate).toBe(false);
    expect(result.polygen[0].hasTooltips).toBe(false);
  });

  it("parses Picture node into picture and entity with moved/rotate flags", () => {
    const node = {
      type: "Picture",
      parameters: { uuid: "pic-1", name: "Photo" },
      children: {
        components: [{ type: "Moved", parameters: { uuid: "m1" } }],
      },
    };
    const result = buildMetaResourceIndex(makeMeta(node));
    expect(result.picture).toHaveLength(1);
    expect(result.picture[0].moved).toBe(true);
    expect(result.picture[0].rotate).toBe(false);
    expect(result.entity).toHaveLength(1);
  });

  it("parses Video node into video and entity", () => {
    const node = makeNode("Video", "vid-1", { name: "Clip" });
    const result = buildMetaResourceIndex(makeMeta(node));
    expect(result.video).toHaveLength(1);
    expect(result.entity).toHaveLength(1);
  });

  it("parses Sound node into sound and entity", () => {
    const node = makeNode("Sound", "snd-1", { name: "Bang" });
    const result = buildMetaResourceIndex(makeMeta(node));
    expect(result.sound).toHaveLength(1);
    expect(result.entity).toHaveLength(1);
  });

  it("parses Text node into text and entity", () => {
    const node = makeNode("Text", "txt-1", { name: "Hello" });
    const result = buildMetaResourceIndex(makeMeta(node));
    expect(result.text).toHaveLength(1);
    expect(result.entity).toHaveLength(1);
  });

  it("parses Voxel node into voxel and entity", () => {
    const node = makeNode("Voxel", "vox-1", { name: "Cube" });
    const result = buildMetaResourceIndex(makeMeta(node));
    expect(result.voxel).toHaveLength(1);
    expect(result.entity).toHaveLength(1);
  });

  it("parses Phototype node into phototype and entity with data field", () => {
    const node = makeNode("Phototype", "pt-1", {
      name: "ScanResult",
      data: { resolution: "4k" },
    });
    const result = buildMetaResourceIndex(makeMeta(node));
    expect(result.phototype).toHaveLength(1);
    expect(result.entity).toHaveLength(1);
  });

  // ─── recursive walk ───────────────────────────────────────────────────────

  it("recursively walks non-component child arrays", () => {
    const child = makeNode("Video", "child-vid", { name: "ChildClip" });
    const parent = {
      type: "Entity",
      parameters: { uuid: "root", name: "Root" },
      children: {
        items: [child],
      },
    };
    const result = buildMetaResourceIndex(makeMeta(parent));
    expect(result.video).toHaveLength(1);
    expect(result.video[0].uuid).toBe("child-vid");
  });

  it("aggregates multiple nodes of same type", () => {
    // Root uses a non-entity type to avoid polluting entity count
    const root = {
      type: "UnknownContainer",
      parameters: { uuid: "root" },
      children: {
        sounds: [
          makeNode("Sound", "s1", { name: "A" }),
          makeNode("Sound", "s2", { name: "B" }),
          makeNode("Sound", "s3", { name: "C" }),
        ],
      },
    };
    const result = buildMetaResourceIndex(makeMeta(root));
    expect(result.sound).toHaveLength(3);
    expect(result.entity).toHaveLength(3);
  });

  it("does not include unknown type node in any typed array", () => {
    const node = makeNode("UnknownType", "unk-1", { name: "Unk" });
    const result = buildMetaResourceIndex(makeMeta(node));
    expect(result.polygen).toHaveLength(0);
    expect(result.picture).toHaveLength(0);
    expect(result.video).toHaveLength(0);
    expect(result.sound).toHaveLength(0);
    expect(result.text).toHaveLength(0);
    expect(result.voxel).toHaveLength(0);
    expect(result.phototype).toHaveLength(0);
    // entity is the catch-all but requires matching type list too
    expect(result.entity).toHaveLength(0);
  });

  it("type matching is case-insensitive (lowercase polygen matches Polygen)", () => {
    const node = makeNode("polygen", "pg-lc", { name: "LowerCase" });
    const result = buildMetaResourceIndex(makeMeta(node));
    expect(result.polygen).toHaveLength(1);
  });
});

describe("Blockly media binding availability", () => {
  it("requires valid inline cues for legacy resources without a media type", () => {
    const meta = makeMeta({
      children: {
        items: [
          makeNode("Sound", "guide", { resource: "11" }),
          makeNode("Sound", "repeat", { resource: 11 }),
          makeNode("Sound", "flag-only", { resource: 12 }),
          makeNode("Video", "film", { resource: 13 }),
          makeNode("Video", "invalid", { resource: 14 }),
          makeNode("Video", "empty", { resource: 15 }),
        ],
      },
    });
    const info = { subtitles: [{ start: 0, end: 2, text: "讲解" }] };
    let reads = 0;
    const guide = {
      id: 11,
      get info() {
        reads++;
        return JSON.stringify(info);
      },
    };
    Object.assign(meta, {
      resources: [
        guide,
        guide,
        { id: 12, hasSubtitle: true, info: { subtitleResourceId: 57 } },
        { id: "13", type: null, info },
        { id: 14, hasSubtitle: true, info: { subtitles: [{ text: "无效" }] } },
        { id: 15, info: { subtitles: [] } },
      ],
    });

    const index = buildMetaResourceIndex(meta);
    expect(index.sound.map((item) => item.hasSubtitles)).toEqual([
      true,
      true,
      false,
    ]);
    expect(index.video.map((item) => item.hasSubtitles)).toEqual([
      true,
      false,
      false,
    ]);
    expect(reads).toBe(1);
  });

  it.each([true, false])(
    "prefers known types and library bindings with legacy links first=%s",
    (legacyFirst) => {
      const meta = makeMeta({
        children: {
          items: [
            makeNode("Sound", "wrong", { resource: 21 }),
            makeNode("Video", "bound", { resource: 21 }),
            makeNode("Video", "picture", { resource: 22 }),
            makeNode("Video", "plain", { resource: 23 }),
          ],
        },
      });
      const info = { subtitles: [{ start: 0, end: 2, text: "旧字幕" }] };
      const legacy = [21, 22, 23].map((id) => ({ id: String(id), info }));
      const typed = [
        { id: 21, type: "video", hasSubtitle: false, info: "{}" },
        { id: 21, type: "video", hasSubtitle: true },
        { id: 22, type: "picture", hasSubtitle: true, info },
        { id: 23, type: "video", hasSubtitle: false, info: "{}" },
      ];
      const resources = [...legacy, ...typed];
      Object.assign(meta, {
        resources: legacyFirst ? resources : resources.reverse(),
      });

      const index = buildMetaResourceIndex(meta);
      expect(index.sound[0].hasSubtitles).toBe(false);
      expect(index.video.map((item) => item.hasSubtitles)).toEqual([
        true,
        false,
        false,
      ]);
    }
  );

  it("indexes embedded cues once per resource, even without a library binding", () => {
    const meta = makeMeta({
      children: {
        items: [
          makeNode("Sound", "audio", { resource: "11" }),
          makeNode("Sound", "reused", { resource: 11 }),
          makeNode("Video", "video", { resource: 12 }),
          makeNode("Video", "wrong-type", { resource: 11 }),
        ],
      },
    });
    const info = {
      subtitles: [{ start: 0, end: 3, text: "讲解", translation: "Guide" }],
    };
    let reads = 0;
    const audio = {
      id: 11,
      type: "audio",
      hasSubtitle: false,
      get info() {
        reads++;
        return JSON.stringify(info);
      },
    };
    Object.assign(meta, {
      resources: [audio, audio, { id: "12", type: "video", info }],
    });

    const index = buildMetaResourceIndex(meta);
    expect(index.sound.map((item) => item.hasSubtitles)).toEqual([true, true]);
    expect(index.video.map((item) => item.hasSubtitles)).toEqual([true, false]);
    expect(reads).toBe(1);
  });

  it("rejects broken or empty inline cues without hiding a valid binding", () => {
    const meta = makeMeta({
      children: {
        items: [1, 2, 3, 4].map((id) =>
          makeNode("Video", String(id), { resource: id })
        ),
      },
    });
    Object.assign(meta, {
      resources: [
        { id: 1, type: "video", info: "{" },
        { id: 2, type: "video", info: { subtitles: [] } },
        {
          id: 3,
          type: "video",
          info: { subtitles: [{ start: 3, end: 1, text: "无效" }] },
        },
        { id: 4, type: "video", hasSubtitle: true, info: "{" },
      ],
    });

    expect(
      buildMetaResourceIndex(meta).video.map((item) => item.hasSubtitles)
    ).toEqual([false, false, false, true]);
  });

  it("uses the current server flag, matching both resource id and media type", () => {
    const meta = makeMeta(
      makeNode(
        "Meta",
        "owner",
        {},
        {
          children: [
            makeNode("Sound", "audio", { resource: "11" }),
            makeNode("Video", "video", { resource: 12 }),
            makeNode("Video", "stale", { resource: 13 }),
            makeNode("Sound", "wrong", { resource: 12 }),
            makeNode("Video", "missing", { resource: 14 }),
          ],
        }
      )
    );
    Object.assign(meta, {
      resources: [
        { id: 11, type: "audio", hasSubtitle: true },
        { id: "12", type: "video", hasSubtitle: true },
        {
          id: 13,
          type: "video",
          hasSubtitle: false,
          info: '{"subtitleResourceId":999}',
        },
        null,
      ],
    });
    const before = JSON.stringify(meta);
    const index = buildMetaResourceIndex(meta);
    expect(index.sound.map((x) => x.hasSubtitles)).toEqual([true, false]);
    expect(index.video.map((x) => x.hasSubtitles)).toEqual([
      true,
      false,
      false,
    ]);
    expect(JSON.stringify(meta)).toBe(before);
  });
  it("skips custom voice commands that have no string UUID", () => {
    expect(
      buildMetaResourceIndex(
        makeMeta({
          type: "Voice",
          parameters: { phrase: "打开", pinyin: "da kai" },
        })
      ).action
    ).toEqual([]);
  });
});
