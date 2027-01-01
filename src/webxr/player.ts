import * as T from "three";
import { createPalms } from "./palms";
import { createCaptionDisplay } from "./media";
import { createVoiceCommands } from "./voice";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { UnityPreviewPayload } from "@/utils/unityPreviewPayload";
import { Effects, resolvePreviewHandler } from "./effects";
import { inspectTriggers } from "./collision";
import { connectInput } from "./input";
import type { RuntimeInput, RuntimeOutput } from "./lua";
import { createWorld, loadAssets, releaseObject } from "./scene";

export type Mode = "immersive-vr" | "immersive-ar";
interface Hooks {
  ready: () => void;
  commandsChanged?: (commands: string[]) => void;
  log: (text: string, issue?: boolean) => void;
  failed: (text: string) => void;
  presenting: (mode: Mode | null) => void;
}
// The main thread can be inside the first WebGL draw for several seconds.
// Count unanswered pings, not time in which no message could be dispatched.
export function watchWorker(
  signal: AbortSignal,
  ping: () => void,
  fail: () => void
) {
  let pending = 0;
  const reset = () => {
    pending = 0;
  };
  const timer = window.setInterval(() => {
    if (document.hidden) {
      reset();
      return;
    }
    if (pending >= 6) {
      clearInterval(timer);
      fail();
      return;
    }
    pending++;
    ping();
  }, 2000);
  document.addEventListener("visibilitychange", reset, { signal });
  signal.addEventListener("abort", () => clearInterval(timer), { once: true });
  return reset;
}

export function startPreview(
  container: HTMLElement,
  payload: UnityPreviewPayload,
  hooks: Hooks,
  schools?: ReadonlyMap<string, Blob>
) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const warn = (message: string) => {
    if (!signal.aborted) hooks.log(message, true);
  };
  const world = createWorld(payload, warn, (message) => hooks.log(message));
  for (const issue of inspectTriggers(world).issues)
    warn("碰撞触发器：" + issue);
  if (world.recoveredPrefabs)
    hooks.log(
      "已根据实体模板恢复 " + world.recoveredPrefabs + " 个预制体实例。"
    );
  if (world.inactiveButtons)
    hooks.log(
      "旧工具栏的 " +
        world.inactiveButtons +
        " 个按钮无事件绑定，按 Unity 行为保留原数据。"
    );
  const candyByInstance = new Map(
    [...world.targets.values()]
      .filter((p) => p.kind === "model-candy")
      .map((p) => [p.index, p])
  );
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(55, 1, 0.01, 1000);
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local");
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const canvas = renderer.domElement;
  container.append(canvas);
  const bg = new T.Color(0x1a2231);
  scene.background = bg;
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  const key = new T.DirectionalLight(0xfff5e9, 2.4);
  key.position.set(4, 7, 5);
  const grid = new T.GridHelper(24, 48, 0x586479, 0x384353);
  scene.add(
    world.root,
    key,
    new T.HemisphereLight(0xe6efff, 0xa2a7ba, 2),
    grid
  );
  let worker: Worker | undefined, session: XRSession | undefined;
  let ready = false;
  scene.add(camera);
  const palms = createPalms(renderer, camera, scene);
  const effects = new Effects(
    ({ index, uuid }) => resolvePreviewHandler(world.instances, index, uuid),
    warn,
    {
      palm: palms.set,
      display: createCaptionDisplay(camera),
      scoreboard: createCaptionDisplay(camera, 0.41),
      ended: (index, uuid) => send({ type: "post", action: { index, uuid } }),
    }
  );
  const send = (data: RuntimeInput) => {
    if (!signal.aborted) worker?.postMessage(data);
  };
  const input = connectInput(
    world,
    renderer,
    camera,
    controls,
    (action) => {
      if (!ready) return;
      const node = world.instances.get(action.index)?.get(action.uuid);
      if (node?.prefabEffect?.touch?.() === false) return;
      // The original CandyItem posts the literal "touch" without ActionData.
      send({
        type: "post",
        action:
          node?.kind === "model-candy"
            ? { index: action.index, uuid: "touch" }
            : action,
      });
    },
    signal
  );
  scene.add(...input.controllers, input.overlay);
  const resize = () => {
    if (session || signal.aborted) return;
    const w = Math.max(container.clientWidth, 1),
      h = Math.max(container.clientHeight, 1);
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();
  const bounds = new T.Box3(),
    sphere = new T.Sphere();
  function frame() {
    bounds.setFromObject(world.root);
    if (bounds.isEmpty())
      bounds.setFromCenterAndSize(new T.Vector3(), new T.Vector3(1, 1, 1));
    bounds.getBoundingSphere(sphere);
    const size = Math.max(0.1, sphere.radius);
    grid.position.copy(sphere.center);
    grid.position.y = bounds.min.y - 0.005;
    grid.scale.setScalar(size);
    return size;
  }
  const reset = () => {
    if (session || signal.aborted) return;
    input.cancel();
    frame();
    // Unity's canvas-based Text nodes do not contribute Renderer bounds.
    // Use its default view when the whole text scene fits. Otherwise keep auto-fit.
    const textOnly = [...world.targets.values()].every(
      (p) =>
        p.kind === "point" ||
        p.kind === "entity" ||
        p.kind === "sound" ||
        (p.kind === "text" && p.follow)
    );
    if (textOnly) {
      camera.position.set(0, 1.2, -4);
      controls.target.set(0, 0.6, 0);
      camera.lookAt(controls.target);
      camera.updateMatrixWorld();
      const frustum = new T.Frustum().setFromProjectionMatrix(
        new T.Matrix4().multiplyMatrices(
          camera.projectionMatrix,
          camera.matrixWorldInverse
        )
      );
      if (
        frustum.planes.every(
          (plane) => plane.distanceToPoint(sphere.center) >= sphere.radius
        )
      ) {
        controls.update();
        return;
      }
    }
    // Frame the authored panels and models front-on. A sphere fit leaves
    // wide exhibits and small controls unreadable in landscape windows.
    const extent = bounds.getSize(new T.Vector3()).multiplyScalar(0.5);
    const pitch = Math.PI / 30;
    const up = Math.cos(pitch),
      tilt = Math.sin(pitch);
    const height = extent.y * up + extent.z * tilt;
    const depth = extent.z * up + extent.y * tilt;
    const d =
      depth +
      (1.15 * Math.max(0.1, height, extent.x / camera.aspect)) /
        Math.tan(T.MathUtils.degToRad(camera.fov / 2));
    camera.far = Math.max(1000, d * 12);
    camera.updateProjectionMatrix();
    camera.position.set(0, tilt, up).multiplyScalar(d).add(sphere.center);
    controls.target.copy(sphere.center);
    controls.update();
  };
  const restore = () => {
    session = undefined;
    if (signal.aborted) return;
    world.root.position.set(0, 0, 0);
    grid.visible = true;
    scene.background = bg;
    controls.enabled = true;
    resize();
    reset();
    hooks.presenting(null);
  };
  renderer.xr.addEventListener("sessionend", restore);
  let requesting = false;
  async function enter(mode: Mode) {
    if (session || !ready || requesting || !navigator.xr || signal.aborted)
      return;
    requesting = true;
    try {
      const active = await navigator.xr.requestSession(mode, {
        optionalFeatures: ["hand-tracking"],
      });
      if (signal.aborted) {
        await active.end();
        return;
      }
      input.cancel();
      session = active;
      const distance = Math.max(1, frame() * 2.6);
      world.root.position.set(0, 0, -distance).sub(sphere.center);
      controls.enabled = false;
      grid.visible = false;
      if (mode === "immersive-ar") scene.background = null;
      await renderer.xr.setSession(active);
      if (session === active && !signal.aborted) hooks.presenting(mode);
    } catch {
      if (session) {
        await session.end().catch(() => {});
        if (session) restore();
      }
      warn("无法进入沉浸模式，请检查浏览器权限和设备连接");
    } finally {
      requesting = false;
    }
  }
  const dispose = () => {
    if (signal.aborted) return;
    lifetime.abort();
    ready = false;
    if (worker) {
      const current = worker;
      const timer = window.setTimeout(() => current.terminate(), 500);
      current.onmessage = ({ data }: MessageEvent<RuntimeOutput>) => {
        if (data.type === "disposed" || data.type === "fatal") {
          window.clearTimeout(timer);
          current.terminate();
        } else if (data.type === "log" || data.type === "error")
          hooks.log(data.message, data.type === "error");
      };
      current.postMessage({ type: "dispose" });
    }
    observer.disconnect();
    controls.dispose();
    renderer.xr.removeEventListener("sessionend", restore);
    renderer.setAnimationLoop(null);
    if (session) void session.end().catch(() => {});
    palms.dispose();
    effects.dispose();
    for (const { media } of world.targets.values())
      if (media) {
        media.onerror = null;
        media.pause();
        media.removeAttribute("src");
        media.load();
      }
    releaseObject(scene);
    renderer.dispose();
    canvas.remove();
  };
  const fail = (message: string) => {
    if (signal.aborted) return;
    dispose();
    hooks.failed(message);
  };
  canvas.addEventListener(
    "webglcontextlost",
    () => fail("图形设备连接中断，请重新运行"),
    { signal }
  );
  async function load() {
    await loadAssets(world, renderer, signal, warn, schools);
    if (signal.aborted) return;
    for (const p of world.targets.values()) effects.register(p);
    reset();
    worker = new Worker(new URL("./runtime.worker.ts", import.meta.url), {
      type: "module",
    });
    const received = watchWorker(
      signal,
      () => send({ type: "ping" }),
      () => fail("脚本没有响应，已停止本次测试")
    );
    worker.onerror = (e) => fail(e.message || "脚本工作线程加载失败");
    worker.onmessage = ({ data }: MessageEvent<RuntimeOutput>) => {
      if (signal.aborted) return;
      received();
      switch (data.type) {
        case "ready":
          ready = true;
          hooks.ready();
          break;
        case "voice": {
          const commands = voice.setEnabled(
            data.index,
            data.uuid,
            data.enabled
          );
          hooks.commandsChanged?.(commands);
          break;
        }
        case "fatal":
          fail(data.message);
          break;
        case "error":
          warn(data.message);
          break;
        case "log":
          hooks.log(data.message);
          break;
        case "command":
          if (data.command.op === "candy.touch") {
            candyByInstance
              .get(String(data.command.args[0]))
              ?.prefabEffect?.touch?.();
          } else effects.command(data.command);
          break;
        case "cancel":
          effects.cancel(data.id);
          break;
        case "task":
          if (data.task.op === "point.transform") {
            send({
              type: "complete",
              id: data.id,
              value: effects.snapshot(data.task.args[0]),
            });
            break;
          }
          void effects
            .task(data.task, data.id)
            .then(() => send({ type: "complete", id: data.id }))
            .catch((e) => fail(String(e)));
          break;
      }
    };
    const voiceBindings = [...world.targets.values()].flatMap((point) =>
      point.voices
        ? Array.from(point.voices.values(), ({ index, uuid }) => ({
            index,
            uuid,
          }))
        : []
    );
    send({ type: "load", scripts: world.scripts, voiceBindings });
    const clock = new T.Clock();
    const viewer = new T.Vector3();
    const animated = [...world.targets.values()].filter((p) => p.prefabEffect);
    const labels = [...world.targets.values()].filter((p) => p.follow);
    renderer.setAnimationLoop(() => {
      if (signal.aborted || !ready) return;
      const dt = Math.min(clock.getDelta(), 1 / 3);
      if (!session && controls.enabled) controls.update();
      effects.update(dt);
      palms.update();
      for (const p of animated) p.prefabEffect?.update(dt);
      if (labels.length) {
        (session ? renderer.xr.getCamera() : camera).getWorldPosition(viewer);
        for (const p of labels) p.follow!.lookAt(viewer);
      }
      input.update(dt);
      renderer.render(scene, camera);
    });
  }
  void load().catch((e) => fail(e instanceof Error ? e.message : String(e)));
  const voice = createVoiceCommands(world);
  return {
    reset,
    enter,
    dispose,
    exit: () => session?.end(),
    voiceCommands: voice.commands,
    sendVoice: (text: string, fromSpeech = false) =>
      ready && !signal.aborted && (!session || fromSpeech)
        ? (fromSpeech ? voice.sendTranscript : voice.send)(text, (action) =>
            send({ type: "post", action: { ...action, voice: true } })
          )
        : 0,
  };
}
