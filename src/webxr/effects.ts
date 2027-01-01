import * as THREE from "three";
import { applyUnityLocalRotationDelta } from "@/components/ScenePlayer/unityRotation";

import { Visuals } from "./visuals";
import { Decorations } from "./decorations";
import type { Caption, Cue } from "./media";

export interface RuntimeNode {
  index?: string;
  uuid?: string;
  kind?: string;
  asset?: THREE.Object3D;
  exhibitParts?: string[];
  setTimeGate?: (on: boolean) => void;
  setBlackKey?: (on: boolean) => void;
  cues?: Cue[];
  captions?: Omit<Caption, "text"> & { enabled: boolean };
  palmHint?: () => void;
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
type Playback = {
  media: HTMLMediaElement;
  loop: boolean;
  volume: number;
  node: RuntimeNode;
  subtitles?: boolean;
  ended?: () => void;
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
  private readonly visuals = new Visuals();
  private readonly decorations: Decorations;
  private readonly cancelTasks = new Map<number, () => void>();
  private manual?: { text: string; remaining: number };
  private stacked = false;
  private score = 0;
  private countdown?: number;
  private showScore = false;
  private readonly timers = new Map<Tick, () => void>();
  private readonly rotations = new Map<RuntimeNode, THREE.Quaternion>();
  private readonly resets = new Map<
    RuntimeNode,
    { from: THREE.Quaternion; elapsed: number }
  >();
  private readonly animations = new Map<RuntimeNode, Animation>();
  private readonly playback = new Map<RuntimeNode, Playback>();

  private readonly tooltips = new Set<THREE.Object3D>();

  constructor(
    private readonly resolve: (ref: Ref) => RuntimeNode | undefined,
    private readonly report: (message: string) => void,
    private readonly hooks: {
      ended?: (index: string, uuid: string) => void;
      display?: (captions: Caption[]) => void;
      scoreboard?: (captions: Caption[]) => void;
      palm?: (hand: string, object?: THREE.Object3D) => void;
    } = {}
  ) {
    this.decorations = new Decorations(report, this.visuals);
  }
  snapshot(ref: unknown) {
    const node = this.lookup(ref, "point.transform");
    if (!node) return;
    const { position, scale, quaternion } = node.object;
    const angle = new THREE.Euler().setFromQuaternion(quaternion, "XYZ");
    const vec = ({ x, y, z }: THREE.Vector3) => ({ x, y, z });
    return {
      position: vec(position),
      rotate: vec(
        new THREE.Vector3(angle.x, angle.y, angle.z).multiplyScalar(
          180 / Math.PI
        )
      ),
      scale: vec(scale),
    };
  }

  cancel(id: number) {
    this.cancelTasks.get(id)?.();
  }

  register(node: RuntimeNode): void {
    if (this.disposed) return;
    if (node.tooltip) this.tooltips.add(node.tooltip);
    if (node.rotate && !this.rotations.has(node))
      this.rotations.set(node, node.object.quaternion.clone());
    if (node.media && !this.playback.has(node)) {
      this.playback.set(node, {
        node,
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
    if (op === "game.reset") {
      this.score = 0;
      this.countdown = undefined;
      this.showScore = false;
      this.hooks.scoreboard?.([]);
      return;
    }
    if (op === "game.score" || op === "game.countdown") {
      this.showScore = true;
      const value = Math.trunc(number(args[0]));
      if (op === "game.score") this.score += value;
      else this.countdown = Math.max(0, value);
      return;
    }
    if (op === "point.clear_palm_model") {
      this.hooks.palm?.(args[0] === "left" ? "left" : "right");
      return;
    }
    if (op === "sound.show_subtitle") {
      this.manual = {
        text: String(args[0] ?? "").slice(0, 1000),
        remaining: number(args[1]) > 0 ? number(args[1]) : Infinity,
      };
      return;
    }
    if (op === "sound.hide_subtitle") {
      this.manual = undefined;
      return;
    }
    if (op === "sound.subtitle_mode") {
      this.stacked = Boolean(args[0]);
      return;
    }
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
        this.visuals.visibility(node, enabled, args, () => {
          node.object.visible = enabled;
          if (!enabled) {
            node.release?.();
            for (const [child, state] of this.playback) {
              if (!active(child.object)) this.stopMedia(state);
            }
          }
        });
        return;
      case "point.set_float":
        this.visuals.float(node, args[1], args[2]);
        return;
      case "point.set_flow_glow":
        this.visuals.glow(node, enabled, args[2], args[3]);
        return;
      case "point.play_particle": {
        const preset = String(args[1]);
        if (preset === "videoKeyOn" || preset === "videoKeyOff") {
          if (node.setBlackKey) node.setBlackKey(preset === "videoKeyOn");
          else this.report("黑底透明需要视频节点");
        } else if (preset === "palmHint") {
          if (node.palmHint) node.palmHint();
          else this.report("掌中宝提示需要文字节点");
        } else this.decorations.play(node, preset);
        return;
      }
      case "point.set_palm_model":
        this.hooks.palm?.(args[1] === "left" ? "left" : "right", node.object);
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
        this.visuals.highlight(
          node,
          enabled
            ? new THREE.Color(
                colors.get(String(args[2]).toLowerCase()) ?? 0x999999
              )
            : undefined
        );
        return;
      case "text.set_text":
        if (node.text) node.text(String(args[1] ?? ""));
        else this.report(op + " 缺少文字组件");
        return;
      case "polygen.play_animation":
        void this.playAnimation(node, String(args[1]), true);
        return;
      case "polygen.set_emote": {
        // A named glTF expression clip can be previewed without a SALSA rig.
        const name = String(args[1]);
        const clip = node.clips?.find((c) => c.name === name);
        if (clip) this.animate(node, clip, false);
        else this.report("模型缺少同名表情动画 " + name);
        return;
      }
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
        this.controlMedia(node, op, args[1]);
        return;
      default:
        this.report("未支持的 WebXR 操作 " + op);
    }
  }

  async task({ op, args }: EffectOperation, id?: number): Promise<void> {
    if (this.disposed) return;
    if (op === "sleep")
      return this.watch((elapsed) => elapsed >= number(args[0]), id);
    const node = this.lookup(args[0], op);
    if (!node) return;
    switch (op) {
      case "tween.to_data":
      case "tween.to_object": {
        const target =
          op === "tween.to_object" ? this.lookup(args[1], op) : undefined;
        if (op === "tween.to_object" && !target) return;
        node.release?.();
        this.visuals.removeOffset(node);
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
        }, id);
      }
      case "polygen.play_animation_task":
        return this.playAnimation(node, String(args[1]), false, id);
      case "sound.play_task":
      case "video.play_task":
        return this.mediaTask(node, op, args[1], id);
      default:
        this.report("未支持的 WebXR 任务 " + op);
    }
  }

  // Even a zero-duration sleep yields one frame, so repeating tasks cannot spin.
  private watch(
    complete: (elapsed: number) => boolean,
    id?: number
  ): Promise<void> {
    let elapsed = 0;
    return new Promise((resolve) => {
      const tick: Tick = (delta) => complete((elapsed += delta));
      const finish = () => {
        if (id !== undefined) this.cancelTasks.delete(id);
        resolve();
      };
      this.timers.set(tick, finish);
      if (id !== undefined)
        this.cancelTasks.set(id, () => {
          this.timers.delete(tick);
          finish();
        });
    });
  }

  private playAnimation(
    node: RuntimeNode,
    name: string,
    loop: boolean,
    id?: number
  ) {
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
      if (clip) {
        this.animate(node, clip, loop);
        this.decorations.animationStarted(node);
      } else this.report("找不到动画片段 " + name);
      if (loop) return true;
      // Unity uses a one-second fallback when the clip metadata is absent.
      end = elapsed + Math.max(0, clip?.duration ?? 1);
      return false;
    };
    if (!step(0)) return this.watch(step, id);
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

  private detachEnd(state: Playback) {
    if (state.ended) state.media.removeEventListener("ended", state.ended);
    state.ended = undefined;
  }

  private stopMedia(state: Playback) {
    this.detachEnd(state);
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

  private playMedia(
    state: Playback,
    audio: boolean,
    task: boolean,
    mode: unknown
  ) {
    this.detachEnd(state);
    state.subtitles =
      mode === "show" ||
      (mode !== "hide" && state.node.captions?.enabled !== false);
    const { media } = state;
    const request = ++state.request;
    media.loop = state.loop && !(audio && task);
    const ended = () => {
      if (
        state.request !== request ||
        media.loop ||
        !media.ended ||
        this.disposed
      )
        return;
      this.detachEnd(state);
      const { index, uuid, object } = state.node;
      if (index !== undefined && uuid && active(object))
        this.hooks.ended?.(
          index,
          (audio ? "sound-ended:" : "video-ended:") + uuid
        );
    };
    state.ended = ended;
    media.addEventListener("ended", ended);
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

  private controlMedia(node: RuntimeNode, op: string, mode: unknown) {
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
      this.detachEnd(state);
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
      this.playMedia(state, audio, false, mode);
    }
  }

  private mediaTask(node: RuntimeNode, op: string, mode: unknown, id?: number) {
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
        request = this.playMedia(state, audio, true, mode);
      }
      if (elapsed < end && !media.ended) return false;
      if (media.ended) state.ended?.();
      // Real decoders can buffer or stall. Never stop a playing clip early.
      if (!media.ended && !media.loop && media.currentSrc && elapsed < end + 30)
        return false;
      if (audio || !state.loop) this.stopMedia(state);
      return true;
    };
    if (!step(0)) return this.watch(step, id);
  }

  update(deltaSeconds: number): void {
    if (this.disposed) return;
    const delta = Math.max(0, number(deltaSeconds));
    if (this.showScore) {
      let text = "得分 " + this.score;
      if (this.countdown !== undefined) {
        this.countdown = Math.max(0, this.countdown - delta);
        text += this.countdown
          ? "    剩余 " + Math.ceil(this.countdown) + " 秒"
          : "    已结束";
      }
      this.hooks.scoreboard?.([{ text }]);
    }
    this.visuals.beforeFrame();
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
    this.visuals.update(delta);
    this.decorations.update(delta);
    if (this.manual && (this.manual.remaining -= delta) <= 0)
      this.manual = undefined;
    if (this.hooks.display) {
      const captions: Caption[] = [];
      if (this.manual) captions.push({ text: this.manual.text, primary: true });
      for (const { media, node, subtitles, ended } of this.playback.values()) {
        if (!subtitles || !ended || !node.cues?.length || !active(node.object))
          continue;
        const text = node.cues
          .filter(
            (c) => c.start <= media.currentTime && c.end > media.currentTime
          )
          .map((c) => c.text)
          .join("\n");
        if (text) captions.push({ ...node.captions, text });
      }
      captions.sort((a, b) => Number(!!b.primary) - Number(!!a.primary));
      this.hooks.display(captions.slice(0, this.stacked ? 2 : 1));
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
    this.decorations.dispose();
    this.visuals.dispose();
    this.hooks.display?.([]);
    this.hooks.scoreboard?.([]);

    for (const state of this.playback.values()) this.stopMedia(state);
    this.playback.clear();
    this.tooltips.clear();
    this.animations.clear();
    this.rotations.clear();
    this.resets.clear();
  }
}
