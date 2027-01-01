import * as T from "three";
import type { RuntimeNode } from "./effects";
import type { Visuals } from "./visuals";

type Cue = { at: number; op: string; duration: number };
type Ramp = { from: number; to: number; start: number; seconds: number };
function value(r: Ramp | undefined, now: number) {
  if (!r) return 0;
  return r.seconds
    ? T.MathUtils.lerp(
        r.from,
        r.to,
        T.MathUtils.clamp((now - r.start) / r.seconds, 0, 1)
      )
    : r.to;
}
const oldPart =
  /(?:^|[^a-z])(?:tube|rim|pipe|nozzle)(?![a-z])|管口|喷口|^(?:tube|pipe|nozzle)rim/i;

// A glTF node may contain several primitive meshes. They form one step.
function part(mesh: T.Mesh, root: T.Object3D, names?: string[]) {
  const ancestors: string[] = [];
  for (let p: T.Object3D | null = mesh; p; p = p.parent) {
    ancestors.push(p.name);
    if (p === root) break;
  }
  if (names?.length) {
    const path = ancestors.slice(0, -1).reverse().join("/") + "/";
    const index = names.findIndex((n) =>
      n.includes("/") ? path.startsWith(n + "/") : ancestors.includes(n)
    );
    return index < 0 ? undefined : String(index).padStart(8, "0");
  }
  return ancestors
    .find((n) => oldPart.test(n))
    ?.toLowerCase()
    .replace(/\d+/g, (n) => n.padStart(12, "0"));
}

export class Exhibit {
  private readonly root: T.Object3D;
  private readonly initial: boolean;
  private readonly fadeTarget: RuntimeNode;
  private readonly queue: Cue[] = [];
  private readonly layers = new T.Group();
  private readonly meshes: {
    source: T.Mesh;
    overlay: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
    order: number;
  }[] = [];
  private count = 0;
  private hologram?: Ramp;
  private sequence?: Ramp;
  private fade?: Ramp;
  private time = 0;
  private opacity = 1;
  private inverse = new T.Matrix4();

  constructor(
    private node: RuntimeNode,
    private visuals: Visuals,
    private report: (message: string) => void,
    public epoch: number
  ) {
    this.root = node.asset ?? node.object;
    this.initial = this.root.visible;
    this.fadeTarget = this.root === node.object ? node : { object: this.root };
    this.layers.name = "WebXR exhibit";
    this.layers.userData.xrDecoration = true;
  }

  schedule(cue: Cue, now: number) {
    this.queue.push(cue);
    this.queue.sort((a, b) => a.at - b.at);
    this.update(now);
  }

  private prepare() {
    if (this.meshes.length) return;
    const sources: { source: T.Mesh; key?: string }[] = [];
    const groups = new Set<string>();
    this.root.traverse((source) => {
      if (!(source instanceof T.Mesh) || source.userData.xrDecoration) return;
      const key = part(source, this.root, this.node.exhibitParts);
      if (key) groups.add(key);
      sources.push({ source, key });
    });
    if (!sources.length) {
      this.report("展品缺少模型网格");
      return;
    }
    const order = [...groups].sort();
    this.count = order.length;
    for (const { source, key } of sources) {
      const material = new T.MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        side: T.DoubleSide,
      });
      const clock = { value: 0 };
      material.userData.clock = clock;
      material.onBeforeCompile = (s) => {
        s.uniforms.xrTime = clock;
        s.vertexShader =
          "varying float xrHeight;\n" +
          s.vertexShader.replace(
            "#include <project_vertex>",
            "#include <project_vertex>\n xrHeight=transformed.y;"
          );
        s.fragmentShader =
          "uniform float xrTime; varying float xrHeight;\n" +
          s.fragmentShader.replace(
            "#include <opaque_fragment>",
            "outgoingLight*=mix(.32,1.,pow(.5+.5*sin(xrHeight*140.-xrTime*5.),4.));\n#include <opaque_fragment>"
          );
      };
      const overlay =
        source instanceof T.SkinnedMesh
          ? new T.SkinnedMesh(source.geometry, material)
          : new T.Mesh(source.geometry, material);
      if (overlay instanceof T.SkinnedMesh && source instanceof T.SkinnedMesh) {
        overlay.bindMode = source.bindMode;
        overlay.bind(source.skeleton, source.bindMatrix);
      }
      overlay.morphTargetInfluences = source.morphTargetInfluences;
      overlay.userData.xrDecoration = overlay.userData.sharedGeometry = true;
      overlay.matrixAutoUpdate = false;
      overlay.raycast = () => {};
      this.layers.add(overlay);
      this.meshes.push({
        source,
        overlay,
        order: key ? order.indexOf(key) : -1,
      });
    }
  }

  private apply({ op, at, duration }: Cue) {
    const start = at ? this.epoch + at : this.time;
    switch (op) {
      case "on":
      case "off":
        if (op === "on") this.prepare();
        this.hologram = {
          from: value(this.hologram, start),
          to: op === "on" ? 1 : 0,
          start,
          seconds: duration,
        };
        break;
      case "rims":
        this.prepare();
        if (!this.count) {
          this.report("展品缺少匹配的部件网格");
          return;
        }
        this.sequence = { from: 0, to: 1, start, seconds: duration };
        break;
      case "clear":
        this.sequence = undefined;
        for (let i = this.queue.length - 1; i >= 0; --i)
          if (this.queue[i]!.op === "rims") this.queue.splice(i, 1);
        break;
      case "fade":
        this.fade = { from: 1 - this.opacity, to: 1, start, seconds: duration };
        break;
    }
  }

  update(now: number) {
    this.time = now;
    while (this.queue.length && this.queue[0]!.at <= now - this.epoch)
      this.apply(this.queue.shift()!);
    if (this.fade) {
      this.opacity = 1 - value(this.fade, now);
      if (this.opacity <= 0) {
        this.root.visible = false;
        this.sequence = this.hologram = this.fade = undefined;
        this.opacity = 1;
      }
      this.visuals.exhibitFade(this.fadeTarget, this.opacity);
    }
    const coverage = value(this.hologram, now);
    const lit = this.sequence
      ? Math.min(
          this.count,
          1 + Math.floor(value(this.sequence, now) * this.count)
        )
      : 0;
    if (!lit && !coverage) {
      this.layers.removeFromParent();
      return;
    }
    if (!this.layers.parent) this.node.object.add(this.layers);
    this.node.object.updateWorldMatrix(true, true);
    this.inverse.copy(this.node.object.matrixWorld).invert();
    for (const { source, overlay, order } of this.meshes) {
      const selected = order >= 0 && order < lit;
      overlay.visible = selected || coverage > 0;
      for (
        let p: T.Object3D | null = source;
        p && p !== this.node.object;
        p = p.parent
      )
        if (!p.visible) overlay.visible = false;
      if (!overlay.visible) continue;
      overlay.matrix.multiplyMatrices(this.inverse, source.matrixWorld);
      overlay.matrixWorldNeedsUpdate = true;
      overlay.material.color.setHex(selected ? 0xffb95c : 0x53f6ff);
      overlay.material.userData.clock.value = now;
      overlay.material.opacity =
        (selected ? 0.94 : coverage * 0.8) * this.opacity;
    }
  }

  dispose() {
    this.layers.removeFromParent();
    this.root.visible = this.initial;
    this.visuals.exhibitFade(this.fadeTarget, 1);
    for (const { overlay } of this.meshes) overlay.material.dispose();
    this.meshes.length = this.queue.length = 0;
  }
}
