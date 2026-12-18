import { Box3, LoadingManager, Mesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VOXLoader } from "@/assets/js/voxel/VOXLoader.js";

const maxBytes = 32 * 1024 * 1024;

async function readFile(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal,
  });
  if (!response.ok || !response.body) {
    void response.body?.cancel().catch(() => {});
    throw new Error("模型文件读取失败");
  }
  const reader = response.body.getReader();
  try {
    const chunks: Uint8Array[] = [];
    let length = 0;
    if (Number(response.headers.get("content-length")) > maxBytes)
      throw new Error("模型文件过大");
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) throw new Error("模型文件过大");
      chunks.push(value);
    }
    const file = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      file.set(chunk, offset);
      offset += chunk.length;
    }
    return file.buffer;
  } finally {
    void reader.cancel().catch(() => {});
  }
}

function bounds(box: Box3) {
  if (box.isEmpty()) throw new Error("模型没有可测量的几何体");
  return {
    size: box.getSize(new Vector3()),
    center: box.getCenter(new Vector3()),
  };
}

function measureVoxel(buffer: ArrayBuffer) {
  const chunk = new VOXLoader().parse(buffer)?.[0];
  if (!chunk || !("data" in chunk) || !(chunk.data instanceof Uint8Array))
    throw new Error("VOX 文件缺少体素数据");
  const { data, size } = chunk;
  if ([size.x, size.y, size.z].some((n) => n < 1 || n > 256))
    throw new Error("VOX 尺寸无效");

  // Use the same (x, z, -y) axes and unit cells as VOXMesh without allocating
  // a volume and potentially millions of triangles just to get the extrema.
  const box = new Box3();
  const point = new Vector3();
  for (let i = 0; i < data.length; i += 4) {
    const x = data[i],
      y = data[i + 1],
      z = data[i + 2];
    if (x >= size.x || y >= size.y || z >= size.z)
      throw new Error("VOX 坐标超出文件尺寸");
    box.expandByPoint(
      point.set(x - size.x / 2, z - size.z / 2, size.y / 2 - y - 1)
    );
  }
  box.max.addScalar(1);
  return { ...bounds(box), count: data.length / 4 };
}

function validateGlb(buffer: ArrayBuffer) {
  const header = new DataView(buffer);
  const bin = buffer.byteLength >= 20 ? 20 + header.getUint32(12, true) : 0;
  if (
    !bin ||
    header.getUint32(0, true) !== 0x46546c67 ||
    header.getUint32(4, true) !== 2 ||
    header.getUint32(8, true) !== buffer.byteLength ||
    header.getUint32(12, true) > 2 * 1024 * 1024 ||
    header.getUint32(16, true) !== 0x4e4f534a ||
    bin + 8 > buffer.byteLength ||
    header.getUint32(bin + 4, true) !== 0x004e4942 ||
    bin + 8 + header.getUint32(bin, true) !== buffer.byteLength
  )
    throw new Error("无法安全读取 GLB 文件");
}

async function measureGlb(buffer: ArrayBuffer, signal: AbortSignal) {
  validateGlb(buffer);
  // The thumbnail path also loads textures and decoders. For repair, allow
  // only embedded geometry; never follow a URL supplied by the model.
  const manager = new LoadingManager().setURLModifier(() => {
    throw new Error("模型引用了外部文件");
  });
  const loader = new GLTFLoader(manager);
  loader.register(({ json }) => {
    if (json.buffers?.length !== 1 || json.buffers[0].uri != null)
      throw new Error("请使用内嵌几何数据的 GLB 模型");
    let bytes = 0;
    for (const view of json.bufferViews) {
      bytes += view.byteLength;
      if (
        !Number.isSafeInteger(bytes) ||
        view.byteLength < 0 ||
        bytes > maxBytes
      )
        throw new Error("模型数据过大");
    }
    let elements = 0;
    for (const accessor of json.accessors) {
      elements += accessor.count;
      if (
        !Number.isSafeInteger(elements) ||
        accessor.count < 0 ||
        elements > 16_000_000 ||
        accessor.sparse ||
        accessor.bufferView == null
      )
        throw new Error("无法安全读取模型顶点");
    }
    let primitives = 0;
    let vertices = 0;
    const visited = new Set<number>();
    const visit = (id: number, depth: number) => {
      const node = json.nodes[id];
      if (!node || visited.has(id) || depth > 128 || visited.size >= 4096)
        throw new Error("模型节点层级无效或过于复杂");
      visited.add(id);
      if (node.mesh != null) {
        const parts = json.meshes[node.mesh].primitives;
        primitives += parts.length;
        if (primitives > 8192 || node.extensions?.EXT_mesh_gpu_instancing)
          throw new Error("模型实例过多或不支持");
        for (const part of parts) {
          vertices += json.accessors[part.attributes.POSITION].count;
          if (vertices > 4_000_000 || (part.mode != null && part.mode !== 4))
            throw new Error("模型顶点过多或不是三角网格");
        }
      }
      for (const child of node.children ?? []) visit(child, depth + 1);
    };
    const scene = json.scenes[json.scene ?? 0];
    for (const root of scene.nodes) visit(root, 0);
    json.scene = 0;
    json.scenes = [scene];
    json.animations = [];
    for (const mesh of json.meshes)
      for (const primitive of mesh.primitives) delete primitive.material;
    return { name: "resourceBounds" };
  });
  const { scene } = await loader.parseAsync(buffer, "");
  let faces = 0;
  try {
    signal.throwIfAborted();
    scene.traverse((child) => {
      if (!(child instanceof Mesh)) return;
      const geometry = child.geometry;
      // Measure the loaded vertices instead of trusting stale accessor min/max.
      geometry.computeBoundingBox();
      faces += (geometry.index ?? geometry.getAttribute("position")).count / 3;
    });
    return {
      ...bounds(new Box3().setFromObject(scene)),
      faces: Math.round(faces),
    };
  } finally {
    scene.traverse((child) => {
      if (!(child instanceof Mesh)) return;
      child.geometry.dispose();
      const materials = Array.isArray(child.material)
        ? child.material
        : [child.material];
      for (const material of materials) material.dispose();
    });
  }
}

export async function measureModel(
  type: "voxel" | "polygen",
  url: string,
  signal: AbortSignal
) {
  const buffer = await readFile(url, signal);
  signal.throwIfAborted();
  return type === "voxel" ? measureVoxel(buffer) : measureGlb(buffer, signal);
}
