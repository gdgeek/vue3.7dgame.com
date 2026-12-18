import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  isRecord,
  normalizeUnityPreviewData,
} from "@/utils/unityPreviewPayload";
import type { Point } from "./scene";
import { ease } from "./effects";
import { meshGeometry, texture, sound } from "./phototypeAssets";
import { glow, wave } from "./phototypeParticles";

export interface PrefabEffect {
  update: (dt: number) => void;
  touch?: () => boolean;
}

// ScanGroupController settings in Unity Resources/Particle/Prefab. All six
// prefabs use width = speed, a ten-second sweep and a local (0,1,0) center.
const scanSpeeds = new Map([
  ["xinglin", 0.32],
  ["kaifu", 0.32],
  ["lunan", 0.6],
  ["tianxin", 0.5],
  ["xiaoxiang", 1.1],
  ["yuelushan", 0.7],
]);
const additive = {
  transparent: true,
  depthWrite: false,
  blending: T.AdditiveBlending,
} as const;
const worldVertex = `
  varying vec3 world;
  void main() {
    vec4 p = modelMatrix * vec4(position, 1.0);
    world = p.xyz;
    gl_Position = projectionMatrix * viewMatrix * p;
  }`;

async function scan(
  root: T.Group,
  blob: Blob,
  speed: number,
  signal: AbortSignal
): Promise<PrefabEffect> {
  // Only self-contained GLBs from the local allowlist. Never resolve a URI
  // supplied by a model against the page or an external asset server.
  const manager = new T.LoadingManager().setURLModifier(() => {
    throw Error("校区扫描模型不能引用外部素材");
  });
  const bytes = await blob.arrayBuffer();
  signal.throwIfAborted();
  const { scene } = await new GLTFLoader(manager).parseAsync(bytes, "");
  signal.throwIfAborted();
  if (!scene.getObjectByProperty("isMesh", true)) throw Error("空校区模型");
  root.add(scene);
  const center = new T.Vector3();
  const scale = new T.Vector3();
  const uniforms = {
    center: { value: center },
    width: { value: speed },
    radius: { value: 0 },
  };
  // School/Scan.shader uses world-space distance and Blend One One.
  const material = new T.ShaderMaterial({
    ...additive,
    premultipliedAlpha: true,
    uniforms,
    vertexShader: worldVertex,
    fragmentShader: `
      varying vec3 world;
      uniform vec3 center;
      uniform float width, radius;
      void main() {
        float d = abs(distance(world, center) - radius);
        float intensity = 1.0 - smoothstep(0.0, max(width * 0.5, 1e-6), d);
        if (intensity < 1e-4) discard;
        gl_FragColor = vec4(0.0, 0.67209816, 1.0, 1.0) * intensity;
      }`,
  });
  scene.traverse((child) => {
    if (!(child instanceof T.Mesh)) return;
    for (const m of [child.material].flat()) m.dispose();
    child.material = material;
  });
  return {
    update(dt) {
      root.localToWorld(center.set(0, 1, 0));
      const width = speed * Math.abs(root.getWorldScale(scale).x);
      uniforms.width.value = width;
      uniforms.radius.value += dt * width;
      if (uniforms.radius.value > width * 10) uniforms.radius.value = 0;
    },
  };
}

function fallbackCandy(root: T.Group) {
  const material = new T.MeshStandardMaterial({ roughness: 0.35 });
  root.add(new T.Mesh(new T.SphereGeometry(0.072, 20, 12), material));
  for (const side of [-1, 1]) {
    const end = new T.Mesh(new T.ConeGeometry(0.045, 0.055, 8), material);
    end.rotation.z = (side * Math.PI) / 2;
    end.position.x = side * 0.085;
    root.add(end);
  }

  return (index: number) =>
    material.color.setHex([0xd54d72, 0xf3a438, 0x53d7b8, 0x668eef][index % 4]);
}

export async function candy(
  point: Point,
  root: T.Group,
  context: Record<string, unknown>,
  signal: AbortSignal,
  resources?: ReadonlyMap<string, Blob>,
  report?: (message: string) => void
): Promise<PrefabEffect> {
  const assets = await Promise.all(
    [0, 1, 2, 3].map(async (index) =>
      Promise.all([
        meshGeometry(resources, "candy-" + index + ".fbx", signal),
        texture(resources, "candy-" + index + ".jpg", signal),
      ])
    )
  );
  signal.throwIfAborted();
  const complete = assets.every(([geometry, map]) => geometry && map);
  let select: (index: number) => void;
  if (complete) {
    const models = assets.map(([geometry, map], i) => {
      const model = new T.Mesh(
        geometry!,
        new T.MeshStandardMaterial({ map, roughness: 0.35 })
      );
      model.name = "Item" + i;
      // Candy.prefab replaces each imported FBX root with the same transform.
      model.rotation.x = -Math.PI / 2;
      model.scale.setScalar(20);
      root.add(model);
      return model;
    });
    select = (index) =>
      models.forEach(
        (model, i) => (model.visible = i === index % models.length)
      );
  } else select = fallbackCandy(root);
  const enter = sound(resources?.get("candy-in"), signal, report);
  const leave = sound(resources?.get("candy-out"), signal, report);
  const value = (name: string, fallback = 0) => {
    const n = Number(context[name]);
    return Number.isFinite(n) ? n : fallback;
  };
  const speed = -T.MathUtils.degToRad(10 * value("rotate_speed", 1));
  const random = (axis: string) =>
    (Math.random() * 2 - 1) * value("range_" + axis);
  function spawn() {
    const index = T.MathUtils.randInt(1, 99);
    select(index);
    root.position.set(random("x"), random("y"), -random("z"));
  }
  point.action ??= {
    index: point.index,
    uuid: point.uuid,
    name: "touch",
    parameter: JSON.stringify({
      uid: 0,
      handler: point.uuid,
      action: "touch",
      parameter: "data",
      mode: [],
    }),
  };

  spawn();
  let cooldown = 0,
    opening = 0.3;
  return {
    touch() {
      if (signal.aborted || cooldown > 0) return false;
      cooldown = 2;
      leave?.();
      return true;
    },
    update(dt) {
      root.rotation.y += dt * speed;
      if (cooldown > 0) {
        if (dt + 1e-9 < cooldown) {
          cooldown -= dt;
          root.scale.setScalar(
            1 - ease("BOUNCE_IN", Math.min(1, (2 - cooldown) / 0.1))
          );
          return;
        }
        dt = Math.max(0, dt - cooldown);
        cooldown = 0;
        spawn();
        enter?.();
        opening = 0;
      }
      opening = Math.min(0.3, opening + dt);
      root.scale.setScalar(ease("BOUNCE_IN", opening / 0.3));
    },
  };
}

export function bindPrefabEffect(
  point: Point,
  root: T.Group,
  effect: PrefabEffect
) {
  point.object.add(root);
  point.prefabEffect = {
    ...effect,
    update(dt) {
      for (let obj: T.Object3D | null = root; obj; obj = obj.parent)
        if (!obj.visible) return;
      effect.update(dt);
    },
  };
  effect.update(0);
}

export async function attachPhototype(
  point: Point,
  report: (message: string) => void,
  signal: AbortSignal,
  schools?: ReadonlyMap<string, Blob>
): Promise<boolean> {
  signal.throwIfAborted();
  const data = normalizeUnityPreviewData(point.data.data);
  if (!isRecord(data)) return false;
  const context = normalizeUnityPreviewData(data.context);
  if (!isRecord(context)) return false;
  const root = new T.Group();
  let effect: PrefabEffect;
  let name: string;
  let detail = "";
  if (data.type === "candy") {
    name = "candy";
    effect = await candy(point, root, context, signal, schools, report);
    const models = root.children.length === 4 ? "四款内置模型" : "简化模型";
    const audio =
      schools?.has("candy-in") && schools.has("candy-out")
        ? "开合音效"
        : "无内置音效";
    detail = models + "、" + audio;
  } else if (data.type === "particle" && typeof context.index === "string") {
    name = context.index.toLowerCase();
    const speed = scanSpeeds.get(name);
    if (speed) {
      const blob = schools?.get(name);
      if (!blob) return false;
      try {
        effect = await scan(root, blob, speed, signal);
      } catch {
        signal.throwIfAborted();
        report("校区扫描模型加载失败 " + name);
        return false;
      }
    } else if (name === "wave" || name === "glow" || name === "yellowglow") {
      const particle =
        name === "wave"
          ? await wave(root, signal, schools)
          : await glow(root, name === "yellowglow", signal, schools);
      effect = particle;
      detail = particle.textured
        ? "已载入原始粒子素材"
        : "部分粒子素材缺失，使用简化外观";
    } else return false;
  } else return false;
  signal.throwIfAborted();
  root.name = "Phototype " + name;
  bindPrefabEffect(point, root, effect);
  report(
    "近似还原 Phototype 特效 " +
      name +
      (detail ? "（" + detail + "）" : "") +
      " (" +
      point.object.name +
      ")"
  );
  return true;
}
