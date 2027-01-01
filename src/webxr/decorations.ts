import * as T from "three";
import type { RuntimeNode } from "./effects";
import type { Visuals } from "./visuals";

type Effect = { root: T.Group; step: (time: number) => boolean; time: number };
type Exhibit = {
  initial: boolean;
  time: number;
  queue: { at: number; op: string; duration: number }[];
};

function dimensions(root: T.Object3D) {
  root.updateWorldMatrix(true, true);
  const inv = root.matrixWorld.clone().invert(),
    box = new T.Box3();
  root.traverse((child) => {
    if (!(child instanceof T.Mesh) || child.userData.xrDecoration) return;
    const geometry = child.geometry as T.BufferGeometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (geometry.boundingBox)
      box.union(
        geometry.boundingBox
          .clone()
          .applyMatrix4(
            new T.Matrix4().multiplyMatrices(inv, child.matrixWorld)
          )
      );
  });
  const center = box.getCenter(new T.Vector3()),
    size = box.getSize(new T.Vector3());
  return { center, size, radius: Math.max(0.1, size.x, size.y, size.z) * 0.6 };
}
function release(root: T.Group) {
  root.removeFromParent();
  root.traverse((child) => {
    if (child instanceof T.Mesh || child instanceof T.Points) {
      if (!child.userData.sharedGeometry) child.geometry.dispose();
      child.material.dispose();
    }
  });
}
function mark(child: T.Object3D) {
  child.userData.xrDecoration = true;
  child.raycast = () => {};
}

export class Decorations {
  private effects = new Map<RuntimeNode, Map<string, Effect>>();
  private exhibits = new Map<RuntimeNode, Exhibit>();
  constructor(
    private report: (message: string) => void,
    private visuals: Visuals
  ) {}
  private stop(node: RuntimeNode, key: string) {
    const effects = this.effects.get(node);
    const effect = effects?.get(key);
    if (!effect) return;
    release(effect.root);
    effects!.delete(key);
    if (!effects!.size) this.effects.delete(node);
  }
  private add(
    node: RuntimeNode,
    key: string,
    root: T.Group,
    step: Effect["step"]
  ) {
    this.stop(node, key);
    if (!this.effects.has(node)) this.effects.set(node, new Map());
    this.effects.get(node)!.set(key, { root, step, time: 0 });
    root.name = "WebXR " + key;
    root.traverse(mark);
    node.object.add(root);
    step(0);
  }
  play(node: RuntimeNode, key: string) {
    if (key.startsWith("exhibit:")) return this.schedule(node, key);
    const stop: Record<string, string> = {
      stopOrbit: "orbit",
      oceanOff: "oceanOn",
      timeGateOff: "timeGateOn",
    };
    if (Object.hasOwn(stop, key)) return this.stop(node, stop[key]!);
    if (
      !["orbit", "gather", "scatter", "rise", "oceanOn", "timeGateOn"].includes(
        key
      )
    ) {
      this.report("不支持的节点特效 " + key);
      return;
    }
    const { center, size, radius: r } = dimensions(node.object);
    const root = new T.Group();
    root.position.copy(center);
    if (key === "oceanOn" || key === "timeGateOn") {
      const ocean = key === "oceanOn";
      if (ocean) {
        root.rotation.x = -Math.PI / 2;
        root.position.y -= size.y / 2;
      } else {
        root.scale.set(
          size.x ? size.x / (2 * r) : 1,
          size.y ? size.y / (2 * r) : 1,
          1
        );
        root.position.z += 0.002;
      }
      const rings = Array.from({ length: 4 }, (_, i) => {
        const mesh = new T.Mesh(
          new T.RingGeometry(r * (i === 0 && !ocean ? 0.95 : 0.986), r, 96),
          new T.MeshBasicMaterial({
            color: i % 2 ? 0x66ebff : 0x488bff,
            transparent: true,
            side: T.DoubleSide,
            blending: T.AdditiveBlending,
            depthWrite: false,
          })
        );
        root.add(mesh);
        return mesh;
      });
      this.add(node, key, root, (t) => {
        rings.forEach((ring, i) => {
          const u = (t * 0.44 + i / 4) % 1;
          ring.scale.setScalar(
            ocean ? 0.2 + u * 1.5 : i === 0 ? 1 : 1 + u * 0.16
          );
          ring.material.opacity =
            !ocean && i === 0 ? 0.9 : Math.sin(u * Math.PI) * 0.72;
        });
        return false;
      });
      return;
    }
    const count = 96;
    const geometry = new T.BufferGeometry();
    const pos = new T.Float32BufferAttribute(new Float32Array(count * 3), 3);
    geometry.setAttribute("position", pos);
    const mat = new T.PointsMaterial({
      color: 0xffce7e,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      size: r * 0.035,
    });
    const cloud = new T.Points(geometry, mat);
    cloud.frustumCulled = false;
    root.add(cloud);
    this.add(node, key, root, (t) => {
      const progress = Math.min(1, t / 1.5),
        orbit = key === "orbit";
      mat.opacity = orbit ? 0.94 : Math.sin(progress * Math.PI);
      for (let i = 0; i < count; i++) {
        const a = i * 2.39996 + t * (orbit ? 1.8 : 0.8);
        const y = ((i + 0.5) * 2) / count - 1,
          k = Math.sqrt(1 - y * y);
        const d =
          r *
          (orbit
            ? 1
            : key === "scatter"
              ? progress * 1.9
              : key === "gather"
                ? (1 - progress) * 1.9
                : 0.7);
        pos.setXYZ(
          i,
          Math.cos(a) * d * k,
          key === "rise"
            ? r * (progress * 2 - 1 + y * 0.5)
            : y * d * (orbit ? 0.52 : 1),
          Math.sin(a) * d * k
        );
      }
      pos.needsUpdate = true;
      return !orbit && progress >= 1;
    });
  }
  private schedule(node: RuntimeNode, key: string) {
    const [, op, delay, duration] = key.split(":");
    if (!op || !["on", "off", "rims", "clear", "fade", "reset"].includes(op))
      return;
    if (op === "reset") {
      const initial = this.exhibits.get(node)?.initial;
      this.exhibits.delete(node);
      this.stop(node, "on");
      this.stop(node, "rims");
      if (initial !== undefined)
        this.visuals.visibility(node, initial, [], () => {
          node.object.visible = initial;
        });
      return;
    }
    if (!this.exhibits.has(node))
      this.exhibits.set(node, {
        time: 0,
        initial: node.object.visible,
        queue: [],
      });
    const entry = this.exhibits.get(node)!;
    entry.queue.push({
      op,
      at: entry.time + T.MathUtils.clamp(Number(delay) || 0, 0, 3600),
      duration: T.MathUtils.clamp(Number(duration) || 0, 0, 60),
    });
    entry.queue.sort((a, b) => a.at - b.at);
  }
  private exhibit(
    node: RuntimeNode,
    op: string,
    duration: number,
    entry: Exhibit
  ) {
    if (op === "clear") {
      entry.queue = entry.queue.filter((e) => e.op !== "rims");
      this.stop(node, "rims");
      return;
    }
    if (op === "fade") {
      this.visuals.visibility(node, false, [null, null, duration], () => {
        node.object.visible = false;
        this.stop(node, "on");
        this.stop(node, "rims");
      });
      return;
    }
    if (op === "off" && (!duration || !this.effects.get(node)?.has("on"))) {
      this.stop(node, "on");
      return;
    }
    const rims = op === "rims";
    const source: T.Mesh[] = [];
    node.object.traverse((mesh) => {
      if (!(mesh instanceof T.Mesh) || mesh.userData.xrDecoration) return;
      if (!rims || /tube|rim|pipe|nozzle|管口|喷口/i.test(mesh.name))
        source.push(mesh);
    });
    if (!source.length) {
      this.report(rims ? "展品缺少命名的管口网格" : "展品缺少模型网格");
      return;
    }
    if (rims)
      source.sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true })
      );
    const root = new T.Group();
    const overlays = source.map((mesh) => {
      const material = new T.MeshBasicMaterial({
        color: rims ? 0xffb95c : 0x53f6ff,
        wireframe: !rims,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const overlay = new T.Mesh(mesh.geometry, material);
      overlay.userData.sharedGeometry = true;
      overlay.matrixAutoUpdate = false;
      root.add(overlay);
      return overlay;
    });
    this.add(node, rims ? "rims" : "on", root, (t) => {
      node.object.updateWorldMatrix(true, true);
      const inverse = node.object.matrixWorld.clone().invert();
      const u = duration ? Math.min(1, t / duration) : 1;
      overlays.forEach((mesh, i) => {
        mesh.matrix.multiplyMatrices(inverse, source[i]!.matrixWorld);
        mesh.matrixWorldNeedsUpdate = true;
        mesh.material.opacity = rims
          ? u * source.length >= i
            ? 0.92
            : 0
          : (0.68 + 0.2 * Math.sin(5 * t)) * (op === "off" ? 1 - u : u);
      });
      return op === "off" && u >= 1;
    });
  }
  update(dt: number) {
    for (const [node, entry] of this.exhibits) {
      entry.time += dt;
      while (entry.queue.length && entry.queue[0]!.at <= entry.time) {
        const e = entry.queue.shift()!;
        this.exhibit(node, e.op, e.duration, entry);
      }
    }
    for (const [node, effects] of this.effects)
      for (const [key, fx] of effects) {
        if (fx.step((fx.time += dt))) this.stop(node, key);
      }
  }
  dispose() {
    for (const effects of this.effects.values())
      for (const fx of effects.values()) release(fx.root);
    this.effects.clear();
    this.exhibits.clear();
  }
}
