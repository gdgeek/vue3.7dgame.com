import * as T from "three";
import { meshGeometry, texture, type LocalAssets } from "./phototypeAssets";

const additive = {
  transparent: true,
  depthWrite: false,
  blending: T.AdditiveBlending,
  toneMapped: false,
} as const;

const horizontal = -Math.PI / 2;
const disc = (map: T.Texture | null, radius: number) => {
  const mesh = new T.Mesh(
    map
      ? new T.PlaneGeometry(1, 1)
      : new T.RingGeometry(radius - 0.025, radius, 96),
    new T.MeshBasicMaterial({ ...additive, map, side: T.DoubleSide })
  );
  mesh.rotation.x = horizontal;
  return mesh;
};

// The alpha and size curves are linear. Unity serializes gradient key times
// as unsigned 16-bit integers, independent of the RGB key times.
function pulse(t: number) {
  const x = t * 65535;
  const mix = T.MathUtils.lerp;
  if (x < 16191) return mix(0.39215687, 1, x / 16191);
  if (x < 35659) return mix(1, 0.8235294, (x - 16191) / (35659 - 16191));
  if (x < 50501) return mix(0.8235294, 1, (x - 35659) / (50501 - 35659));
  return mix(1, 0.39215687, (x - 50501) / (65535 - 50501));
}

export async function wave(
  root: T.Group,
  signal: AbortSignal,
  files?: LocalAssets
) {
  const map = await texture(files, "Circle_17.png", signal);
  signal.throwIfAborted();
  const ring = disc(map, 0.5);
  root.add(ring);
  // Wave.prefab emits 1.8 particles per simulation second, simSpeed 0.2.
  // Only one 0.5s quad can be alive. A five-second prewarm emits nine quads.
  let elapsed = 0;
  return {
    textured: !!map,
    update(dt: number) {
      elapsed = (elapsed + dt * 0.2) % (1 / 1.8);
      const t = Math.min(1, elapsed / 0.5);
      const peak = 32189 / 65535;
      ring.visible = t < 1;
      ring.scale.setScalar(
        10 * Math.max(0, (t - 0.00415802) / (1 - 0.00415802))
      );
      ring.material.opacity =
        0.23921569 * (t < peak ? t / peak : (1 - t) / (1 - peak));
      ring.material.color
        .setRGB(0, T.MathUtils.lerp(0.40828085, 0.12941177, t), 1)
        .multiplyScalar(2 * 0.7794118);
    },
  };
}

const aqua = new T.Color(0.5882353, 0.98039216, 1);
const blue = new T.Color(0.5411765, 0.7294118, 0.9843138);
const light = new T.Color(0.5176471, 0.7137255, 0.9843138);
const middle = new T.Color(0.03676468, 0.56156176, 1);
const columnMiddle = new T.Color(0.21323532, 0.6418863, 1);

function gradient(
  out: T.Color,
  t: number,
  peak: number,
  a: T.Color,
  b: T.Color,
  c: T.Color
) {
  const x = t * 65535;
  return x < peak
    ? out.lerpColors(a, b, x / peak)
    : out.lerpColors(b, c, (x - peak) / (65535 - peak));
}

export async function glow(
  root: T.Group,
  yellow: boolean,
  signal: AbortSignal,
  files?: LocalAssets
) {
  const [outerMap, innerMap, particleMap, columnMap, geometry] =
    await Promise.all([
      texture(files, "Circle_10.png", signal),
      texture(files, "Circle_16.png", signal),
      texture(files, "Glow_9.png", signal),
      texture(files, "Light_5.png", signal),
      meshGeometry(files, "Cylinder_1.FBX", signal),
    ]);
  signal.throwIfAborted();
  const outer = disc(outerMap, 0.38);
  const inner = disc(innerMap, 0.33);
  outer.scale.setScalar(7);
  inner.scale.setScalar(7);
  const column = new T.Mesh(
    geometry ??
      new T.CylinderGeometry(1.46, 1.46, 3.03, 48, 1, true).translate(
        0,
        1.515,
        0
      ),
    new T.MeshBasicMaterial({
      ...additive,
      map: columnMap,
      side: T.DoubleSide,
      opacity: columnMap ? 1 : 0.08,
    })
  );
  if (geometry) {
    column.rotation.x = horizontal;
    column.scale.setScalar(7);
  }
  root.add(outer, inner, column);
  const outerTint = yellow
    ? new T.Color(0.9150943, 0.5495008, 0.09064613)
    : new T.Color(0.11743506, 0.39632347, 0.8584906);
  const innerTint = yellow
    ? new T.Color(0.9137255, 0.54901963, 0.09019608)
    : new T.Color(0.090196066, 0.46759465, 0.8509804);
  const columnTint = yellow
    ? innerTint
    : new T.Color(0.13656996, 0.4932218, 0.8773585);

  // Glow_9 is a camera-facing particle pool. Five births per second and a
  // two-second lifetime. The local cone points up and has negative speed.
  const sparks = Array.from({ length: 10 }, (_, i) => {
    const sprite = new T.Sprite(
      new T.SpriteMaterial({ ...additive, map: particleMap })
    );
    sprite.visible = false;
    root.add(sprite);
    return { sprite, age: -(i + 1) / 5, size: 0 };
  });
  signal.addEventListener(
    "abort",
    () => {
      for (const { sprite } of sparks) sprite.material.dispose();
      particleMap?.dispose();
    },
    { once: true }
  );

  // Two horizontal layers use simSpeed 0.5, the mesh uses 0.1. Each has a
  // one-second prewarm in simulation time and a ten-second particle lifetime.
  let elapsed = 0;
  return {
    textured: !!(outerMap && innerMap && particleMap && columnMap && geometry),
    update(dt: number) {
      elapsed += dt;
      const phase = (1 + elapsed * 0.5) % 10;
      const t = phase / 10;
      const slow = (1 + elapsed * 0.1) % 10;
      const angle = Math.PI / 18;
      outer.rotation.z = angle - (phase * Math.PI) / 2;
      inner.rotation.z = angle + (phase * Math.PI) / 2;
      column.rotation[geometry ? "z" : "y"] = angle + (slow * Math.PI) / 2;
      gradient(outer.material.color, t, 33153, aqua, blue, aqua)
        .multiply(outerTint)
        .multiplyScalar(2 * 0.8235294);
      outer.material.opacity = 0.459 * pulse(t);
      gradient(inner.material.color, t, 31804, blue, middle, light)
        .multiply(innerTint)
        .multiplyScalar(2 * 0.7794118);
      inner.material.opacity = 0.484;
      gradient(
        column.material.color,
        slow / 10,
        31804,
        blue,
        columnMiddle,
        light
      ).multiply(columnTint);
      for (const spark of sparks) {
        const { sprite } = spark;
        spark.age += dt;
        if (spark.age < 0) continue;
        if (!sprite.visible || spark.age >= 2) {
          spark.age %= 2;
          const radius = 2 * Math.sqrt(Math.random()),
            theta = Math.random() * Math.PI * 2;
          sprite.position.set(
            radius * Math.cos(theta),
            3.16,
            radius * Math.sin(theta)
          );
          spark.size = 0.5 + Math.random() * 0.2;
          sprite.visible = true;
        }
        const life = spark.age / 2;
        sprite.position.y = 3.16 - 0.7 * spark.age;
        sprite.scale.setScalar(
          spark.size *
            (particleMap ? 1 : 0.06) *
            Math.max(0.16080171, 1 - 0.843312 * life)
        );
        gradient(sprite.material.color, life, 33153, aqua, blue, aqua);
        sprite.material.opacity = pulse(life);
      }
    },
  };
}
