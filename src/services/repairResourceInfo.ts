import { getMeta, type metaInfo } from "@/api/v1/meta";
import type { ResourceInfo } from "@/api/v1/resources/model";
import {
  measureResourceInfo,
  needsResourceInfoRepair,
} from "@/utils/resourceInfoRepair";
import request from "@/utils/request";

type SaveSource =
  | { kind: "scene"; data: unknown; metas?: metaInfo[] }
  | { kind: "entity"; data: unknown; resources?: ResourceInfo[] };

type Node = {
  type?: string;
  parameters?: Record<string, unknown>;
  children?: { entities?: Node[]; modules?: Node[]; addons?: Node[] };
};

const parseNode = (data: unknown): Node =>
  typeof data === "string" ? JSON.parse(data) : (data as Node);

function addId(ids: Set<number>, value: unknown) {
  if (
    typeof value !== "number" &&
    !(typeof value === "string" && /^[1-9]\d*$/.test(value))
  )
    return;
  const id = Number(value);
  if (Number.isSafeInteger(id) && id > 0) ids.add(id);
}

// Match Meta2Resources, including old single-type fields and image targets.
function collectResources(data: unknown, ids: Set<number>) {
  const root = parseNode(data);
  const stack = [root];
  const seen = new Set<Node>();
  while (stack.length) {
    const node = stack.pop();
    if (!node || seen.has(node)) continue;
    seen.add(node);
    const type = node.type?.toLowerCase() ?? "";
    const legacy = ["polygen", "picture", "voxel", "sound", "video"].includes(
      type
    )
      ? node.parameters?.[type]
      : undefined;
    addId(ids, node.parameters?.resource ?? legacy);
    for (const child of node.children?.entities ?? []) stack.push(child);
  }
  for (const addon of root?.children?.addons ?? []) {
    addId(
      ids,
      addon?.parameters?.resource ||
        (addon?.type === "ImageTarget" && addon.parameters?.picture)
    );
  }
}

const readResource = async (id: number, signal: AbortSignal) =>
  (
    await request<ResourceInfo>({
      url: `/v1/resources/${id}?expand=file,author`,
      method: "get",
      signal,
      skipErrorMessage: true,
    })
  ).data;

const sameFile = (a: ResourceInfo, b: ResourceInfo) =>
  a.id === b.id &&
  a.type === b.type &&
  a.file?.id === b.file?.id &&
  a.file?.md5 === b.file?.md5;

async function repairOne(
  id: number,
  cached: ResourceInfo | undefined,
  actorId: number,
  signal: AbortSignal,
  current: () => boolean
) {
  if (cached && !needsResourceInfoRepair(cached.type, cached.info)) return;

  let resource = await readResource(id, signal);
  if (resource.id !== id || !resource.file?.id || !resource.file.url) return;
  if (needsResourceInfoRepair(resource.type, resource.info)) {
    if (!current() || resource.author?.id !== actorId) return;
    const measured = await measureResourceInfo(
      resource.type,
      resource.info,
      resource.file.url,
      signal
    );
    if (!current() || needsResourceInfoRepair(resource.type, measured)) return;
    // Measurement may take several seconds. Never replace newer info or apply it to a different file.
    const latest = await readResource(id, signal);
    if (
      !current() ||
      !sameFile(resource, latest) ||
      latest.author?.id !== actorId ||
      latest.info !== resource.info
    )
      return;
    const response = await request<ResourceInfo>({
      url: `/v1/resources/${id}`,
      method: "put",
      data: { info: JSON.stringify(measured) },
      signal,
      skipErrorMessage: true,
    });
    if (
      !sameFile(resource, response.data) ||
      needsResourceInfoRepair(resource.type, response.data.info)
    )
      return;
    resource = response.data;
  }
  if (cached && current() && sameFile(cached, resource))
    cached.info = resource.info;
}

function planRepairs(source: SaveSource) {
  const resources = new Map<number, ResourceInfo>();
  const missingMetas = new Set<number>();
  const ids = new Set<number>();
  const collect = (data: unknown, known?: ResourceInfo[]) => {
    for (const resource of known ?? []) resources.set(resource.id, resource);
    collectResources(data, ids);
  };
  if (source.kind === "entity") {
    collect(source.data, source.resources);
  } else {
    const metas = new Map(source.metas?.map((meta) => [meta.id, meta]));
    const used = new Set<number>();
    for (const module of parseNode(source.data)?.children?.modules ?? [])
      addId(used, module?.parameters?.meta_id);
    for (const id of used) {
      const meta = metas.get(id);
      if (meta?.data == null) missingMetas.add(id);
      else collect(meta.data, meta.resources);
    }
  }
  for (const id of ids) {
    const known = resources.get(id);
    if (known && !needsResourceInfoRepair(known.type, known.info))
      ids.delete(id);
  }
  return { ids, resources, missingMetas, collect };
}

async function runRepairs(
  { ids, resources, missingMetas, collect }: ReturnType<typeof planRepairs>,
  actorId: number,
  isCurrent: () => boolean
) {
  const controller = new AbortController();
  const { signal } = controller;
  const current = () => !signal.aborted && isCurrent();
  async function run(items: Set<number>, work: (id: number) => Promise<void>) {
    const pending = items.values();
    const worker = async () => {
      while (current()) {
        const next = pending.next();
        if (next.done) return;
        try {
          await work(next.value);
        } catch {
          // An inaccessible or unsupported resource must not discard the editor save.
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, items.size) }, worker));
  }

  const repair = async () => {
    if (missingMetas.size) {
      await run(missingMetas, async (id) => {
        const meta = (
          await getMeta(id, { expand: "resources" }, signal, {
            skipErrorMessage: true,
          })
        ).data;
        if (meta.id === id) collect(meta.data, meta.resources);
      });
    }
    await run(ids, (id) =>
      repairOne(id, resources.get(id), actorId, signal, current)
    );
  };
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    await Promise.race([
      new Promise<void>((resolve) =>
        signal.addEventListener("abort", () => resolve(), { once: true })
      ),
      repair(),
    ]);
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}

/** Keep ordinary saves synchronous up to their original request. Only wait for missing info. */
export function saveWithResourceInfo<T>(
  source: SaveSource,
  actorId: number | null | undefined,
  isCurrent: () => boolean,
  save: () => Promise<T>,
  write?: { skipResourceRepair?: boolean }
): Promise<T> {
  if (!actorId || write?.skipResourceRepair) return save();
  let plan: ReturnType<typeof planRepairs>;
  try {
    plan = planRepairs(source);
  } catch {
    // Malformed editor data is still handled by the normal save validation.
    return save();
  }
  if (!plan.ids.size && !plan.missingMetas.size) return save();
  return runRepairs(plan, actorId, isCurrent).then(() => {
    if (!isCurrent()) throw new Error("编辑器会话已切换，请重新保存");
    return save();
  });
}
