import * as T from "three";

type Row = Record<string, unknown>;
const record = (v: unknown): Row =>
  typeof v === "object" && v !== null ? (v as Row) : {};

// Clamp only the lookup so interior pixels keep their authored UVs.
// A half texel isolates bilinear samples. Subsampled video can also carry
// chroma from the adjacent row/column into the first decoded texel, so use
// the second texel center where the crop is wide enough. Never inset an
// uncut side. Query the actual GPU frame size to handle resolution changes.
const croppedVideoMap = `
#ifdef USE_MAP
  vec2 frameSize = max(vec2(textureSize(map, 0)), vec2(1.0));
  vec2 span = xrVideoCrop.zw - xrVideoCrop.xy;
  vec2 margin = min(0.5 * span, (0.5 + step(vec2(4.0), span * frameSize)) / frameSize);
  vec2 lower = xrVideoCrop.xy + margin * sign(xrVideoCrop.xy);
  vec2 upper = xrVideoCrop.zw - margin * sign(1.0 - xrVideoCrop.zw);
  vec2 xrVideoUv = clamp(vMapUv, lower, upper);
#endif
${T.ShaderChunk.map_fragment.replace("vMapUv", "xrVideoUv")}
`;

export function configureSurface(
  mesh: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>,
  data: Row,
  video: boolean
) {
  const crop = record(data.uvRect);
  let bounds: T.Vector4 | undefined;
  const x = crop.x ?? 0,
    y = crop.y ?? 0,
    w = crop.width ?? 1,
    h = crop.height ?? 1;
  if (
    typeof x === "number" &&
    typeof y === "number" &&
    typeof w === "number" &&
    typeof h === "number" &&
    x >= 0 &&
    y >= 0 &&
    x < 1 &&
    y < 1 &&
    w > 0 &&
    h > 0 &&
    x + w <= 1.000001 &&
    y + h <= 1.000001
  ) {
    const uv = mesh.geometry.getAttribute("uv");
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, x + w * uv.getX(i), y + h * uv.getY(i));
    uv.needsUpdate = true;
    const right = Math.min(1, x + w),
      top = Math.min(1, y + h);
    if (video && (x > 0 || y > 0 || right < 1 || top < 1))
      bounds = new T.Vector4(x, y, right, top);
  }
  const mat = mesh.material;
  if (data.blendMode === "additive") mat.blending = T.AdditiveBlending;
  if (!video) return;
  const key = { value: 0 };
  // Three has already decoded sRGB at map_fragment. Match VideoUI's soft
  // black key in display space, without touching the decoder or blend mode.
  const gate = { value: 0 };
  const gateRect = { value: bounds ?? new T.Vector4(0, 0, 1, 1) };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.xrGate = gate;
    shader.uniforms.xrGateRect = gateRect;
    shader.uniforms.xrBlackKey = key;
    if (bounds) {
      shader.uniforms.xrVideoCrop = { value: bounds };
      shader.fragmentShader =
        "uniform vec4 xrVideoCrop;\n" + shader.fragmentShader;
    }
    shader.fragmentShader =
      "uniform vec4 xrGateRect; uniform float xrGate, xrBlackKey;\n" +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `
      ${bounds ? croppedVideoMap : "#include <map_fragment>"}
      if (xrBlackKey > 0.5) {
        float peak=max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b));
        float level=peak<0.0031308?peak*12.92:1.055*pow(peak,1.0/2.4)-0.055;
        diffuseColor.a*=smoothstep(0.035,0.16,level);
      }
      #ifdef USE_MAP
        if(xrGate > 0.5){
          vec2 p=(vMapUv-xrGateRect.xy)/max(xrGateRect.zw-xrGateRect.xy,vec2(1e-6))*2.-1.;
          float r=length(p);
          if(r>1.)discard;
          diffuseColor=mix(diffuseColor,vec4(.02,.6,1.,opacity),smoothstep(.916,.96,r));
        }
      #endif`
      );
  };
  mat.customProgramCacheKey = () =>
    bounds ? "xr-video-key-crop-v2" : "xr-video-key-v1";
  return Object.assign(
    (on: boolean) => {
      key.value = on ? 1 : 0;
    },
    {
      gate: (on: boolean) => {
        gate.value = on ? 1 : 0;
      },
    }
  );
}

export interface Cue {
  start: number;
  end: number;
  text: string;
}
export interface Caption {
  text: string;
  color?: string;
  size?: number;
  primary?: boolean;
}
export function mediaInfo(value: unknown) {
  if (typeof value !== "string") return record(value);
  try {
    return record(JSON.parse(value));
  } catch {
    return {};
  }
}
export function readCues(source: unknown, external = false): Cue[] {
  const doc = record(source);
  const rows = external ? (doc.version === 1 ? doc.cues : null) : doc.subtitles;
  if (!Array.isArray(rows) || rows.length > 3000) return [];
  const cues: Cue[] = [];
  for (const row of rows) {
    const cue = record(row);
    const start = external ? Number(cue.startMs) / 1000 : Number(cue.start);
    const end = external ? Number(cue.endMs) / 1000 : Number(cue.end ?? -1);
    if (
      external &&
      (!Number.isSafeInteger(cue.startMs) || !Number.isSafeInteger(cue.endMs))
    )
      continue;
    if (
      !Number.isFinite(start) ||
      start < 0 ||
      !Number.isFinite(end) ||
      (end <= start && (external || end !== -1)) ||
      typeof cue.text !== "string" ||
      !cue.text.trim()
    )
      continue;
    const text = [cue.text, cue.translation]
      .filter((t) => typeof t === "string" && t.trim())
      .join("\n")
      .slice(0, 1000);
    cues.push({ start, end: end === -1 ? Infinity : end, text });
  }
  return cues.sort((a, b) => a.start - b.start);
}

// A camera-space surface works in immersive sessions where DOM overlays are unavailable.
export function createCaptionDisplay(
  camera: T.PerspectiveCamera,
  yOffset = -0.32
) {
  let mesh: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial> | undefined;
  let previous = "";
  return (captions: Caption[]) => {
    const next = JSON.stringify(captions);
    if (previous === next) return;
    previous = next;
    if (!captions.length) {
      if (mesh) mesh.visible = false;
      return;
    }
    if (!mesh) {
      const canvas = document.createElement("canvas");
      canvas.width = 1536;
      canvas.height = 384;
      const map = new T.CanvasTexture(canvas);
      map.colorSpace = T.SRGBColorSpace;
      mesh = new T.Mesh(
        new T.PlaneGeometry(1, 0.25),
        new T.MeshBasicMaterial({
          map,
          transparent: true,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
        })
      );
      mesh.renderOrder = 100000;
      mesh.position.set(0, yOffset, -1.15);
      mesh.raycast = () => {};
      camera.add(mesh);
    }
    mesh.visible = true;
    const tex = mesh.material.map!;
    const canvas = tex.image as HTMLCanvasElement;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    captions.slice(0, 2).forEach(({ text, color, size }, i) => {
      const lines = text.split("\n").slice(0, 3);
      const y = captions.length > 1 ? 96 + i * 192 : 275;
      const px = Math.min(
        155 / lines.length,
        T.MathUtils.clamp((size || 28) * 2, 32, 78)
      );
      ctx.font = "600 " + px + "px sans-serif";
      const w = Math.min(
        1520,
        Math.max(...lines.map((s) => ctx.measureText(s).width)) + 56
      );
      ctx.fillStyle = "rgba(6,10,20,0.74)";
      ctx.fillRect(
        (1536 - w) / 2,
        y - (lines.length * px + 24) / 2,
        w,
        lines.length * px + 24
      );
      ctx.fillStyle = color && /^#[a-f0-9]{6}$/i.test(color) ? color : "white";
      lines.forEach((s, j) =>
        ctx.fillText(s, 768, y + (j - (lines.length - 1) / 2) * px, 1460)
      );
    });
    tex.needsUpdate = true;
  };
}
