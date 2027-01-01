import type { metaInfo } from "@/api/v1/meta";
import { readAudioSubtitles } from "@/utils/audioSubtitles";

/** 场景节点参数（来自后端 JSON，字段可变） */
interface MetaNodeParameters {
  uuid: string;
  action?: string;
  voice?: unknown;
  phrase?: unknown;
  pinyin?: unknown;
  parameter?: unknown;
  name?: string;
  animations?: unknown;
  data?: unknown;
  [key: string]: unknown;
}

/** 场景节点子节点集合 */
interface MetaNodeChildren {
  components?: MetaNode[];
  [key: string]: MetaNode[] | MetaNode | undefined;
}

/** 场景树节点 */
interface MetaNode {
  type?: string;
  parameters: MetaNodeParameters;
  children?: MetaNodeChildren;
}

export interface ActionInfo {
  uuid: string;
  name: string | null;
  phrase?: string;
  pinyin?: string;
  parameter: unknown;
  type: string | null;
  parentUuid?: string | null;
}

export interface EntityInfo {
  uuid: string;
  name: string | null;
  animations?: unknown;
  moved?: boolean;
  rotate?: boolean;
  hasTooltips?: boolean;
  hasSubtitles?: boolean;
}

export interface MetaResourceIndex {
  action: ActionInfo[];
  trigger: unknown[];
  polygen: EntityInfo[];
  picture: EntityInfo[];
  video: EntityInfo[];
  voxel: EntityInfo[];
  phototype: EntityInfo[];
  text: EntityInfo[];
  sound: EntityInfo[];
  entity: EntityInfo[];
  events: { inputs: MetaEventInfo[]; outputs: MetaEventInfo[] };
}

export interface MetaEventInfo {
  title: string;
  uuid: string;
  name?: string;
  type?: string;
}

function normalizeEvents(events: unknown): MetaEventInfo[] {
  if (!Array.isArray(events)) return [];
  return events
    .map((event) => {
      if (typeof event === "string") {
        const normalized = event.trim();
        if (!normalized) return undefined;
        return {
          title: normalized,
          uuid: normalized,
          name: normalized,
        };
      }

      if (!event || typeof event !== "object") return undefined;

      const eventObject = event as {
        title?: unknown;
        uuid?: unknown;
        name?: unknown;
        type?: unknown;
      };

      const title =
        typeof eventObject.title === "string" && eventObject.title.trim()
          ? eventObject.title.trim()
          : typeof eventObject.name === "string" && eventObject.name.trim()
            ? eventObject.name.trim()
            : typeof eventObject.uuid === "string" && eventObject.uuid.trim()
              ? eventObject.uuid.trim()
              : typeof eventObject.type === "string" && eventObject.type.trim()
                ? eventObject.type.trim()
                : "";

      const uuid =
        typeof eventObject.uuid === "string" && eventObject.uuid.trim()
          ? eventObject.uuid.trim()
          : typeof eventObject.type === "string" && eventObject.type.trim()
            ? eventObject.type.trim()
            : typeof eventObject.name === "string" && eventObject.name.trim()
              ? eventObject.name.trim()
              : title;

      if (!title || !uuid) return undefined;

      return {
        title,
        uuid,
        ...(typeof eventObject.name === "string" && eventObject.name.trim()
          ? { name: eventObject.name.trim() }
          : {}),
        ...(typeof eventObject.type === "string" && eventObject.type.trim()
          ? { type: eventObject.type.trim() }
          : {}),
      };
    })
    .filter((eventItem): eventItem is MetaEventInfo => Boolean(eventItem));
}

function parseAction(
  node: MetaNode | undefined,
  parentUuid?: string
): ActionInfo | null {
  if (typeof node?.parameters?.uuid !== "string") return null;
  const hasPhrase = Object.prototype.hasOwnProperty.call(
    node.parameters,
    "phrase"
  );
  const isCustomVoice =
    node.type === "Voice" &&
    (hasPhrase ||
      Object.prototype.hasOwnProperty.call(node.parameters, "pinyin"));
  const phrase = hasPhrase ? node.parameters.phrase : node.parameters.action;
  // Earlier editor versions stored a voice key without an action. Never
  // substitute it for custom data or change the persisted command.
  const legacyVoice =
    node.type === "Voice" &&
    !isCustomVoice &&
    typeof node.parameters.voice === "string"
      ? node.parameters.voice
      : undefined;
  if (
    node.parameters.action === undefined &&
    legacyVoice === undefined &&
    !isCustomVoice
  )
    return null;
  return {
    uuid: node.parameters.uuid,
    name: node.parameters.action ?? legacyVoice ?? null,
    parameter: node.parameters.parameter ?? null,
    type: node.type ?? null,
    // This is a display index only. Preserve custom-field presence, including
    // invalid values, so Blockly never reinterprets them as an old action key.
    ...(isCustomVoice
      ? {
          phrase: typeof phrase === "string" ? phrase : "",
          pinyin:
            typeof node.parameters.pinyin === "string"
              ? node.parameters.pinyin
              : "",
        }
      : {}),
    ...(node.type === "Tooltip" ? { parentUuid: parentUuid ?? null } : {}),
  };
}

const pointTypes = [
  "polygen",
  "entity",
  "voxel",
  "video",
  "picture",
  "text",
  "phototype",
  "sound",
] as const;
type PointType = (typeof pointTypes)[number];
type OnModel = (resourceId: string, point: EntityInfo) => void;

function parsePoint(node: MetaNode, type: PointType): EntityInfo {
  const parameters = node.parameters;
  const components = node.children?.components;
  const hasComponent = (name: string) =>
    Array.isArray(components) &&
    components.some((child) => child?.type === name);
  return {
    uuid: parameters.uuid,
    name: parameters.name ?? null,
    ...(type === "polygen"
      ? { animations: parameters.animations ?? null }
      : {}),
    ...(["polygen", "picture", "entity"].includes(type)
      ? {
          moved: hasComponent("Moved"),
          rotate: hasComponent("Rotate"),
          hasTooltips: hasComponent("Tooltip"),
        }
      : {}),
    ...(type === "phototype" ? { data: parameters.data ?? null } : {}),
  };
}

function mediaSubtitleLookup(resources: metaInfo["resources"]) {
  const byId = new Map<string, metaInfo["resources"][number]>();
  for (const item of Array.isArray(resources) ? resources : []) {
    if (item?.id == null) continue;
    const id = String(item.id);
    const previous = byId.get(id);
    // A typed record supersedes a legacy link, even for non-media assets.
    if (
      !previous ||
      (item.type != null &&
        (previous.type == null || item.hasSubtitle === true))
    ) {
      byId.set(id, item);
    }
  }

  // Only parse referenced media, caching both valid and invalid inline cues.
  const inline = new Map<string, boolean>();
  return (id: string, type: "audio" | "video") => {
    const item = byId.get(id);
    if (!item || (item.type != null && item.type !== type)) return false;
    if (item.type === type && item.hasSubtitle === true) return true;
    let available = inline.get(id);
    if (available === undefined) {
      available = readAudioSubtitles(item.info).length > 0;
      inline.set(id, available);
    }
    return available;
  };
}

// Traverse once in display order. A malformed node must not hide its valid
// children, siblings or the independently loaded event catalog.
function walk(
  root: MetaNode,
  acc: MetaResourceIndex,
  hasSubtitles: ReturnType<typeof mediaSubtitleLookup>,
  onModel?: OnModel
) {
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== "object") continue;
    const action = parseAction(node);
    if (action) acc.action.push(action);
    const type = typeof node.type === "string" ? node.type.toLowerCase() : "";
    const kind = pointTypes.find((candidate) => candidate === type);
    if (
      kind &&
      typeof node.parameters?.uuid === "string" &&
      node.parameters.uuid
    ) {
      const point = parsePoint(node, kind);
      acc.entity.push(point);
      if (kind !== "entity") acc[kind].push(point);
      const id = node.parameters.resource;
      if (
        (kind === "video" || kind === "sound") &&
        (typeof id === "number" || typeof id === "string")
      ) {
        point.hasSubtitles = hasSubtitles(
          String(id),
          kind === "sound" ? "audio" : "video"
        );
      }
      if (
        kind === "polygen" &&
        (typeof id === "number" || typeof id === "string")
      ) {
        onModel?.(String(id), point);
      }
    }
    if (!node.children || typeof node.children !== "object") continue;
    if (Array.isArray(node.children.components)) {
      for (const component of node.children.components) {
        const item = parseAction(component, node.parameters?.uuid);
        if (item) acc.action.push(item);
      }
    }
    for (const key of Object.keys(node.children).reverse()) {
      const children = node.children[key];
      if (key === "components" || !Array.isArray(children)) continue;
      for (let i = children.length - 1; i >= 0; i--) pending.push(children[i]);
    }
  }
}

export function buildMetaResourceIndex(
  meta: metaInfo,
  onModel?: OnModel
): MetaResourceIndex {
  const data = meta.data as unknown as MetaNode | undefined;
  const index: MetaResourceIndex = {
    action: [],
    trigger: [],
    polygen: [],
    picture: [],
    video: [],
    voxel: [],
    phototype: [],
    text: [],
    sound: [],
    entity: [],
    events: meta.events
      ? {
          inputs: normalizeEvents(meta.events.inputs),
          outputs: normalizeEvents(meta.events.outputs),
        }
      : { inputs: [], outputs: [] },
  };
  if (data) {
    walk(data, index, mediaSubtitleLookup(meta.resources), onModel);
  }
  return index;
}
