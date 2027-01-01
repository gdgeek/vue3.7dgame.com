import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { VOXLoader, VOXMesh } from "@/assets/js/voxel/VOXLoader.js";
import {
  isRecord,
  normalizeUnityPreviewData,
  rewriteUnityPreviewUrls,
  type UnityPreviewPayload,
} from "@/utils/unityPreviewPayload";
import type { RuntimeNode } from "./effects";
import type { Action, Script } from "./lua";
import { normalizeLegacyScene, readMigratedGlb } from "./legacy";
import { attachModelCandy, resolveModelPrefab } from "./modelPrefab";
import {
  readUnityPreviewMetaLuaCode,
  normalizeUnityPreviewMetaLua,
  normalizeUnityPreviewVerseLua,
} from "@/utils/unityPreviewLua";
import { previewSource } from "./blockly";
import { configureSurface, mediaInfo, readCues } from "./media";
import { registerVoice } from "./voice";
import { attachPhototype, type PrefabEffect } from "./prefab";

type Row = Record<string, unknown>;
const row = (v: unknown): Row => (isRecord(v) ? v : {});
const list = (v: unknown): Row[] =>
  Array.isArray(v) ? v.filter(isRecord) : [];
const str = (v: unknown) => String(v ?? "");
const num = (v: unknown, f = 0) =>
  v != null && Number.isFinite(Number(v)) ? Number(v) : f;
function vec(value: unknown, fallback = 0) {
  const { x, y, z } = row(value);
  return new T.Vector3(num(x, fallback), num(y, fallback), num(z, fallback));
}
export interface Point extends RuntimeNode {
  index: string;
  uuid: string;
  kind: string;
  data: Row;
  action?: Action;
  tooltipData?: Row;
  scalable?: boolean;
  voices?: Map<string, Action>;
  pronunciations?: Map<string, string>;
  prefabEffect?: PrefabEffect;
  magnet?: { target: T.Object3D; action?: Action };
  dragOrigin?: T.Vector3;
  limit?: Partial<
    Record<"x" | "y" | "z", { enable?: boolean; min?: number; max?: number }>
  >;
  triggers: { action: Action; target: string }[];
  follow?: T.Object3D;
}
export interface World {
  root: T.Group;
  scripts: Script[];
  instances: Map<string, Map<string, Point>>;
  targets: Map<T.Object3D, Point>;
  resources: Map<string, Row>;
  recoveredPrefabs?: number;
  inactiveButtons?: number;
}
function group(params: Row) {
  const t = row(params.transform ?? params.transfrom),
    o = new T.Group();
  o.name = str(params.name ?? params.title ?? params.uuid);
  o.position.copy(vec(t.position));
  o.scale.copy(vec(t.scale, 1));
  const r = vec(t.rotate).multiplyScalar(Math.PI / 180);
  o.rotation.set(r.x, r.y, r.z, "XYZ");
  o.visible = params.active !== false;
  return o;
}
function children(r: Row) {
  const tree = row(normalizeUnityPreviewData(r.data));
  return row(tree.children ?? tree.chieldren);
}

export function createWorld(
  payload: UnityPreviewPayload,
  report: (msg: string) => void,
  info: (msg: string) => void = report
): World {
  const root = new T.Group();
  const resources = new Map(list(payload.resources).map((r) => [str(r.id), r]));
  const targets = new Map<T.Object3D, Point>();
  const instances = new Map<string, Map<string, Point>>();
  const scripts: Script[] = [];
  const metas = new Map(payload.metas.map((m) => [str(m.id), m]));
  const normalized = normalizeLegacyScene(payload.scene.data);
  const scene = row(row(normalized.data).children);
  let usedLegacyResource = false,
    recoveredPrefabs = 0,
    inactiveButtons = 0;
  for (const mod of list(scene.modules)) {
    const p = row(mod.parameters);
    const metaId = p.meta_id;
    const index = str(p.uuid),
      meta = metas.get(str(metaId));
    if (!index || !str(metaId) || instances.has(index) || !meta)
      throw Error("场景实例缺少实体定义或标识重复 " + index);
    const model = resolveModelPrefab(meta, p, report);
    if (model?.recovered) recoveredPrefabs++;
    const nodes = new Map<string, Point>();
    instances.set(index, nodes);
    const script: Script = {
      index,
      receiver: model && model.type !== "unavailable" ? model.type : undefined,
      source: readUnityPreviewMetaLuaCode(meta),
      events: normalizeUnityPreviewData(meta.events) ?? {},
    };
    scripts.push(script);
    const restoreScript = () => {
      script.source = previewSource(
        "meta",
        script.source,
        row(meta.metaCode).blockly ?? row(meta.code).blockly ?? meta.blockly,
        report,
        (id) => nodes.has(id)
      );
    };
    const instance = group(p);
    root.add(instance);
    function register(
      object: T.Object3D,
      uuid: string,
      kind: string,
      data: Row
    ) {
      const point: Point = { object, index, uuid, kind, data, triggers: [] };
      nodes.set(uuid, point);
      targets.set(object, point);
      return point;
    }
    if (model && model.type !== "unavailable") {
      // Model._load binds the outer module and prefab object separately.
      // A Star can consume events even when its inner UUID is missing.
      const outer = str(meta.uuid),
        inner = model.uuid;
      if (outer) register(instance, outer, "point", p);
      if (inner && inner !== outer) {
        const child = new T.Group();
        child.name = model.type;
        instance.add(child);
        register(
          child,
          inner,
          model.type === "candy" ? "model-candy" : "point",
          row(normalizeUnityPreviewData(p.data))
        );
      }
      restoreScript();
      continue;
    }
    function build(entity: Row, parent: T.Object3D, depth: number) {
      const data = row(entity.parameters),
        uuid = str(data.uuid);
      if (!uuid || nodes.has(uuid) || depth > 100)
        throw Error("实体节点标识无效或层级过深 " + index + "/" + uuid);
      const object = group(data);
      parent.add(object);
      const kind = str(entity.type).toLowerCase();
      const point = register(object, uuid, kind, data);
      if (
        data.resource == null &&
        ["polygen", "sound", "video", "picture", "voxel"].includes(kind)
      ) {
        const ref = data[kind];
        if (
          (typeof ref === "number" && Number.isSafeInteger(ref) && ref > 0) ||
          (typeof ref === "string" && /^[1-9]\d*$/.test(ref))
        ) {
          point.data = { ...data, resource: ref };
          usedLegacyResource = true;
        }
      }
      // As in ScenePlayer, the asset type also selects the VOX pipeline.
      // Some saves reference voxel resources from Polygen nodes.
      if (
        kind === "polygen" &&
        resources.get(str(point.data.resource))?.type === "voxel"
      )
        point.kind = "voxel";
      const sub = row(entity.children ?? entity.chieldren);
      for (const component of [
        ...list(sub.components),
        ...list(sub.commands),
      ]) {
        const c = row(component.parameters),
          type = str(component.type).toLowerCase();
        const action = {
          index,
          uuid: str(c.uuid),
        };
        switch (type) {
          case "voice":
            registerVoice(point, c, report);
            break;
          case "action": {
            // WebPreviewBootstrap passes JsonUtility.ToJson(ActionData) to Lua.
            const name = str(c.action);
            point.action = {
              ...action,
              name,
              parameter: JSON.stringify({
                uid: 0,
                handler: action.uuid,
                action: name,
                parameter: str(c.parameter ?? c.parameters),
                mode:
                  Array.isArray(c.mode) && c.mode.length ? c.mode : ["Pinch"],
              }),
            };
            break;
          }
          case "moved":
            point.movable = true;
            if (c.magnetic)
              point.magnet = {
                target: object.clone(false),
                action:
                  c.action != null
                    ? {
                        ...action,
                        parameter: str(c.action),
                        parameterKind: "StringParameter",
                      }
                    : undefined,
              };
            point.dragOrigin = object.position.clone();
            point.limit = row(c.limit);
            point.scalable = c.scalable === true;
            break;
          case "trigger":
            point.triggers.push({
              target: str(c.target),
              action: { ...action, parameterKind: "NullParameter" },
            });
            break;
          case "rotate":
            point.rotate = {
              speed: vec(c.speed),
              isRotating: c.isRotating !== false,
            };
            break;
          case "transparent":
            point.data = { ...point.data, alpha: num(c.alpha, 1) };
            break;
          case "tooltip":
            point.tooltipData = c;
            break;
          default:
            report("此 WebXR 预览尚未接入组件 " + type);
        }
      }
      for (const child of list(sub.entities)) build(child, object, depth + 1);
    }
    const tree = children(meta);
    const unsupported = list(tree.addons).some((addon) => {
      const buttons = row(addon.children).buttons;
      // ProgrammeLoader only reads action_parameter. Old action/parameter
      // records with no script or event bindings have no executable target.
      if (
        str(addon.type).toLowerCase() === "toolbar" &&
        row(addon.parameters).destroy === false &&
        Array.isArray(buttons) &&
        buttons.length &&
        buttons.every((b) => {
          const params = row(row(b).parameters);
          return (
            row(b).type === "Button" &&
            str(params.uuid) &&
            typeof params.action === "string" &&
            params.action &&
            params.parameter === "" &&
            !("action_parameter" in params)
          );
        }) &&
        !meta.events &&
        !row(meta.metaCode).blockly &&
        !payload.script.blockly &&
        normalizeUnityPreviewMetaLua(script.source).trim() ===
          normalizeUnityPreviewMetaLua("").trim() &&
        normalizeUnityPreviewVerseLua(payload.script.lua).trim() ===
          normalizeUnityPreviewVerseLua("").trim()
      ) {
        inactiveButtons += buttons.length;
        return false;
      }
      return (
        str(addon.type).toLowerCase() !== "toolbar" ||
        !Array.isArray(buttons) ||
        buttons.length !== 0 ||
        row(addon.parameters).destroy !== false
      );
    });
    if (unsupported) report("场景包含尚未接入的附加组件");
    for (const entity of list(tree.entities)) build(entity, instance, 0);
    restoreScript();
  }
  if (!instances.size) throw Error("没有可运行的场景实例");
  if ([...targets.values()].some((p) => p.voices?.size))
    info("已注册语音口令，麦克风识别需本机支持。");
  if (normalized.converted) info("已按旧版场景结构读取实体");
  if (usedLegacyResource) info("已按旧版节点结构读取资源");
  scripts.push({
    index: "",
    source: previewSource(
      "verse",
      payload.script.lua,
      payload.script.blockly,
      report
    ),
    events: {},
  });
  return {
    root,
    instances,
    scripts,
    resources,
    targets,
    recoveredPrefabs,
    inactiveButtons,
  };
}

function plane(texture: T.Texture, width: number, height: number) {
  texture.colorSpace = T.SRGBColorSpace;
  return new T.Mesh(
    new T.PlaneGeometry(width, height),
    new T.MeshBasicMaterial({
      map: texture,
      transparent: true,
      side: T.DoubleSide,
      depthWrite: false,
    })
  );
}

function label(p: Row) {
  const size = row(p.rect),
    bg = row(p.background),
    align = row(p.align);
  const w = Math.max(0.01, num(size.x, 0.3)),
    h = Math.max(0.01, num(size.y, 0.18));
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = T.MathUtils.clamp(
    Math.round((h / w) * canvas.width),
    64,
    2048
  );
  const c = canvas.getContext("2d")!;
  const texture = new T.CanvasTexture(canvas);
  const update = (value: string) => {
    const { width, height } = canvas;
    c.clearRect(0, 0, width, height);
    if (bg.enable !== false) {
      c.fillStyle = str(bg.color) || "#5e5e5e";
      c.globalAlpha = num(bg.opacity, 0.5);
      c.fillRect(0, 0, width, height);
      c.globalAlpha = 1;
    }
    const lines = value.split("\n");
    const em = Math.max(
      1,
      Math.min(
        height / (lines.length + 0.5),
        num(p.size) > 0 ? (num(p.size) / w) * width : height / 3
      )
    );
    c.fillStyle = str(p.color) || "white";
    c.font = em + "px sans-serif";
    c.textBaseline = "middle";
    c.textAlign =
      align.horizontal === "left"
        ? "left"
        : align.horizontal === "right"
          ? "right"
          : "center";
    const x =
      c.textAlign === "center"
        ? width / 2
        : c.textAlign === "left"
          ? 8
          : width - 8;
    const y =
      align.vertical === "top"
        ? 0
        : align.vertical === "bottom"
          ? height - em * lines.length
          : (height - em * lines.length) / 2;
    lines.forEach((s, i) => c.fillText(s, x, y + (i + 0.5) * em, width - 16));
    texture.needsUpdate = true;
  };
  update(str(p.text));
  return { mesh: plane(texture, w, h), update };
}

// Validate external glTF dependencies too. Decoders use their own local managers.
export function resourceUrl(value: unknown) {
  const holder = { url: str(value) };
  if (!/^https:\/\//i.test(holder.url))
    throw Error("资源须使用受信任的 HTTPS 地址");
  rewriteUnityPreviewUrls(holder, location.origin, location.origin, {
    restrictToRuntimeOrigins: true,
  });
  return holder.url;
}
function mediaReady(video: HTMLVideoElement, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const end = (ok: boolean) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      video.onloadedmetadata = null;
      video.onerror = null;
      if (ok) resolve();
      else reject(Error("视频无法加载"));
    };
    const cancel = () => end(false);
    const timer = setTimeout(cancel, 20000);
    signal.addEventListener("abort", cancel, { once: true });
    video.onloadedmetadata = () => end(true);
    video.onerror = cancel;
  });
}

export function releaseObject(root: T.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof T.Mesh || o instanceof T.Line || o instanceof T.Points))
      return;
    o.geometry.dispose();
    if (o instanceof T.SkinnedMesh) o.skeleton?.dispose();
    for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
      for (const value of Object.values(mat))
        if (value instanceof T.Texture) {
          value.dispose();
          if (
            typeof ImageBitmap !== "undefined" &&
            value.image instanceof ImageBitmap
          )
            value.image.close();
        }
      mat.dispose();
    }
  });
}

export async function loadAssets(
  world: World,
  renderer: T.WebGLRenderer,
  signal: AbortSignal,
  report: (msg: string) => void,
  schools?: ReadonlyMap<string, Blob>
) {
  const manager = new T.LoadingManager();
  manager.onError = () => report("模型或关联素材加载失败");
  manager.setURLModifier((url) =>
    /^(blob:|data:)/i.test(url) ? url : resourceUrl(url)
  );
  const draco = new DRACOLoader().setDecoderPath("/js/three.js/libs/draco/");
  const ktx = new KTX2Loader()
    .setTranscoderPath("/js/three.js/libs/basis/")
    .detectSupport(renderer);
  const gltf = new GLTFLoader(manager)
    .setDRACOLoader(draco)
    .setKTX2Loader(ktx)
    .setMeshoptDecoder(MeshoptDecoder);
  // Local course previews supply actual Blobs, never file paths or arbitrary
  // URLs from a scene. Revoke each URL once, even for repeated instances.
  const localFiles = new Map<Blob, string>();
  signal.addEventListener(
    "abort",
    () => {
      for (const url of localFiles.values()) URL.revokeObjectURL(url);
      localFiles.clear();
    },
    { once: true }
  );
  function source(file: Row) {
    if (import.meta.env.DEV && file.blob instanceof Blob) {
      let url = localFiles.get(file.blob);
      if (!url) {
        url = URL.createObjectURL(file.blob);
        localFiles.set(file.blob, url);
      }
      return url;
    }
    return resourceUrl(file.url);
  }
  const load = async (point: Point) => {
    const { object, kind, data } = point;
    // Keep createWorld independent of the DOM for the offline preflight.
    if (point.tooltipData) {
      const c = point.tooltipData;
      const tip = label({
        text: c.text,
        rect: { x: num(c.length, 0.3), y: 0.1 },
      });
      tip.mesh.position.copy(vec(c.target));
      tip.mesh.visible = false;
      object.add(tip.mesh);
      point.tooltip = tip.mesh;
    }
    if (kind === "entity" || kind === "point") return;
    if (kind === "model-candy")
      return attachModelCandy(point, report, signal, schools);
    if (kind === "phototype") {
      if (await attachPhototype(point, report, signal, schools)) return;
      // Unity's PhototypeFactory resolves parameters.data to a built-in prefab.
      // Keep the scripted group and its children, skipping only that prefab.
      const effect = row(normalizeUnityPreviewData(data.data));
      const type = str(effect.type) || "未知类型";
      const index = row(normalizeUnityPreviewData(effect.context)).index;
      if (type === "particle" && index === "normal")
        report("Unity 原工程缺少 normal 粒子预制体，保留节点与子树。");
      else report("未还原 Phototype 特效 " + type + " (" + object.name + ")");
      return;
    }
    let asset: T.Object3D;
    if (kind === "text") {
      const text = label(data);
      let value = str(data.text);
      let hinted = false;
      const redraw = () => text.update(hinted ? "✋  " + value : value);
      point.palmHint = () => {
        hinted = true;
        redraw();
      };
      point.text = (next) => {
        value = next;
        redraw();
      };
      asset = text.mesh;
      if (data.follow !== false) point.follow = asset;
    } else if (kind === "native") {
      const shape = str(data.type).toLowerCase();
      const geometries: Record<string, () => T.BufferGeometry> = {
        sphere: () => new T.SphereGeometry(0.5, 32, 20),
        cube: () => new T.BoxGeometry(),
        cylinder: () => new T.CylinderGeometry(0.5, 0.5, 2),
        capsule: () => new T.CapsuleGeometry(0.5, 1),
        plane: () => new T.PlaneGeometry(10, 10).rotateX(-Math.PI / 2),
        quad: () => new T.PlaneGeometry(),
      };
      if (!Object.hasOwn(geometries, shape))
        throw Error("未知原生几何体 " + shape);
      asset = new T.Mesh(
        geometries[shape](),
        new T.MeshStandardMaterial({ color: 0xebf0f7, roughness: 0.64 })
      );
    } else {
      const res = world.resources.get(str(data.resource));
      if (!res)
        throw Error("缺少资源 " + str(data.resource) + " (" + kind + ")");
      const file = row(res.file);
      if (import.meta.env.DEV && kind === "sound" && file.missing === true) {
        report(
          "缺少本地音频，已跳过 " + object.name + " #" + str(data.resource)
        );
        return;
      }
      const url = source(file);
      const width = num(data.width, 1);
      if (kind === "picture") {
        const texture = await new T.TextureLoader(manager).loadAsync(url);
        asset = plane(
          texture,
          width,
          (width * texture.image.height) / texture.image.width
        );
      } else if (kind === "sound" || kind === "video") {
        const media = document.createElement(
          kind === "sound" ? "audio" : "video"
        );
        point.media = media;
        const info = mediaInfo(res.info);
        point.cues = readCues(info);
        const id = info.subtitleResourceId;
        const sub = Number.isSafeInteger(id)
          ? world.resources.get(String(id))
          : undefined;
        if (sub && str(sub.type).toLowerCase() === "subtitle") {
          try {
            const response = await fetch(source(row(sub.file)), { signal });
            if (!response.ok) throw Error();
            const cues = readCues(await response.json(), true);
            if (!cues.length) throw Error();
            point.cues = cues;
          } catch {
            if (!signal.aborted) report("字幕文件不可用 " + object.name);
          }
          if (signal.aborted) return;
        }
        const style = row(data.subtitleStyle);
        point.captions = {
          enabled: data.showSubtitles !== false,
          primary: data.primarySubtitle === true,
          color: str(style.color),
          size: num(style.fontSize),
        };

        media.crossOrigin = "anonymous";
        media.loop = Boolean(
          data.loop ?? data.Loop ?? data.isLoop ?? data.repeat
        );
        media.muted = Boolean(data.muted);
        media.volume = T.MathUtils.clamp(num(data.volume, 1), 0, 1);
        media.preload = "auto";
        media.src = url;
        if (media instanceof HTMLAudioElement) {
          media.onerror = () => report("音频加载失败 " + object.name);
          return;
        }
        media.playsInline = true;
        await mediaReady(media, signal);
        if (signal.aborted) return;
        asset = plane(
          new T.VideoTexture(media),
          width,
          (width * media.videoHeight) / media.videoWidth
        );
        media.onerror = () => report("视频加载失败 " + object.name);
      } else if (kind === "voxel") {
        const vox = new VOXLoader();
        const chunks = (await vox.loadAsync(url)) as unknown[];
        const chunk = row(chunks?.[0]);
        if (!chunk.data || !chunk.size) throw Error("无效的体素文件");
        asset = new VOXMesh(chunk, 1);
      } else if (kind === "polygen") {
        const model =
          file.webxrLegacyMd5 && !url.startsWith("blob:")
            ? await gltf.parseAsync(
                await readMigratedGlb(url, file.webxrLegacyMd5, signal),
                ""
              )
            : await gltf.loadAsync(url);
        asset = model.scene;
        point.clips = model.animations;
        point.asset = asset;
        if (Array.isArray(data.exhibitParts))
          point.exhibitParts = data.exhibitParts.filter(
            (v): v is string => typeof v === "string" && !!v.trim()
          );
      } else throw Error("暂不支持的节点 " + kind);
    }
    if (signal.aborted) {
      releaseObject(asset);
      return;
    }
    if ((kind === "video" || kind === "picture") && asset instanceof T.Mesh) {
      const controls = configureSurface(asset, data, kind === "video");
      point.setBlackKey = controls;
      point.setTimeGate = controls?.gate;
    }
    asset.renderOrder = num(data.sortingOrder);
    if (data.alpha !== undefined)
      asset.traverse((o) => {
        if (o instanceof T.Mesh)
          for (const mat of Array.isArray(o.material)
            ? o.material
            : [o.material]) {
            mat.transparent = true;
            mat.opacity = T.MathUtils.clamp(num(data.alpha, 1), 0, 1);
          }
      });
    object.add(asset);
  };
  try {
    const results = await Promise.allSettled(
      [...world.targets.values()].map(async (p) => {
        try {
          await load(p);
        } catch {
          throw Error(
            "节点加载失败 " +
              p.object.name +
              " (" +
              p.kind +
              " " +
              str(p.data.resource) +
              ")"
          );
        }
      })
    );
    signal.throwIfAborted();
    const failures = results.filter((r) => r.status === "rejected");
    if (failures.length)
      throw Error(failures.map((f) => f.reason.message).join(" · "));
  } finally {
    draco.dispose();
    ktx.dispose();
  }
}
