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
} from "@/api/v1/experience-space";

export type SpacePointDraft = Omit<SpacePoint, "verseId"> & {
  verseId: number | null;
};

interface SpaceDraft {
  name: string;
  points: SpacePointDraft[];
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
  const id = ref<number | null>(null);
  const draft = ref<SpaceDraft | null>(null);
  const savedDraft = ref("");
  const dirty = computed(
    () =>
      draft.value !== null && JSON.stringify(draft.value) !== savedDraft.value
  );
  const canDownload = computed(() => id.value !== null && !dirty.value);

  function startNew() {
    id.value = null;
    draft.value = { name: "", points: [newPoint()] };
    savedDraft.value = JSON.stringify(draft.value);
  }

  function open(space: ExperienceSpace) {
    id.value = space.id;
    draft.value = { name: space.name, points: space.points };
    savedDraft.value = JSON.stringify(draft.value);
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
