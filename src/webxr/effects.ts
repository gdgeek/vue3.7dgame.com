import * as THREE from "three";
import { applyUnityLocalRotationDelta } from "@/components/ScenePlayer/unityRotation";

export interface RuntimeNode {
  object: THREE.Object3D;
  media?: HTMLMediaElement;
  clips?: THREE.AnimationClip[];
  tooltip?: THREE.Object3D;
  rotate?: { speed: { x: number; y: number; z: number }; isRotating: boolean };
  movable?: boolean;
  release?: () => void;
  text?: (value: string) => void;
}

export interface EffectOperation {
  op: string;
  args: unknown[];
}

type Ref = { index: string; uuid: string };
type Tick = (seconds: number) => boolean;
type Highlight = {
  mesh: THREE.Mesh;
  original: THREE.Material | THREE.Material[];
};
type Playback = {
  media: HTMLMediaElement;
  loop: boolean;
  volume: number;
  pausedAt?: number;
  fade?: (delta: number) => void;
  request: number;
};
type Animation = {
  mixer: THREE.AnimationMixer;
  active?: THREE.AnimationAction;
};

function active(object: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = object; o; o = o.parent) {
    if (!o.visible) return false;
  }
  return true;
}

// ObjectManager.getHandler first uses the exact instance, including inactive
// nodes. Only Unity's web preview falls back to the first active UUID match.
export function resolvePreviewHandler(
  instances: ReadonlyMap<string, ReadonlyMap<string, RuntimeNode>>,
  index: string,
  uuid: string
) {
  if (!uuid) return;
  const exact = instances.get(index)?.get(uuid);
  if (exact) return exact;
  let first: RuntimeNode | undefined;
  for (const nodes of instances.values()) {
    const candidate = nodes.get(uuid);
    if (!candidate) continue;
    if (active(candidate.object)) return candidate;
    first ??= candidate;
  }
  return first;
}

function number(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function vector(value: unknown, fallback = 0): THREE.Vector3 {
  const v = value as Partial<THREE.Vector3> | undefined;
  return new THREE.Vector3(
    number(v?.x, fallback),
    number(v?.y, fallback),
    number(v?.z, fallback)
  );
}

// GDGeek.Easing maps the default EaseIn/Out family to sine curves.
function bounce(t: number) {
  if (t < 1 / 2.75) return 7.5625 * t ** 2;
  if (t < 2 / 2.75) return 7.5625 * (t - 1.5 / 2.75) ** 2 + 0.75;
  if (t < 2.5 / 2.75) return 7.5625 * (t - 2.25 / 2.75) ** 2 + 0.9375;
  return 7.5625 * (t - 2.625 / 2.75) ** 2 + 0.984375;
}

export function ease(mode: unknown, t: number): number {
  switch (mode) {
    case "EASE_IN":
      return 1 - Math.cos((Math.PI * t) / 2);
    case "EASE_OUT":
      return Math.sin((Math.PI * t) / 2);
    case "EASE_IN_OUT":
      return (1 - Math.cos(Math.PI * t)) / 2;
    case "BOUNCE_IN":
      return 1 - bounce(1 - t);
    case "BOUNCE_OUT":
      return bounce(t);
    case "BOUNCE_IN_OUT":
      return t < 0.5
        ? (1 - bounce(1 - 2 * t)) / 2
        : (1 + bounce(2 * t - 1)) / 2;
    default:
      return t;
  }
}

function localTween(object: THREE.Object3D, value: unknown) {
  const data = value as {
    position?: unknown;
    rotate?: unknown;
    scale?: unknown;
  };
  const start = object.position.clone(),
    from = object.quaternion.clone(),
    size = object.scale.clone();
  const goal = vector(data?.position),
    angles = vector(data?.rotate).multiplyScalar(Math.PI / 180),
    scale = vector(data?.scale, 1);
  // Platform data and Three use the same handedness. Only Unity mirrors X on input.
  const rotation = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(angles.x, angles.y, angles.z, "XYZ")
  );
  const sign = from.dot(rotation) < 0 ? -1 : 1;
  return (t: number) => {
    object.position.lerpVectors(start, goal, t);
    object.scale.lerpVectors(size, scale, t);
    // TweenTransformData uses normalized Quaternion.Lerp, unlike TweenTransform.
    object.quaternion
      .set(
        from.x * (1 - t) + rotation.x * sign * t,
        from.y * (1 - t) + rotation.y * sign * t,
        from.z * (1 - t) + rotation.z * sign * t,
        from.w * (1 - t) + rotation.w * sign * t
      )
      .normalize();
  };
}

function worldTween(object: THREE.Object3D, target: THREE.Object3D) {
  const start = object.getWorldPosition(new THREE.Vector3());
  const rotation = object.getWorldQuaternion(new THREE.Quaternion());
  const scale = object.getWorldScale(new THREE.Vector3());
  const v = new THREE.Vector3(),
    q = new THREE.Quaternion();
  // The destination may move while the task runs.
  return (t: number) => {
    object.position.lerpVectors(start, target.getWorldPosition(v), t);
    object.quaternion.slerpQuaternions(
      rotation,
      target.getWorldQuaternion(q),
      t
    );
    object.scale.lerpVectors(scale, target.getWorldScale(v), t);
    if (object.parent) {
      object.parent.worldToLocal(object.position);
      object.quaternion.premultiply(
        object.parent.getWorldQuaternion(q).invert()
      );
      object.parent.getWorldScale(v);
      object.scale.set(
        v.x ? object.scale.x / v.x : 0,
        v.y ? object.scale.y / v.y : 0,
        v.z ? object.scale.z / v.z : 0
      );
    }
  };
}

const colors = new Map(
  Object.entries({
    white: 0x999999,
    green: 0x009900,
    red: 0x990000,
    blue: 0x000099,
    yellow: 0x999900,
    purple: 0x990099,
    cyan: 0x009999,
    orange: 0x996600,
  })
);

/** Unity's single-player MLua effects. Compound tasks are scheduled by Lua. */
export class Effects {
  private disposed = false;
  private readonly timers = new Map<Tick, () => void>();
  private readonly rotations = new Map<RuntimeNode, THREE.Quaternion>();
  private readonly resets = new Map<
    RuntimeNode,
    { from: THREE.Quaternion; elapsed: number }
  >();
  private readonly animations = new Map<RuntimeNode, Animation>();
  private readonly playback = new Map<RuntimeNode, Playback>();
  private readonly highlights = new Map<RuntimeNode, Highlight[]>();
  private readonly tooltips = new Set<THREE.Object3D>();

  constructor(
    private readonly resolve: (ref: Ref) => RuntimeNode | undefined,
    private readonly report: (message: string) => void
  ) {}

  register(node: RuntimeNode): void {
    if (this.disposed) return;
    if (node.tooltip) this.tooltips.add(node.tooltip);
    if (node.rotate && !this.rotations.has(node))
      this.rotations.set(node, node.object.quaternion.clone());
    if (node.media && !this.playback.has(node)) {
      this.playback.set(node, {
        media: node.media,
        loop: node.media.loop,
        volume: node.media.volume,
        request: 0,
      });
    }
  }

  private lookup(value: unknown, op: string) {
    const ref = value as Partial<Ref> | undefined;
    // PlayAnimation and Sound.Play never block the caller. A blank UUID
    // cannot be registered by the loader. Tween returns an empty task.
    // Never use an empty picker value to select a different scene object.
    if (
      typeof ref?.index === "string" &&
      ref.uuid === "" &&
      [
        "polygen.play_animation",
        "sound.play",
        "tween.to_data",
        "tween.to_object",
      ].includes(op)
    ) {
      this.report(op + " 目标未选择，按 Unity 行为跳过本次操作");
      return;
    }
    if (
      typeof ref?.index !== "string" ||
      typeof ref.uuid !== "string" ||
      !ref.uuid
    ) {
      this.report(op + " 缺少实例或节点标识");
      return;
    }
    const node = this.resolve({ index: ref.index, uuid: ref.uuid });
    if (!node) {
      this.report(op + " 找不到节点 " + ref.index + "/" + ref.uuid);
      return;
    }
    this.register(node);
    return node;
  }

  command({ op, args }: EffectOperation): void {
    if (this.disposed) return;
    // Foundation 20f3fba1 SetTooltipsVisual(bool) included inactive nodes.
    if (op === "point.set_tooltips_visual" && typeof args[0] === "boolean") {
      for (const tip of this.tooltips) tip.visible = args[0];
      return;
    }
    const node = this.lookup(args[0], op);
    if (!node) return;
    const enabled = Boolean(args[1]);
    switch (op) {
      case "point.set_visual":
        node.object.visible = enabled;
        if (!enabled) {
          node.release?.();
          for (const [child, state] of this.playback) {
            if (!active(child.object)) this.stopMedia(state);
          }
        }
        return;
      case "point.set_tooltip_visual":
        if (node.tooltip) node.tooltip.visible = enabled;
        return;
      case "point.set_rotatable":
        if (node.rotate) {
          node.rotate.isRotating = enabled;
          if (enabled) this.resets.delete(node);
          else
            this.resets.set(node, {
              from: node.object.quaternion.clone(),
              elapsed: 0,
            });
        }
        return;
      case "polygen.set_moveable":
      case "polygen.set_movable":
        node.movable = enabled;
        if (!enabled) node.release?.();
        return;
      case "polygen.set_highlight":
        this.highlight(node, enabled, String(args[2] ?? "white"));
        return;
      case "text.set_text":
        if (node.text) node.text(String(args[1] ?? ""));
        else this.report(op + " 缺少文字组件");
        return;
      case "polygen.play_animation":
        void this.playAnimation(node, String(args[1]), true);
        return;
      case "polygen.set_emote":
      case "polygen.set_viseme_clip":
        this.report(op + " 需要 Unity SALSA 角色组件");
        return;
      case "sound.play":
      case "sound.pause":
      case "sound.stop":
      case "sound.auto_play":
      case "video.play":
      case "video.pause":
      case "video.stop":
      case "video.auto_play":
        this.controlMedia(node, op);
        return;
      default:
        this.report("未支持的 WebXR 操作 " + op);
    }
  }

  async task({ op, args }: EffectOperation): Promise<void> {
    if (this.disposed) return;
    if (op === "sleep") return this.wait(number(args[0]));
    const node = this.lookup(args[0], op);
    if (!node) return;
    switch (op) {
      case "tween.to_data":
      case "tween.to_object": {
        const target =
          op === "tween.to_object" ? this.lookup(args[1], op) : undefined;
        if (op === "tween.to_object" && !target) return;
        node.release?.();
        const move = target
          ? worldTween(node.object, target.object)
          : localTween(node.object, args[1]);
        const duration = number(args[2], 1);
        if (duration <= 0) {
          move(1);
          return;
        }
        return this.watch((elapsed) => {
          move(ease(args[3], Math.min(1, elapsed / duration)));
          return elapsed >= duration;
        });
      }
      case "polygen.play_animation_task":
        return this.playAnimation(node, String(args[1]), false);
      case "sound.play_task":
      case "video.play_task":
        return this.mediaTask(node, op);
      default:
        this.report("未支持的 WebXR 任务 " + op);
    }
  }

  // Even a zero-duration sleep yields one frame, so repeating tasks cannot spin.
  private wait(seconds: number) {
    return this.watch((elapsed) => elapsed >= seconds);
  }

  private watch(complete: (elapsed: number) => boolean): Promise<void> {
    let elapsed = 0;
    return new Promise((resolve) => {
      this.timers.set((delta) => complete((elapsed += delta)), resolve);
    });
  }

  private playAnimation(node: RuntimeNode, name: string, loop: boolean) {
    // PolygenAnimation starts its one-shot clock after the GLB is ready.
    // An empty clip list marks a loaded model, undefined means still loading.
    let end: number | undefined;
    const step = (elapsed: number) => {
      if (end !== undefined) return elapsed >= end;
      if (!node.clips) {
        if (elapsed < 10) return false;
        this.report("等待模型动画超时 " + name);
        return true;
      }
      const clip = node.clips.find((c) => c.name === name);
      if (clip) this.animate(node, clip, loop);
      else this.report("找不到动画片段 " + name);
      if (loop) return true;
      // Unity uses a one-second fallback when the clip metadata is absent.
      end = elapsed + Math.max(0, clip?.duration ?? 1);
      return false;
    };
    if (!step(0)) return this.watch(step);
  }

  private animate(node: RuntimeNode, clip: THREE.AnimationClip, loop: boolean) {
    const state: Animation = this.animations.get(node) ?? {
      mixer: new THREE.AnimationMixer(node.object),
    };
    this.animations.set(node, state);
    const action = state.mixer.clipAction(clip);
    action
      .reset()
      .setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    if (state.active && state.active !== action)
      action.crossFadeFrom(state.active, 0.5, false);
    action.play();
    state.active = action;
  }

  private highlight(node: RuntimeNode, enabled: boolean, name: string) {
    // GLB instances can share materials. Clone only during highlighting.
    for (const { mesh, original } of this.highlights.get(node) ?? []) {
      const materials = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      materials.forEach((m) => m.dispose());
      mesh.material = original;
    }
    this.highlights.delete(node);
    if (!enabled) return;
    const tint = new THREE.Color(colors.get(name.toLowerCase()) ?? 0x999999);
    const saved: Highlight[] = [];
    const clone = (material: THREE.Material) => {
      const copy = material.clone();
      if ("emissive" in copy && copy.emissive instanceof THREE.Color)
        copy.emissive.add(tint);
      else if ("color" in copy && copy.color instanceof THREE.Color)
        copy.color.add(tint);
      return copy;
    };
    node.object.traverse((mesh) => {
      if (!(mesh instanceof THREE.Mesh)) return;
      const original = mesh.material;
      if (!original) return;
      saved.push({ mesh, original });
      mesh.material = Array.isArray(original)
        ? original.map(clone)
        : clone(original);
    });
    this.highlights.set(node, saved);
  }

  private stopMedia(state: Playback) {
    const { media } = state;
    state.request++;
    state.fade = undefined;
    state.pausedAt = undefined;
    media.pause();
    media.currentTime = 0;
    media.loop = state.loop;
    media.volume = state.volume;
  }

  private fade(state: Playback, target: number, done?: () => void) {
    const start = state.media.volume;
    let elapsed = 0;
    state.fade = (delta) => {
      elapsed += delta;
      const factor = Math.min(elapsed / 0.5, 1);
      state.media.volume = THREE.MathUtils.lerp(start, target, factor);
      if (factor === 1) {
        state.fade = undefined;
        done?.();
      }
    };
  }

  private playMedia(state: Playback, audio: boolean, task: boolean) {
    const { media } = state;
    const request = ++state.request;
    media.loop = state.loop && !(audio && task);
    if (state.pausedAt !== undefined) media.currentTime = state.pausedAt;
    else if (!task && !media.paused) media.currentTime = 0;
    state.pausedAt = undefined;
    if (audio) {
      media.volume = 0;
      this.fade(state, state.volume);
    }
    const fail = (error: unknown) => {
      if (this.disposed || state.request !== request) return;
      this.stopMedia(state);
      this.report("浏览器未能播放媒体 " + String(error));
    };
    try {
      media.play()?.catch(fail);
    } catch (error) {
      fail(error);
    }
    return request;
  }

  private controlMedia(node: RuntimeNode, op: string) {
    const state = this.playback.get(node);
    if (!state) {
      this.report(op + " 缺少媒体组件");
      return;
    }
    if (op.endsWith(".stop")) return this.stopMedia(state);
    if (!active(node.object)) return;
    const { media } = state;
    const audio = op.startsWith("sound.");
    const playing = !media.paused && state.pausedAt === undefined;
    if (op.endsWith(".pause") || (op.endsWith(".auto_play") && playing)) {
      if (!playing) return;
      state.request++;
      const pausedAt = media.currentTime;
      state.pausedAt = pausedAt;
      const pause = () => {
        media.pause();
        media.currentTime = pausedAt;
        media.loop = state.loop;
      };
      if (audio) this.fade(state, 0, pause);
      else pause();
    } else {
      this.playMedia(state, audio, false);
    }
  }

  private mediaTask(node: RuntimeNode, op: string) {
    const state = this.playback.get(node);
    if (!state) {
      this.report(op + " 缺少媒体组件");
      return;
    }
    const { media } = state;
    const audio = op.startsWith("sound.");
    let request = state.request;
    let end: number | undefined;
    const step = (elapsed: number) => {
      if (state.request !== request || !active(node.object)) return true;
      if (media.error) {
        this.report(op + " 媒体加载失败");
        this.stopMedia(state);
        return true;
      }
      if (end === undefined) {
        if (media.readyState < 1 || !Number.isFinite(media.duration)) {
          if (elapsed < (audio ? 10 : 15)) return false;
          this.report(op + " 等待媒体超时");
          return true;
        }
        // Sound tasks play one pass even if this node normally loops.
        end =
          elapsed +
          Math.max(0, media.duration - (state.pausedAt ?? media.currentTime));
        request = this.playMedia(state, audio, true);
      }
      if (elapsed < end && !media.ended) return false;
      if (audio || !state.loop) this.stopMedia(state);
      return true;
    };
    if (!step(0)) return this.watch(step);
  }

  update(deltaSeconds: number): void {
    if (this.disposed) return;
    const delta = Math.max(0, number(deltaSeconds));
    for (const [node, initial] of this.rotations) {
      if (!active(node.object)) continue;
      if (node.rotate?.isRotating)
        applyUnityLocalRotationDelta(node.object, node.rotate.speed, delta);
      const reset = this.resets.get(node);
      if (reset) {
        reset.elapsed += delta;
        node.object.quaternion.slerpQuaternions(
          reset.from,
          initial,
          Math.min(1, reset.elapsed / 0.3)
        );
        if (reset.elapsed >= 0.3) this.resets.delete(node);
      }
    }
    for (const [node, state] of this.animations) {
      if (active(node.object)) state.mixer.update(delta);
    }
    for (const state of this.playback.values()) state.fade?.(delta);
    for (const [tick, finish] of this.timers) {
      try {
        if (!tick(delta)) continue;
      } catch (error) {
        this.report("WebXR 任务中断 " + String(error));
      }
      this.timers.delete(tick);
      finish();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const finish of this.timers.values()) finish();
    this.timers.clear();
    for (const [node, { mixer }] of this.animations) {
      mixer.stopAllAction();
      mixer.uncacheRoot(node.object);
    }
    for (const node of this.highlights.keys()) this.highlight(node, false, "");
    for (const state of this.playback.values()) this.stopMedia(state);
    this.playback.clear();
    this.tooltips.clear();
    this.animations.clear();
    this.rotations.clear();
    this.resets.clear();
  }
}
