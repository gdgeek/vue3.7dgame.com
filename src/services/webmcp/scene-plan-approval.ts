import { validOperationId, type WriteTarget } from "@/api/v1/write-contract";

const creation = "xrugc_complete_authoring_draft";
const editorTargets = new Map<string, WriteTarget["targetType"]>([
  ["xrugc_complete_node_creation_batch", "meta"],
  ["xrugc_complete_component_batch", "meta"],
  ["xrugc_complete_meta_script_replace", "meta"],
  ["xrugc_complete_scene_entity_placement", "verse"],
  ["xrugc_complete_scene_publication", "verse"],
]);

type Step = {
  toolName: string;
  draftId: string;
  assertCurrent: () => void;
};

// Only the approved runner holds this exact object. Neither the WebMCP payload
// nor a persisted receipt carries approval. Each dispatch gets its own signal.
const inputs = new WeakMap<object, Step>();
const pending = new WeakMap<AbortSignal, Step>();

export function approvedScenePlanInput(
  toolName: string,
  draftId: string,
  assertCurrent: () => void
): { draftId: string } {
  if (
    (toolName !== creation && !editorTargets.has(toolName)) ||
    !validOperationId(draftId) ||
    typeof assertCurrent !== "function"
  )
    throw new Error("此操作不在场景计划的确认范围内");
  const input = Object.freeze({ draftId });
  inputs.set(input, { toolName, draftId, assertCurrent });
  return input;
}

function take(input: unknown, toolName: string, draftId: string) {
  if (!input || typeof input !== "object") return;
  const step = inputs.get(input);
  if (!step) return;
  inputs.delete(input);
  if (step.toolName !== toolName || step.draftId !== draftId)
    throw new Error("场景计划与当前工具或草稿不匹配");
  step.assertCurrent();
  return step;
}

export function takeSceneCreationApproval(
  input: unknown,
  draftId: string,
  action: "create" | "cover"
) {
  const step = take(input, creation, draftId);
  if (step && action !== "create")
    throw new Error("场景计划不能代为确认封面修改");
  return step?.assertCurrent;
}

export function bindScenePlanOperation(
  input: unknown,
  toolName: string,
  draftId: string,
  targetType: WriteTarget["targetType"],
  signal: AbortSignal
) {
  const step = take(input, toolName, draftId);
  if (!step) return;
  if (editorTargets.get(toolName) !== targetType)
    throw new Error("场景计划与编辑器类型不匹配");
  pending.set(signal, step);
  return step.assertCurrent;
}

export function consumeScenePlanApproval(
  signal: AbortSignal | undefined,
  draftId: string
): boolean {
  if (!signal) return false;
  const step = pending.get(signal);
  if (!step) return false;
  pending.delete(signal);
  signal.throwIfAborted();
  if (step.draftId !== draftId) throw new Error("场景计划与待确认草稿不匹配");
  step.assertCurrent();
  return true;
}
