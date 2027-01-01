import * as T from "three";
import type { RuntimeNode } from "./effects";

type Transition = {
  from: number;
  to: number;
  time: number;
  seconds: number;
  kind: string;
  direction: number;
  finish: () => void;
};
type FloatMotion = {
  height: number;
  period: number;
  phase: number;
  base?: number;
  displayed?: number;
};
type Glow = { color: T.Color; strength: number };
type Surface = {
  mesh: T.Mesh;
  original: T.Material | T.Material[];
  copies: T.Material[];
};
// Parent and child nodes can affect the same mesh. Each effect starts from
// the authored material, never another node's injected shader. When a layer
// ends out of order, restore the most recent surviving layer.
const layers = new WeakMap<T.Mesh, Surface[]>();
const finite = (x: unknown) =>
  typeof x === "number" && Number.isFinite(x) ? x : 0;

// Work on private material instances. A glTF mesh, picture or video can share
// its textures with other nodes. Never modify the source material or decoder.
class Appearance {
  private surfaces: Surface[] = [];
  private uniforms = {
    xrFade: { value: 1 },
    xrReveal: { value: 1 },
    xrDirection: { value: 0 },
    xrClock: { value: 0 },
    xrGlow: { value: new T.Color(0) },
    xrLocal: { value: new T.Matrix4() },
    xrMin: { value: new T.Vector3() },
    xrExtent: { value: new T.Vector3(1, 1, 1) },
  };
  constructor(private root: T.Object3D) {}
  attach(tint?: T.Color) {
    if (this.surfaces.length) return;
    const u = this.uniforms;
    const bounds = new T.Box3();
    this.root.updateWorldMatrix(true, true);
    u.xrLocal.value.copy(this.root.matrixWorld).invert();
    const clone = (original: T.Material) => {
      const m = original.clone();
      if (tint) {
        if ("emissive" in m && m.emissive instanceof T.Color)
          m.emissive.add(tint);
        else if ("color" in m && m.color instanceof T.Color) m.color.add(tint);
      }
      const previous = original.onBeforeCompile;
      m.customProgramCacheKey = () =>
        original.customProgramCacheKey() + "-xr-reveal-flow";
      m.onBeforeCompile = (s, r) => {
        previous.call(m, s, r);
        Object.assign(s.uniforms, u);
        s.vertexShader =
          "varying vec3 xrPoint; uniform mat4 xrLocal;\n" +
          s.vertexShader.replace(
            "#include <project_vertex>",
            `#include <project_vertex>
          xrPoint=(xrLocal*modelMatrix*vec4(transformed,1.)).xyz;`
          );
        s.fragmentShader =
          `varying vec3 xrPoint;
        uniform vec3 xrGlow,xrExtent,xrMin;
        uniform float xrFade,xrReveal,xrDirection,xrClock;
        ` +
          s.fragmentShader.replace(
            "#include <opaque_fragment>",
            `
          vec3 unitPos=clamp((xrPoint-xrMin)/xrExtent,0.,1.);
          float radius=length(unitPos.xy-0.5)*1.41421356;
          float axis=xrDirection==0.?unitPos.x:xrDirection==4.?1.-unitPos.x:
            xrDirection==1.?unitPos.y:xrDirection==3.?1.-unitPos.y:xrDirection==2.?radius:1.-radius;
          if(xrReveal<1.){
            float edge=xrReveal-axis;
            if(edge<0.) discard;
            outgoingLight+=vec3(1.,0.48,0.09)*(1.-smoothstep(0.,0.045,edge));
          }
          float band=fract(unitPos.y-unitPos.x*0.24-xrClock*0.53);
          outgoingLight+=xrGlow*(0.08+pow(max(0.,1.-abs(band-0.5)*3.5),2.));
          diffuseColor.a*=xrFade;
          #include <opaque_fragment>`
          );
      };
      return m;
    };
    this.root.traverse((mesh) => {
      if (!(mesh instanceof T.Mesh) || mesh.userData.xrDecoration) return;
      const stack = layers.get(mesh) ?? [];
      const original: T.Material | T.Material[] =
        stack[0]?.original ?? mesh.material;
      const copies = (Array.isArray(original) ? original : [original]).map(
        clone
      );
      const entry = { mesh, original, copies };
      stack.push(entry);
      layers.set(mesh, stack);
      this.surfaces.push(entry);
      mesh.material = Array.isArray(original) ? copies : copies[0]!;
      const g = mesh.geometry as T.BufferGeometry;
      if (!g.boundingBox) g.computeBoundingBox();
      if (g.boundingBox)
        bounds.union(
          g.boundingBox
            .clone()
            .applyMatrix4(
              new T.Matrix4().multiplyMatrices(
                u.xrLocal.value,
                mesh.matrixWorld
              )
            )
        );
    });
    if (!bounds.isEmpty()) {
      u.xrMin.value.copy(bounds.min);
      bounds
        .getSize(u.xrExtent.value)
        .max(new T.Vector3(0.0001, 0.0001, 0.0001));
    }
  }
  update(
    dt: number,
    fade: number,
    reveal: number,
    dir: number,
    glow?: Glow,
    tint?: T.Color
  ) {
    this.attach(tint);
    const u = this.uniforms;
    this.root.updateWorldMatrix(true, false);
    u.xrLocal.value.copy(this.root.matrixWorld).invert();
    u.xrClock.value += dt;
    u.xrGlow.value.set(0);
    if (glow) u.xrGlow.value.copy(glow.color).multiplyScalar(glow.strength);
    u.xrFade.value = fade;
    u.xrReveal.value = reveal;
    u.xrDirection.value = dir;
    for (const { original, copies } of this.surfaces)
      copies.forEach((m, i) => {
        const source = Array.isArray(original) ? original[i]! : original;
        const transparent = fade < 1 || source.transparent;
        if (transparent !== m.transparent) {
          m.transparent = transparent;
          m.needsUpdate = true;
        }
        m.depthWrite = fade === 1 && source.depthWrite;
      });
  }
  restore() {
    for (const entry of this.surfaces) {
      const { mesh, original, copies } = entry;
      const stack = layers.get(mesh)!;
      stack.splice(stack.indexOf(entry), 1);
      const top = stack.at(-1);
      if (!top) layers.delete(mesh);
      mesh.material = top
        ? Array.isArray(original)
          ? top.copies
          : top.copies[0]!
        : original;
      copies.forEach((m) => m.dispose());
    }
    this.surfaces = [];
  }
}

export class Visuals {
  private motions = new Map<RuntimeNode, FloatMotion>();
  private effects = new Map<
    RuntimeNode,
    {
      appearance: Appearance;
      scale: T.Vector3;
      transition?: Transition;
      glow?: Glow;
      tint?: T.Color;
      exhibit?: number;
      amount: number;
    }
  >();
  private state(node: RuntimeNode) {
    if (!this.effects.has(node))
      this.effects.set(node, {
        appearance: new Appearance(node.object),
        scale: node.object.scale.clone(),
        amount: node.object.visible ? 1 : 0,
      });
    return this.effects.get(node)!;
  }
  exhibitFade(node: RuntimeNode, opacity: number) {
    if (opacity === 1 && !this.effects.has(node)) return;
    this.state(node).exhibit = opacity === 1 ? undefined : opacity;
    this.render(node, 0);
  }
  highlight(node: RuntimeNode, tint?: T.Color) {
    const state = this.state(node);
    state.appearance.restore();
    state.tint = tint;
    this.render(node, 0);
  }
  glow(node: RuntimeNode, on: boolean, color: unknown, brightness: unknown) {
    const state = this.state(node);
    const hex =
      typeof color === "string" && /^#[a-f0-9]{6}$/i.test(color)
        ? color
        : "#ffb65f";
    state.glow = on
      ? {
          color: new T.Color(hex),
          strength: T.MathUtils.clamp(finite(brightness ?? 100) / 100, 0, 1),
        }
      : undefined;
    this.render(node, 0);
  }
  visibility(
    node: RuntimeNode,
    on: boolean,
    args: unknown[],
    finish: () => void
  ) {
    const s = this.state(node);
    const seconds = finite(args[2]);
    const kind = String(args[3] ?? "fade");
    if (s.transition?.kind === "scale") node.object.scale.copy(s.scale);
    else s.scale.copy(node.object.scale);
    if (!s.transition) s.amount = node.object.visible ? 1 : 0;
    const to = on ? 1 : 0;
    s.transition = undefined;
    if (seconds <= 0 || s.amount === to) {
      s.amount = to;
      finish();
      this.render(node, 0);
      return;
    }
    node.object.visible = true;
    s.transition = {
      from: s.amount,
      to,
      time: 0,
      seconds,
      kind,
      direction: finite(args[on ? 4 : 5]),
      finish,
    };
    this.render(node, 0);
  }
  private render(node: RuntimeNode, dt: number) {
    const s = this.effects.get(node);
    if (!s) return;
    const t = s.transition;
    if (t) {
      t.time += dt;
      const progress = Math.min(1, t.time / t.seconds);
      s.amount = T.MathUtils.lerp(t.from, t.to, progress);
      if (t.kind === "scale")
        node.object.scale
          .copy(s.scale)
          .multiplyScalar(Math.max(0.0001, s.amount));
      if (progress >= 1) {
        if (t.kind === "scale") node.object.scale.copy(s.scale);
        s.transition = undefined;
        t.finish();
      }
    }
    const anim = s.transition;
    if (s.exhibit === undefined && !anim && !s.glow && !s.tint) {
      s.appearance.restore();
      this.effects.delete(node);
      return;
    }
    if (
      s.exhibit === undefined &&
      !s.tint &&
      !s.glow &&
      anim?.kind === "scale"
    ) {
      s.appearance.restore();
      return;
    }
    const dissolve = anim?.kind === "dissolve";
    const direction = anim?.direction ?? 0;
    // A hide removes fragments starting from the selected edge.
    const reverse = [4, 3, 5, 1, 0, 2];
    s.appearance.update(
      dt,
      (s.exhibit ?? 1) *
        (anim && !dissolve && anim.kind !== "scale" ? s.amount : 1),
      dissolve ? s.amount : 1,
      anim?.to === 0 ? (reverse[direction] ?? 0) : direction,
      s.glow,
      s.tint
    );
  }
  float(node: RuntimeNode, height: unknown, period: unknown) {
    this.removeOffset(node);
    this.motions.delete(node);
    if (finite(height) > 0 && finite(period) > 0)
      this.motions.set(node, {
        height: finite(height) / 100,
        period: finite(period),
        phase: 0,
      });
  }
  removeOffset(node: RuntimeNode) {
    const m = this.motions.get(node);
    if (m && m.base !== undefined && node.object.position.y === m.displayed)
      node.object.position.y = m.base;
    if (m) m.displayed = undefined;
  }
  beforeFrame() {
    for (const node of this.motions.keys()) this.removeOffset(node);
  }
  update(dt: number) {
    for (const node of this.effects.keys()) this.render(node, dt);
    for (const [node, m] of this.motions) {
      if (!node.object.visible) {
        m.phase = 0;
        continue;
      }
      m.phase = (m.phase + dt / m.period) % 1;
      m.base = node.object.position.y;
      m.displayed = m.base + m.height * Math.sin(m.phase * Math.PI * 2);
      node.object.position.y = m.displayed;
    }
  }
  dispose() {
    this.beforeFrame();
    this.motions.clear();
    for (const [node, state] of this.effects) {
      if (state.transition?.kind === "scale")
        node.object.scale.copy(state.scale);
      state.appearance.restore();
    }
    this.effects.clear();
  }
}
