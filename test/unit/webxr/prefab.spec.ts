import * as T from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { attachPhototype, type PrefabEffect } from "@/webxr/prefab";
import type { Point } from "@/webxr/scene";

function fixture(index: string, params: Record<string, unknown> = {}) {
  const type = index === "candy" ? "candy" : "particle";
  const point: Point & { prefabEffect?: PrefabEffect } = {
    object: new T.Group(),
    index: "instance",
    uuid: "node",
    kind: "phototype",
    triggers: [],
    data: { data: { type, context: JSON.stringify({ index, ...params }) } },
  };
  const report = vi.fn();
  const abort = new AbortController();
  const attach = (models?: Map<string, Blob>) =>
    attachPhototype(point, report, abort.signal, models);
  return { point, report, attach, abort };
}

// A self-contained glTF triangle. Supply arrayBuffer just as a local file does,
// even in environments where jsdom does not expose Blob.arrayBuffer.
function model() {
  const json = JSON.stringify({
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: "VEC3",
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
    ],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    buffers: [{ byteLength: 36 }],
  });
  const padded = json.padEnd(Math.ceil(json.length / 4) * 4);
  const bytes = new ArrayBuffer(28 + padded.length + 36);
  new Uint32Array(bytes, 0, 5).set([
    0x46546c67,
    2,
    bytes.byteLength,
    padded.length,
    0x4e4f534a,
  ]);
  new Uint8Array(bytes, 20, padded.length).set(
    new TextEncoder().encode(padded)
  );
  new Uint32Array(bytes, 20 + padded.length, 2).set([36, 0x004e4942]);
  new Float32Array(bytes, 28 + padded.length).set([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  return Object.assign(new Blob(), { arrayBuffer: async () => bytes });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function files(keys: string[]) {
  const revoke = vi.fn(),
    play = vi.fn().mockResolvedValue(undefined),
    pause = vi.fn();
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = vi.fn(() => "blob:local");
      static revokeObjectURL = revoke;
    }
  );
  vi.stubGlobal(
    "Audio",
    class {
      play = play;
      pause = pause;
      removeAttribute() {}
      load() {}
    }
  );
  const decode = vi
    .spyOn(T.TextureLoader.prototype, "loadAsync")
    .mockResolvedValue(new T.Texture());
  const parse = vi
    .spyOn(FBXLoader.prototype, "parse")
    .mockImplementation(function (this: FBXLoader) {
      expect(
        this.manager.resolveURL("https://untrusted.example/file.jpg")
      ).toMatch(/^data:image/);
      return new T.Group().add(
        new T.Mesh(new T.BoxGeometry(1, 2, 3), new T.MeshBasicMaterial())
      );
    });
  const resources = new Map(keys.map((k) => [k, model()]));
  return { resources, play, pause, revoke, decode, parse };
}

describe("Unity Phototype local effects", () => {
  it("shares the original glow textures and cylinder across instances per preview", async () => {
    const { resources, parse, decode } = files([
      "Circle_10.png",
      "Circle_16.png",
      "Glow_9.png",
      "Light_5.png",
      "Cylinder_1.FBX",
    ]);
    const first = fixture("glow");
    const second = fixture("yellowglow");
    const results = await Promise.all(
      [first, second].map(({ point, report }) =>
        attachPhototype(point, report, first.abort.signal, resources)
      )
    );
    expect(results).toEqual([true, true]);
    expect(parse).toHaveBeenCalledOnce();
    expect(decode).toHaveBeenCalledTimes(4);
    const [outer, , cylinder] = first.point.object.children[0]
      .children as T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>[];
    expect(outer.material.map).toBeTruthy();
    expect(cylinder.geometry.name).toBe("Cylinder_1.FBX");
    expect(first.report).toHaveBeenCalledWith(
      expect.stringContaining("已载入原始粒子素材")
    );
    first.abort.abort();
  });
  it("uses the four authored FBX models in prefab order and releases both sounds on abort", async () => {
    const { resources, play, pause, revoke, parse } = files([
      "candy-in",
      "candy-out",
      ...[0, 1, 2, 3].flatMap((i) => [
        "candy-" + i + ".fbx",
        "candy-" + i + ".jpg",
      ]),
    ]);
    const { point, attach, abort } = fixture("candy");
    vi.spyOn(T.MathUtils, "randInt")
      .mockReturnValueOnce(9)
      .mockReturnValueOnce(6);
    expect(await attach(resources)).toBe(true);
    const models = point.object.children[0].children;
    expect(models).toHaveLength(4);
    expect(models.filter((m) => m.visible).map((m) => m.name)).toEqual([
      "Item1",
    ]);
    expect(parse).toHaveBeenCalledTimes(4);
    expect(point.prefabEffect!.touch!()).toBe(true);
    expect(play).toHaveBeenCalledOnce();
    point.prefabEffect!.update(2.15);
    expect(point.object.children[0].scale.x).toBeCloseTo(0.234375);
    expect(play).toHaveBeenCalledTimes(2);
    expect(models.filter((m) => m.visible).map((m) => m.name)).toEqual([
      "Item2",
    ]);
    abort.abort();
    expect(pause).toHaveBeenCalledTimes(2);
    expect(revoke).toHaveBeenCalledTimes(6);
    expect(point.prefabEffect!.touch!()).toBe(false);
  });
  it("retains a visible fallback when a bundled particle texture fails to decode", async () => {
    const { resources, decode } = files(["Circle_17.png"]);
    decode.mockRejectedValueOnce(Error("broken image"));
    const { point, attach, report } = fixture("wave");
    expect(await attach(resources)).toBe(true);
    expect(
      (point.object.children[0].children[0] as T.Mesh).geometry
    ).toBeInstanceOf(T.RingGeometry);
    expect(report).toHaveBeenCalledWith(expect.stringContaining("简化外观"));
  });

  it.each(["glow", "yellowglow"])(
    "animates %s only while its parent is active",
    async (name) => {
      const { point, report, attach } = fixture(name);
      expect(await attach()).toBe(true);
      expect(report).toHaveBeenCalledWith(
        expect.stringContaining("近似还原 Phototype 特效 " + name)
      );
      const group = point.object.children[0];
      const [outer, inner, column] = group.children as T.Mesh<
        T.BufferGeometry,
        T.MeshBasicMaterial
      >[];
      expect(outer.material.color.r > outer.material.color.b).toBe(
        name === "yellowglow"
      );
      expect(column.material.color.r > column.material.color.b).toBe(
        name === "yellowglow"
      );
      const phase = outer.rotation.z;
      const reverse = inner.rotation.z;
      const spark = group.children[3];
      expect(spark.visible).toBe(false);
      point.prefabEffect!.update(0.25);
      expect(outer.rotation.z - phase).toBeCloseTo(-Math.PI / 16);
      expect(inner.rotation.z - reverse).toBeCloseTo(Math.PI / 16);
      expect(spark.visible).toBe(true);
      expect(spark.position.y).toBeCloseTo(3.16 - 0.05 * 0.7);
      expect(
        Math.hypot(spark.position.x, spark.position.z)
      ).toBeLessThanOrEqual(2);
      point.object.visible = false;
      point.prefabEffect!.update(0.25);
      expect(spark.position.y).toBeCloseTo(3.16 - 0.05 * 0.7);
      expect(outer.rotation.z - phase).toBeCloseTo(-Math.PI / 16);
    }
  );

  it("uses the Unity simulation speed for the wave's lifetime, size and opacity", async () => {
    const { point, attach } = fixture("WAVE");
    expect(await attach()).toBe(true);
    const ring = point.object.children[0].children[0] as T.Mesh<
      T.BufferGeometry,
      T.MeshBasicMaterial
    >;
    point.prefabEffect!.update(1.25);
    expect(ring.scale.x).toBeCloseTo(4.979, 2);
    expect(ring.material.opacity).toBeCloseTo(0.235, 2);
    point.prefabEffect!.update(1.3);
    expect(ring.visible).toBe(false);
    point.prefabEffect!.update(1 / (1.8 * 0.2) - 1.3);
    expect(ring.scale.x).toBeCloseTo(4.979, 2);
    expect(ring.visible).toBe(true);
  });

  it("rotates the local candy and ignores repeated touches until its two-second respawn", async () => {
    const { point, attach } = fixture("candy", { rotate_speed: 2 });
    expect(await attach()).toBe(true);
    expect(point.action).toMatchObject({
      uuid: point.uuid,
      index: point.index,
      name: "touch",
    });
    const item = point.object.children[0];
    const effect = point.prefabEffect!;
    effect.update(1);
    expect(item.rotation.y).toBeCloseTo(-Math.PI / 9);
    expect(effect.touch!()).toBe(true);
    effect.update(0.05);
    expect(item.scale.x).toBeCloseTo(0.765625);
    effect.update(0.05);
    expect(item.scale.x).toBeCloseTo(0);
    effect.update(1.89);
    expect(effect.touch!()).toBe(false);
    effect.update(0.31);
    expect(item.scale.x).toBeCloseTo(1);
    expect(effect.touch!()).toBe(true);
  });

  it("uses the allowlisted GLB, world center, scaled speed and ten-second scan radius", async () => {
    const { point, attach } = fixture("xinglin");
    point.object.position.set(1, 2, 3);
    point.object.scale.setScalar(2);
    expect(await attach(new Map([["xinglin", model()]]))).toBe(true);
    const mesh = point.object.getObjectByProperty("isMesh", true) as T.Mesh<
      T.BufferGeometry,
      T.ShaderMaterial
    >;
    const { center, width, radius } = mesh.material.uniforms;
    expect(center.value.toArray()).toEqual([1, 4, 3]);
    expect(width.value).toBeCloseTo(0.64);
    point.prefabEffect!.update(2);
    expect(radius.value).toBeCloseTo(1.28);
    point.prefabEffect!.update(8.1);
    expect(radius.value).toBe(0);
  });

  it("leaves missing, unregistered or corrupt models to the existing warning path", async () => {
    expect(await fixture("lunan").attach()).toBe(false);
    expect(await fixture("normal").attach(new Map([["normal", model()]]))).toBe(
      false
    );
    const { attach, point } = fixture("kaifu");
    expect(await attach(new Map([["kaifu", new Blob()]]))).toBe(false);
    expect(point.object.children).toHaveLength(0);
  });

  it("does not attach anything to an aborted preview", async () => {
    const { abort, attach, point } = fixture("wave");
    abort.abort();
    await expect(attach()).rejects.toMatchObject({ name: "AbortError" });
    expect(point.object.children).toHaveLength(0);
  });
});
