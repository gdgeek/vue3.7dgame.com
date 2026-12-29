import { afterEach, expect, it, vi } from "vitest";
import { Mesh, MeshStandardMaterial, type WebGLRenderer } from "three";
import { VOXMesh } from "@/assets/js/voxel/VOXLoader.js";
import type { UnityPreviewPayload } from "@/utils/unityPreviewPayload";
import { createWorld, loadAssets, releaseObject } from "@/webxr/scene";
import sample from "../../fixtures/webxr/parity.json";

// MagicaVoxel v150, a 1×1×1 model with one colored voxel using the default palette.
function voxelFile() {
  const buffer = new ArrayBuffer(64);
  const data = new DataView(buffer);
  const chunk = (i: number, tag: string, ...values: number[]) => {
    for (let j = 0; j < 4; j++) data.setUint8(i + j, tag.charCodeAt(j));
    values.forEach((v, j) => data.setUint32(i + 4 + j * 4, v, true));
  };
  chunk(0, "VOX ", 150);
  chunk(8, "MAIN", 0, 44);
  chunk(20, "SIZE", 12, 0, 1, 1, 1);
  chunk(44, "XYZI", 8, 0, 1, 2 << 24);
  return buffer;
}
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["Voxel", { resource: 9 }],
  ["Polygen", { polygen: 9 }],
  ["Polygen", { resource: 9 }],
] as const)(
  "uses the platform VOX decoder and constructs a colored mesh for %s %o",
  async (type, ref) => {
    const entity = {
      type,
      parameters: { uuid: "model", ...ref, transform: { position: { x: 2 } } },
    };
    const payload: UnityPreviewPayload = {
      ...sample,
      protocolVersion: 1,
      sceneType: "verse",
      metas: [
        { ...sample.metas[0], data: { children: { entities: [entity] } } },
      ],
      resources: [
        {
          id: 9,
          type: "voxel",
          file: { url: "https://data.7dgame.com/model.vox" },
        },
      ],
    };
    // Only the network is replaced. Run Three's real FileLoader, VOXLoader
    // and VOXMesh, including face extraction, palette lookup and normals.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(voxelFile()))
    );
    const world = createWorld(payload, vi.fn());
    const ctrl = new AbortController();
    const renderer = {
      extensions: { has: () => false },
    } as unknown as WebGLRenderer;
    try {
      await loadAssets(world, renderer, ctrl.signal, vi.fn());
      const [model] = world.targets.values();
      const mesh = model.object.children[0] as Mesh;
      expect(mesh).toBeInstanceOf(VOXMesh);
      expect(model.object.position.x).toBe(2);
      for (const channel of ["position", "normal", "color"])
        expect(mesh.geometry.getAttribute(channel).count).toBe(36);
      expect((mesh.material as MeshStandardMaterial).vertexColors).toBe(true);
    } finally {
      ctrl.abort();
      releaseObject(world.root);
    }
  }
);
