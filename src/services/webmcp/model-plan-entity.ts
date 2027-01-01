import { validOperationId } from "@/api/v1/write-contract";
import type { ObjectKind } from "./authoring-tools";
import {
  buildModelToggleBlocks,
  verifyModelToggleBlocks,
} from "./model-toggle-blocks";

type Row = Record<string, unknown>;
type Target = {
  kind: ObjectKind;
  id: number;
  name: string;
  uuid: string;
  revision: string;
};
type Resource = { id: number; name: string; fileId: number; md5: string };
type Runner = {
  call: (name: string, input?: Row, retries?: number) => Promise<Row>;
  complete: (
    action: string,
    draft: Row,
    kind: "entity",
    target: Target
  ) => Promise<{ result: Row; revision: string }>;
  editor: (target: Target, count: number) => Promise<void>;
  unchanged: (target: Target) => Promise<unknown>;
  step: (message: string) => void;
  fail: (message: string) => never;
};

const row = (value: unknown): Row =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Row)
    : {};
const single = (value: unknown): Row =>
  Array.isArray(value) && value.length === 1 ? row(value[0]) : {};

async function storedWorkspace(value: unknown): Promise<unknown> {
  if (typeof value !== "string") return;
  try {
    if (!value.startsWith("compressed:")) return JSON.parse(value);
    const { default: pako } = await import("pako");
    const bytes = Uint8Array.from(atob(value.slice(11)), (c) =>
      c.charCodeAt(0)
    );
    return JSON.parse(pako.inflate(bytes, { to: "string" }));
  } catch {
    return;
  }
}

// This is an internal continuation of an approved creation only. All writes
// use the live editor's stage, completion and guarded receipt flow. No caller
// supplied script, component or editable entity ID crosses the plan boundary.
export async function populateModelEntity(
  entity: Target,
  resource: Resource,
  { call, complete, editor, unchanged, step, fail }: Runner
) {
  function check(ok: unknown, message: string): asserts ok {
    if (!ok) fail(message);
  }
  const read = (name: string, input: Row = {}) => call(name, input, 2);
  const save = async (action: string, draft: Row) => {
    const saved = await complete(action, draft, "entity", entity);
    entity.revision = saved.revision;
    return saved.result;
  };
  const original = row(await unchanged(entity));
  const empty = await read("get_entity_tree");
  check(
    entity.kind === "entity" &&
      empty.entityId === entity.id &&
      empty.dirty === false &&
      empty.nodeCount === 0 &&
      !original.code &&
      !(
        Array.isArray(original.relatedSceneIds) &&
        original.relatedSceneIds.length
      ),
    "本次新实体不为空或已被引用，已停止添加模型"
  );

  step("放置并保存模型");
  const model = await call("stage_node_creation_batch", {
    items: [
      {
        clientKey: "model",
        kind: "resource",
        resourceType: "polygen",
        resourceId: resource.id,
        name: "互动展品",
        transform: { scale: { x: 1, y: 1, z: 1 } },
      },
    ],
  });
  const preview = row(model.preview);
  const source = single(preview.resourceVersions);
  const item = single(preview.items);
  check(
    preview.entityId === entity.id &&
      item.kind === "resource" &&
      item.clientKey === "model" &&
      item.resourceType === "polygen" &&
      Number(item.resourceId) === resource.id &&
      source.type === "polygen" &&
      Number(source.id) === resource.id &&
      source.fileId === resource.fileId &&
      source.md5 === resource.md5,
    "模型文件版本或预览目标不匹配"
  );
  const created = single((await save("node_creation_batch", model)).items);
  const nodeId = created.nodeId;
  check(
    validOperationId(nodeId) &&
      created.clientKey === "model" &&
      Number(created.resourceId) === resource.id &&
      created.status === "applied",
    "模型保存后未取得对应的节点编号"
  );
  await editor(entity, 0);
  await unchanged(entity);

  step("设置点击交互");
  const actionName = "放大或复原";
  const components = await call("stage_component_batch", {
    changes: [
      {
        operation: "add",
        nodeId,
        componentType: "Action",
        settings: { actionName, modes: ["pinch"] },
      },
    ],
  });
  const addition = row(components.preview);
  const change = single(addition.changes);
  const actionId = change.componentId;
  const proposed = row(change.proposed);
  check(
    addition.entityId === entity.id &&
      addition.changedCount === 1 &&
      change.operation === "add" &&
      change.nodeId === nodeId &&
      change.componentType === "Action" &&
      validOperationId(actionId) &&
      proposed.componentId === actionId &&
      proposed.componentType === "Action" &&
      row(proposed.settings).actionName === actionName,
    "点击组件预览与模型不匹配"
  );
  await save("component_batch", components);
  await editor(entity, 0);
  const componentsOfModel = await read("get_node_components", { nodeId });
  const action = single(componentsOfModel.components);
  check(
    componentsOfModel.nodeId === nodeId &&
      action.componentId === actionId &&
      action.componentType === "Action" &&
      row(action.settings).actionName === actionName,
    "未能核对模型的点击组件"
  );
  await unchanged(entity);

  step("编写并保存交互脚本");
  async function waitForScript(afterSave: boolean) {
    for (let i = 0; i < 180; i++) {
      const workspace = await read("get_entity_workspace_context");
      const script = row(workspace.script);
      check(
        workspace.entityId === entity.id &&
          workspace.activeEditor === "entity-script" &&
          script.open === true &&
          !row(workspace.entity).dirty,
        "脚本编辑对象已切换"
      );
      // Blockly initially normalizes {} to {backpack: []}. Only the
      // persistence flag changes; a user edit still sets the dirty flag.
      if (!afterSave && script.dirty) fail("新脚本已有手动修改");
      if (
        script.ready === true &&
        script.saving === false &&
        script.dirty === false &&
        (!afterSave || !script.needsPersistence)
      )
        return;
      await new Promise<void>((resolve) => setTimeout(resolve, 300));
    }
    fail("脚本编辑器未就绪或仍有未保存的修改");
  }
  const opened = await call("open_entity_script_editor");
  check(opened.status === "opened", "无法打开本次实体脚本");
  await waitForScript(false);
  const script = await call("stage_meta_script_replace", {
    workspace: buildModelToggleBlocks(nodeId, actionId),
  });
  const proposal = row(script.preview);
  const summary = row(proposal.proposed);
  check(
    proposal.entityId === entity.id &&
      proposal.changed === true &&
      row(proposal.current).blockCount === 0 &&
      row(proposal.current).variableCount === 0 &&
      row(proposal.current).commentCount === 0 &&
      proposal.canSave === true &&
      Array.isArray(proposal.warnings) &&
      proposal.warnings.length === 0 &&
      Number(summary.generatedJavaScriptBytes) > 0 &&
      Number(summary.generatedLuaBytes) > 0,
    "脚本不是空白工作区，或 Blockly 预览校验未通过"
  );
  await unchanged(entity);
  await save("meta_script_replace", script);

  step("核对模型和脚本");
  await waitForScript(true);
  const live = await read("get_meta_script", { includeWorkspace: true });
  check(
    live.entityId === entity.id &&
      live.valid === true &&
      verifyModelToggleBlocks(live.workspace, nodeId, actionId),
    "脚本编辑器读回与点击交互方案不匹配"
  );
  const saved = row(await unchanged(entity));
  const code = row(saved.code);
  check(
    verifyModelToggleBlocks(
      await storedWorkspace(code.blockly),
      nodeId,
      actionId
    ) &&
      [code.js, code.lua].every(
        (body) =>
          typeof body === "string" &&
          body.includes(nodeId) &&
          body.includes(actionId)
      ),
    "服务器未能核对 Blockly 积木或生成的交互代码"
  );
  const data =
    typeof saved.data === "string" ? JSON.parse(saved.data) : saved.data;
  const node = single(row(row(data).children).entities);
  const parameters = row(node.parameters);
  const clicked = single(row(node.children).components);
  check(
    parameters.uuid === nodeId &&
      Number(parameters.resource) === resource.id &&
      clicked.type === "Action" &&
      row(clicked.parameters).uuid === actionId &&
      row(clicked.parameters).action === actionName,
    "服务器中的模型和点击组件未与脚本关联"
  );
  const closed = await call("close_entity_script_editor");
  check(closed.status === "closed", "脚本编辑器未关闭");
  await editor(entity, 0);
  await unchanged(entity);
  return { nodeId, actionId };
}
