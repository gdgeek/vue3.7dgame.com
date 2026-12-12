import { computed, ref } from "vue";
import { v4 as uuid } from "uuid";
import {
  getExperienceSpaceManifest,
  saveExperienceSpace,
  type ExperienceSpace,
  type SpaceConfiguration,
  type SpaceExit,
  type SpacePoint,
  type SpaceTrigger,
  type SlamMap,
} from "@/api/v1/experience-space";

export type SpacePointDraft = Omit<SpacePoint, "verseId"> & {
  verseId: number | null;
};

interface SpaceDraft {
  name: string;
  points: SpacePointDraft[];
  slamMaps: SlamMap[];
}

export function newTrigger(type: SpaceTrigger["type"]): SpaceTrigger {
  switch (type) {
    case "slam":
      return { type, regionId: "", pointId: "" };
    case "image":
      return { type, imageName: "" };
    case "voice":
      return { type, phrase: "", pinyin: "" };
  }
}

export function newExit(type: SpaceExit["type"]): SpaceExit {
  if (type === "leave-area") {
    return { type, center: [0, 0, 0], size: [3, 3, 3], delaySeconds: 5 };
  }
  return { type };
}

function newPoint(): SpacePointDraft {
  return {
    id: uuid(),
    name: "",
    verseId: null,
    trigger: newTrigger("slam"),
    placement: { position: [0, 0, 0], eulerAngles: [0, 0, 0] },
    exit: newExit("next-trigger"),
  };
}

export function useSpaceEditor() {
  const current = ref<ExperienceSpace | null>(null);
  const id = computed(() => current.value?.id ?? null);
  const draft = ref<SpaceDraft | null>(null);
  const savedDraft = ref("");
  const dirty = computed(
    () =>
      draft.value !== null && JSON.stringify(draft.value) !== savedDraft.value
  );
  const canDownload = computed(() => id.value !== null && !dirty.value);

  function startNew() {
    current.value = null;
    draft.value = { name: "", points: [newPoint()], slamMaps: [] };
    savedDraft.value = JSON.stringify(draft.value);
  }

  function open(space: ExperienceSpace) {
    current.value = space;
    draft.value = {
      name: space.name,
      points: space.points,
      slamMaps: space.slamMaps ?? [],
    };
    savedDraft.value = JSON.stringify(draft.value);
  }

  function copySpace() {
    if (!draft.value) return;
    current.value = null;
    savedDraft.value = "";
    for (const point of draft.value.points) point.id = uuid();
  }

  function close() {
    current.value = null;
    draft.value = null;
    savedDraft.value = "";
  }

  function reorderPoint(index: number, offset: -1 | 1) {
    const points = draft.value?.points;
    const next = index + offset;
    if (!points?.[index] || !points[next]) return;
    const [point] = points.splice(index, 1);
    points.splice(next, 0, point);
  }

  function addPoint() {
    const point = newPoint();
    draft.value?.points.push(point);
    return point;
  }

  async function save() {
    if (!draft.value) return null;
    const configuration: SpaceConfiguration = {
      name: draft.value.name,
      ...(current.value?.revision ? { revision: current.value.revision } : {}),
      ...(draft.value.slamMaps.length || current.value?.slamMaps
        ? { slamMaps: draft.value.slamMaps }
        : {}),
      points: draft.value.points.map((point) => {
        if (point.verseId === null) {
          throw new Error("Each point must reference a published scene.");
        }
        return { ...point, verseId: point.verseId };
      }),
    };
    const saved = await saveExperienceSpace(id.value, configuration);
    open(saved);
    return saved;
  }

  async function readManifest() {
    if (id.value === null || !canDownload.value) return null;
    return getExperienceSpaceManifest(id.value);
  }

  return {
    id,
    current,
    close,
    copySpace,
    reorderPoint,
    draft,
    dirty,
    canDownload,
    startNew,
    open,
    addPoint,
    save,
    readManifest,
  };
}
