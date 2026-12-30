import { populateModelEntity } from "./model-plan-entity";
import { validOperationId, validRevision } from "@/api/v1/write-contract";
import type { WebMcpTool } from "./model-context";
import type { ObjectKind } from "./authoring-tools";
import { waitForNewEditor } from "./scene-plan-connection";
import { approvedScenePlanInput } from "./scene-plan-approval";

type Row = Record<string, unknown>;
type Target = {
  kind: ObjectKind;
  id: number;
  uuid: string;
  revision: string;
  name: string;
};
const themes = {
  jade: { title: "青绿", background: "#0B3B43", accent: "#FFE4A2" },
  ocean: { title: "海蓝", background: "#16345C", accent: "#91E5FF" },
  sunset: { title: "晚霞", background: "#642F49", accent: "#FFD195" },
};
type Exhibit = {
  requestId: string;
  sceneId?: number;
  name: string;
  entityName: string;
  resourceId?: number;
  publish: boolean;
};
type Plan = {
  requestId: string;
  name: string;
  lines: string[];
  theme: keyof typeof themes;
  publish: boolean;
};
type State = {
  requestId: string;
  status:
    | "awaiting_confirmation"
    | "running"
    | "completed"
    | "cancelled"
    | "stopped";
  step: string;
  operations: Record<string, string>;
  entityId?: number;
  sceneId?: number;
  resourceId?: number;
  resourceName?: string;
  nodeId?: string;
  actionId?: string;
  scriptVerified?: boolean;
  saved: boolean;
  published: boolean;
  snapshotId?: number;
  publicationVersionId?: string;
  readBackVerified?: boolean;
  reason?: string;
};
type Dependencies = {
  actor: () => string | null;
  getTarget: () => { kind: ObjectKind; id: number } | null;
  context: () => string;
  canCreate: (kind: ObjectKind) => boolean;
  confirmPlan: (
    name: string,
    description: string,
    publish: boolean,
    sceneId?: number
  ) => Promise<boolean>;
  asset?: (
    type: string,
    id: number
  ) => Promise<{
    id: number;
    type: string;
    name: string;
    fileId: number;
    md5: string;
    metadataReady?: boolean;
    dimensions?: unknown;
  }>;
  invokeTool: (name: string, input: unknown) => Promise<unknown>;
  read: (
    kind: ObjectKind,
    id: number
  ) => Promise<{
    name: string;
    id: number;
    uuid: string;
    serverRevision: string;
  }>;
};
class Stop extends Error {}
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Stop(message);
}
function row(value: unknown): Row {
  check(
    value && typeof value === "object" && !Array.isArray(value),
    "未收到有效的工具结果"
  );
  return value as Row;
}
function label(value: unknown, max: number) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    /[\p{Cc}\p{Cf}<>]/u.test(value)
  )
    throw new TypeError("请使用简短的单行纯文字");
  return value.trim();
}
function parse(request: unknown): Plan {
  const p = row(request);
  if (
    !validOperationId(p.requestId) ||
    typeof p.publish !== "boolean" ||
    !Array.isArray(p.lines) ||
    p.lines.length < 1 ||
    p.lines.length > 4 ||
    Object.keys(p).some(
      (k) => !["requestId", "name", "lines", "theme", "publish"].includes(k)
    )
  )
    throw new TypeError("需要新场景名称、1 至 4 行文字、发布选择和请求编号");
  const theme = p.theme === undefined ? "jade" : p.theme;
  if (theme !== "jade" && theme !== "sunset" && theme !== "ocean")
    throw new TypeError("请选择展牌配色");
  return {
    requestId: p.requestId,
    name: label(p.name, 40),
    lines: Array.from(p.lines, (v) => label(v, 20)),
    theme,
    publish: p.publish,
  };
}
function parseExhibit(input: unknown): Exhibit {
  const p = row(input);
  function optionalId(id: unknown) {
    if (id === undefined) return;
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0)
      throw new TypeError("请指定正整数编号");
    return id;
  }
  if (
    !validOperationId(p.requestId) ||
    typeof p.publish !== "boolean" ||
    Object.keys(p).some(
      (k) =>
        ![
          "requestId",
          "sceneId",
          "name",
          "entityName",
          "resourceId",
          "publish",
        ].includes(k)
    ) ||
    (p.sceneId === undefined) === (p.name === undefined)
  )
    throw new TypeError(
      "请仅指定已有空场景编号或新场景名称，并提供展品名和发布选择"
    );
  return {
    requestId: p.requestId,
    sceneId: optionalId(p.sceneId),
    name: p.name === undefined ? "" : label(p.name, 40),
    entityName: label(p.entityName, 48),
    resourceId: optionalId(p.resourceId),
    publish: p.publish,
  };
}
const wait = () => new Promise<void>((resolve) => setTimeout(resolve, 350));
const boardName = (plan: Plan) => plan.name + " · 展牌";
function nodes(plan: Plan) {
  const palette = themes[plan.theme];
  return plan.lines.map((content, i) => ({
    clientKey: "line" + (i + 1),
    kind: "text",
    name: i === 0 ? "标题" : "正文 " + i,
    transform: { position: { x: 0, y: (plan.lines.length - 1) / 2 - i, z: 0 } },
    text: {
      content,
      color: i === 0 ? palette.accent : "#FFFFFF",
      size: Math.min(i === 0 ? 46 : 36, Math.floor(410 / content.length)),
      rect: { x: 4.4, y: 0.94 },
      background: { enable: true, color: palette.background, opacity: 1 },
      align: { horizontal: "center", vertical: "middle" },
    },
  }));
}

// Only an explicit empty scene and a library model can be referenced. Never accept code or URLs.
// Every write uses a fresh preview from the existing, visible editor.
async function runPlan(
  d: Dependencies,
  plan: Plan | Exhibit,
  state: State,
  owner: string,
  signal?: AbortSignal
) {
  const deadline = Date.now() + ("entityName" in plan ? 540000 : 300000);
  let context = d.context();
  let active: Target | undefined;
  function identity() {
    check(!signal?.aborted && owner === d.actor(), "账号或会话已切换");
    check(Date.now() < deadline, "本次确认已过期");
  }
  function current() {
    identity();
    check(context === d.context(), "创作页已切换");
    if (active) {
      const target = d.getTarget();
      check(
        target?.kind === active.kind && target.id === active.id,
        "当前编辑对象已切换"
      );
    }
  }
  async function unchanged(target: Target) {
    current();
    const value = await d.read(target.kind, target.id);
    current();
    check(
      value.id === target.id &&
        value.uuid === target.uuid &&
        value.name === target.name &&
        value.serverRevision === target.revision,
      "服务器版本发生变化，已暂停后续操作"
    );
    return value;
  }
  async function call(
    name: string,
    input: Row = {},
    retries = 0
  ): Promise<Row> {
    for (let i = 0; ; i++) {
      current();
      let result: Row;
      try {
        result = row(await d.invokeTool("xrugc_" + name, input));
      } catch {
        result = { isError: true };
      }
      current();
      if (!result.isError && result.applied !== false) return result;
      // Route entry and iframe reload can replace the editor registration.
      // Only the context read may wait across such a gap on this exact route.
      if (
        (name === "get_editor_context" ||
          name === "get_scene_editor_context") &&
        (!result.errorCode ||
          result.errorCode === "session_closed" ||
          result.errorCode === "editor_loading")
      )
        return { loading: true };
      if (
        i >= retries ||
        [
          "authentication_required",
          "permission_denied",
          "write_conflict",
          "session_closed",
          "invalid_input",
          "publication_version_expired",
        ].includes(String(result.errorCode))
      )
        throw new Stop("工具未能完成 " + name + "，请核对当前页面和原操作回执");
      await wait();
    }
  }
  async function editor(target: Target, count: number) {
    let missingPublication = 0;
    let timeoutReads = 0;
    for (let i = 0; i < 300; i++) {
      const value = await call(
        target.kind === "scene"
          ? "get_scene_editor_context"
          : "get_editor_context",
        {},
        2
      );
      if (value.loading === false && value.ready !== false) {
        const object = row(value[target.kind]);
        check(
          object.id === target.id &&
            object.uuid === target.uuid &&
            object.editable === true &&
            value.dirty === false,
          "编辑对象、可编辑状态或未保存内容发生变化"
        );
        if (
          target.kind === "scene" &&
          object.published === null &&
          missingPublication++ < 2
        ) {
          await wait();
          continue;
        }
        if (target.kind === "scene")
          check(
            object.moduleCount === count && object.published === false,
            "场景实例数或发布状态未通过检查"
          );
        if ("entityName" in plan && target.kind === "scene")
          check(
            object.serverRevision === target.revision &&
              object.name === target.name,
            "场景编辑器版本或名称已变化"
          );
        return;
      }
      // Re-read a late handshake on the original object only. Never retry a
      // failed data/asset load as though the new editor were empty.
      if (value.status === "error") {
        check(
          value.error === "timeout" &&
            value.dirty === false &&
            ++timeoutReads <= 40,
          "编辑器载入未完成，请核对已创建的对象，勿重复新建"
        );
      }
      await wait();
    }
    throw new Stop("编辑器加载超时");
  }
  async function complete(
    action: string,
    draft: Row,
    kind: ObjectKind,
    target?: Target
  ) {
    const id = draft.draftId;
    check(validOperationId(id), "草稿编号无效");
    const tool = "xrugc_complete_" + action;
    const key = target ? action : "create_" + kind;
    check(!state.operations[key], "同一步骤不能重复提交");
    current();
    state.operations[key] = id;
    const input = approvedScenePlanInput(tool, id, current);
    // A lost response cannot establish whether the server applied a write.
    // Query the original draft number even when dispatch itself timed out.
    const reply = await d.invokeTool(tool, input).catch(() => null);
    current();
    if (reply && row(reply).status === "busy")
      throw new Stop("编辑器正忙，未提交后续操作");
    for (let i = 0; i < 180; i++) {
      const op = await call(
        target ? "get_operation_status" : "get_authoring_operation",
        { operationId: id, ...(!target ? { kind } : {}) },
        2
      );
      if (op.status === "completed") {
        const result = row(op.result ?? {});
        const receipt = row(target ? op.writeReceipt : result.receipt);
        check(
          op.operationId === id &&
            receipt.operationId === id &&
            receipt.status === "completed" &&
            receipt.targetType === (kind === "scene" ? "verse" : "meta") &&
            receipt.targetId === (target?.id ?? result.id) &&
            receipt.action ===
              (!target
                ? "create"
                : action === "scene_publication"
                  ? "publish"
                  : action === "meta_script_replace"
                    ? "save_code"
                    : "save") &&
            validRevision(receipt.serverRevision),
          "未取得与本次写入匹配的服务端回执"
        );
        // The server may answer before the editor has marked its state saved.
        if (!target || result.status === "completed")
          return { result, receipt, revision: receipt.serverRevision };
      } else if (
        !["executing", "submitting", "awaiting_confirmation"].includes(
          String(op.status)
        )
      ) {
        if (op.status !== "unknown" || i >= 2)
          throw new Stop(
            "操作状态为 " + String(op.status) + "，请核对原回执，勿重复提交"
          );
      }
      await wait();
    }
    throw new Stop("等待操作超时，请查询原回执");
  }
  async function create(kind: ObjectKind, name: string): Promise<Target> {
    current();
    check(d.canCreate(kind), "当前账号没有新建权限");
    const draft = await call("stage_authoring_creation", { kind, name });
    const preview = row(draft.preview);
    check(
      preview.kind === kind &&
        preview.name === name &&
        preview.action === "create" &&
        validOperationId(preview.creationUuid),
      "新建预览不匹配"
    );
    const { result, receipt, revision } = await complete(
      "authoring_draft",
      draft,
      kind
    );
    check(
      typeof result.id === "number" &&
        Number.isSafeInteger(result.id) &&
        result.id > 0 &&
        result.uuid === preview.creationUuid &&
        receipt.uuid === result.uuid,
      "未能核对新建对象"
    );
    const target = {
      kind,
      name,
      id: result.id,
      uuid: preview.creationUuid,
      revision,
    };
    if (kind === "entity") state.entityId = target.id;
    else state.sceneId = target.id;
    return target;
  }
  async function openEditor(target: Target) {
    current();
    const { kind } = target;
    const opened = row(
      await d.invokeTool("xrugc_open_authoring_object", { kind, id: target.id })
    );
    identity();
    check(
      opened.opened === true && opened.kind === kind && opened.id === target.id,
      "未能打开刚创建的对象"
    );
    active = target;
    context = d.context();
    await waitForNewEditor(owner, kind, target.id, current, () =>
      editor(target, 0)
    );
    await unchanged(target);
    return target;
  }
  async function openOrCreate(kind: ObjectKind, name: string) {
    return openEditor(await create(kind, name));
  }
  let instanceTransform = {
    position: { x: 0, y: 1.5, z: -3 },
    scale: { x: 0.8, y: 0.8, z: 0.8 },
  };
  async function exhibitObjects(exhibit: Exhibit) {
    const prior = d.getTarget();
    check(
      !prior || (prior.kind === "scene" && prior.id === exhibit.sceneId),
      "请先回到创作首页或打开指定的空场景"
    );
    let existing: Target | undefined;
    if (exhibit.sceneId) {
      state.sceneId = exhibit.sceneId;
      state.step = "核对空场景";
      const source = await d.read("scene", exhibit.sceneId);
      current();
      check(
        source.id === exhibit.sceneId &&
          validOperationId(source.uuid) &&
          validRevision(source.serverRevision),
        "未取得指定场景的版本"
      );
      existing = {
        kind: "scene",
        id: source.id,
        uuid: source.uuid,
        name: label(source.name, 200),
        revision: source.serverRevision,
      };
      if (!prior) await openEditor(existing);
      else {
        active = existing;
        await editor(existing, 0);
        await unchanged(existing);
      }
    }
    state.step = "核对模型素材";
    const readModel = d.asset;
    check(readModel, "创作站未提供素材版本校验");
    let resourceId = exhibit.resourceId;
    if (!resourceId) {
      const matches = await call(
        "search_authoring_assets",
        { resourceType: "polygen", page: 1, pageSize: 30 },
        2
      );
      const list = Array.isArray(matches.items) ? matches.items.map(row) : [];
      const candidates = list
        .filter(
          (r) =>
            r.type === "polygen" &&
            typeof r.id === "number" &&
            Number.isSafeInteger(r.id) &&
            r.id > 0 &&
            typeof r.name === "string" &&
            /[.]glb$/i.test(r.name) &&
            Number(r.size) > 0 &&
            Number(r.size) <= 32 * 1024 * 1024
        )
        .sort((a, b) => Number(b.size) - Number(a.size))
        .slice(0, 16);
      for (const candidate of candidates) {
        current();
        const model = await readModel("polygen", Number(candidate.id)).catch(
          () => null
        );
        current();
        if (model?.metadataReady && model.id === candidate.id) {
          resourceId = model.id;
          break;
        }
      }
      check(
        typeof resourceId === "number",
        "素材库暂无可用的 GLB 模型，请指定模型编号"
      );
    }
    const resource = await readModel("polygen", resourceId);
    current();
    check(
      resource.id === resourceId &&
        resource.type === "polygen" &&
        resource.metadataReady === true &&
        resource.fileId > 0 &&
        resource.md5 &&
        resource.name,
      "模型缺少有效的尺寸或文件版本，请选其他已初始化的模型"
    );
    const name = label(resource.name, 200);
    // Normalize the instance only. The interactive model keeps its local
    // scale of one so restoring it never compounds the previous click.
    const info = row(
      typeof resource.dimensions === "string"
        ? JSON.parse(resource.dimensions)
        : resource.dimensions
    );
    const size = row(info.size),
      center = row(info.center);
    const k = 1.5 / Math.max(Number(size.x), Number(size.y), Number(size.z));
    const position = {
      x: -Number(center.x) * k,
      y: 1.5 - Number(center.y) * k,
      z: -3 - Number(center.z) * k,
    };
    check(
      Number.isFinite(k) &&
        k > 0 &&
        k <= 1e6 &&
        Object.values(position).every(
          (v) => Number.isFinite(v) && Math.abs(v) <= 1e6
        ),
      "模型尺寸或中心点不可用"
    );
    instanceTransform = { position, scale: { x: k, y: k, z: k } };
    state.resourceName = name;
    state.resourceId = resourceId;
    const sameModel = async () => {
      current();
      const fresh = await readModel("polygen", resource.id);
      current();
      check(
        fresh.id === resource.id &&
          fresh.metadataReady === true &&
          fresh.type === resource.type &&
          fresh.fileId === resource.fileId &&
          fresh.md5 === resource.md5 &&
          JSON.stringify(fresh.dimensions) ===
            JSON.stringify(resource.dimensions) &&
          fresh.name === resource.name,
        "模型文件已变化，请重新核对"
      );
    };
    const description = [
      "新建实体「" +
        exhibit.entityName +
        "」，使用素材库模型「" +
        name +
        "」（编号 " +
        resource.id +
        "）。",
      "添加 Blockly 脚本，点击放大至原尺寸的 1.5 倍，再点复原。",
      "将模型最长边等比调整到 1.5 米，中心放在正前方 3 米、高 1.5 米处。",
      exhibit.publish
        ? "保存后发布一次运行快照，保持可见性不变。"
        : "仅保存，不发布。",
      "仅操作此场景和本次新建的实体。",
    ].join("");
    state.step = "等待确认";
    if (
      !(await d.confirmPlan(
        existing?.name ?? exhibit.name,
        description,
        exhibit.publish,
        existing?.id
      ))
    ) {
      state.status = "cancelled";
      state.step = "已取消";
      return;
    }
    current();
    state.status = "running";
    if (existing) {
      await editor(existing, 0);
      await unchanged(existing);
    }
    await sameModel();
    state.step = "新建互动展品";
    const entity = await openOrCreate("entity", exhibit.entityName);
    const verified = await populateModelEntity(entity, resource, {
      call,
      complete,
      editor,
      unchanged,
      step: (message: string) => {
        current();
        state.step = message;
      },
      fail: (message: string): never => {
        throw new Stop(message);
      },
    });
    current();
    state.nodeId = String(verified.nodeId);
    state.actionId = String(verified.actionId);
    state.scriptVerified = true;
    await sameModel();
    state.step = existing ? "返回指定空场景" : "新建场景";
    if (existing) await unchanged(existing);
    const scene = existing
      ? await openEditor(existing)
      : await openOrCreate("scene", exhibit.name);
    state.step = "放置展品并保存场景";
    return { entity, scene, sameModel };
  }
  current();
  let entity: Target,
    scene: Target,
    verifyResource: (() => Promise<void>) | undefined;
  if ("entityName" in plan) {
    const objects = await exhibitObjects(plan);
    if (!objects) return;
    ({ entity, scene, sameModel: verifyResource } = objects);
  } else {
    const description = [
      "新建展牌「" +
        boardName(plan) +
        "」，使用" +
        themes[plan.theme].title +
        "配色。",
      "文字为 " +
        plan.lines.map((line) => "「" + line + "」").join("、") +
        "。",
      "放在正前方 3 米，高 1.5 米，等比缩放至 80%。",
      plan.publish
        ? "保存后发布一次运行快照，保持可见性不变。"
        : "仅保存，不发布。",
      "仅操作本次新建的展牌和场景。",
    ].join("");
    if (!(await d.confirmPlan(plan.name, description, plan.publish))) {
      state.status = "cancelled";
      state.step = "已取消";
      return;
    }
    current();
    state.status = "running";
    state.step = "新建展牌";
    entity = await openOrCreate("entity", boardName(plan));
    state.step = "排版并保存展牌";
    const batch = await call("stage_node_creation_batch", {
      items: nodes(plan),
    });
    check(row(batch.preview).entityId === entity.id, "展牌预览不匹配");
    const batchAck = await complete(
      "node_creation_batch",
      batch,
      "entity",
      entity
    );
    entity.revision = batchAck.revision;
    await editor(entity, 0);
    await unchanged(entity);
    state.step = "新建场景";
    scene = await openOrCreate("scene", plan.name);
    state.step = "放置展牌并保存场景";
  }
  const placement = await call("stage_scene_entity_placement", {
    entityId: entity.id,
    title: entity.name,
    transform: instanceTransform,
  });
  const p = row(placement.preview);
  check(
    p.sceneId === scene.id &&
      p.entityId === entity.id &&
      p.entityUuid === entity.uuid &&
      p.emptyEntity === false,
    "展品或目标场景不匹配"
  );
  await unchanged(entity);
  if (verifyResource) {
    await unchanged(scene);
    await verifyResource();
  }
  const placed = await complete(
    "scene_entity_placement",
    placement,
    "scene",
    scene
  );
  check(placed.result.entityId === entity.id, "场景中的展品不匹配");
  scene.revision = placed.revision;
  await editor(scene, 1);
  await unchanged(scene);
  state.saved = true;
  if (plan.publish) {
    state.step = "检查发布条件";
    const ready = await call("check_scene_publication_readiness", {}, 2);
    check(
      ready.sceneId === scene.id &&
        ready.publicationReady === true &&
        Array.isArray(ready.blockers) &&
        ready.blockers.length === 0 &&
        Array.isArray(ready.resourceInfoWarnings) &&
        ready.resourceInfoWarnings.length === 0,
      "发布条件未满足，场景已保存"
    );
    const draft = await call("stage_scene_publication");
    const preview = row(draft.preview);
    check(
      preview.sceneId === scene.id &&
        preview.sceneName === scene.name &&
        preview.sceneVersion === ready.sceneVersion &&
        preview.moduleCount === 1 &&
        preview.warningCount === 0 &&
        preview.alreadyPublished === false,
      "发布预览有变化或警告，场景已保存"
    );
    await Promise.all([unchanged(entity), unchanged(scene)]);
    await verifyResource?.();
    state.step = "发布并核对运行快照";
    const { receipt } = await complete(
      "scene_publication",
      draft,
      "scene",
      scene
    );
    state.published = true;
    const { snapshotId, publicationVersionId } = receipt;
    check(
      typeof snapshotId === "number" &&
        snapshotId > 0 &&
        validOperationId(publicationVersionId),
      "快照已提交，缺少版本凭据，请核对发布历史"
    );
    state.snapshotId = snapshotId;
    state.publicationVersionId = publicationVersionId;
    const version = await call(
      "get_scene_publication_version",
      { publicationVersionId },
      2
    );
    check(
      version.readBackVerified === true &&
        version.integrity === "verified" &&
        version.sceneId === scene.id &&
        version.publicationVersionId === publicationVersionId &&
        version.snapshotId === snapshotId,
      "发布成功，归档核对尚未通过"
    );
    state.readBackVerified = true;
  }
  state.status = "completed";
  state.step = plan.publish ? "已保存并核验发布快照" : "已保存";
}

export function createScenePlanTools(d: Dependencies): WebMcpTool[] {
  const records = new Map<
    string,
    { state: State; owner: string; plan: Plan | Exhibit }
  >();
  const requestId = { type: "string", format: "uuid" };
  const pending = (s: State) =>
    s.status === "awaiting_confirmation" || s.status === "running";
  function start(plan: Plan | Exhibit, signal?: AbortSignal) {
    const owner = d.actor();
    check(owner, "请先登录");
    const existing = records.get(plan.requestId);
    if (existing) {
      check(
        existing.owner === owner &&
          JSON.stringify(existing.plan) === JSON.stringify(plan),
        "请求编号已使用"
      );
      return structuredClone(existing.state);
    }
    if ([...records.values()].some((r) => pending(r.state)))
      return { status: "busy", requestId: plan.requestId };
    check(records.size < 100, "当前页面任务记录已满");
    check(
      d.canCreate("entity") &&
        (("sceneId" in plan && plan.sceneId) || d.canCreate("scene")),
      "缺少新建权限"
    );
    const state: State = {
      requestId: plan.requestId,
      status: "awaiting_confirmation",
      step: "entityName" in plan ? "核对模型素材" : "等待确认",
      operations: {},
      saved: false,
      published: false,
    };
    records.set(plan.requestId, { owner, plan, state });
    void runPlan(d, plan, state, owner, signal).catch((error: unknown) => {
      state.status = "stopped";
      state.reason =
        error instanceof Stop
          ? error.message
          : "未能核对本次操作，请先查询原回执，勿重新提交";
    });
    return structuredClone(state);
  }
  return [
    {
      name: "xrugc_create_scene_from_plan",
      title: "一次确认新建展牌场景",
      description:
        "只新建文字展牌和场景，自动排版、放置、保存。明确要求发布才传 publish=true。用户确认一次后按 requestId 查询进度，禁止重放。",
      inputSchema: {
        type: "object",
        properties: {
          requestId,
          name: { type: "string", minLength: 1, maxLength: 40 },
          lines: {
            type: "array",
            items: { type: "string", minLength: 1, maxLength: 20 },
            minItems: 1,
            maxItems: 4,
          },
          theme: { type: "string", enum: Object.keys(themes) },
          publish: { type: "boolean" },
        },
        required: ["requestId", "name", "lines", "publish"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, untrustedContentHint: true },
      execute(input, execution) {
        const plan = parse(input);
        return start(plan, execution?.signal);
      },
    },
    {
      name: "xrugc_create_interactive_scene_from_plan",
      title: "一次确认制作互动模型展品",
      description:
        "选素材库模型制作点击放大、再点复原的 Blockly 展品。提供明确的空场景 sceneId 或新场景 name，不能同时指定。确认一次后按原请求号查询进度，不能重新提交。",
      inputSchema: {
        type: "object",
        properties: {
          requestId,
          sceneId: { type: "integer", minimum: 1 },
          name: { type: "string", minLength: 1, maxLength: 40 },
          entityName: { type: "string", minLength: 1, maxLength: 48 },
          resourceId: { type: "integer", minimum: 1 },
          publish: { type: "boolean" },
        },
        required: ["requestId", "entityName", "publish"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, untrustedContentHint: true },
      execute(input, execution) {
        return start(parseExhibit(input), execution?.signal);
      },
    },
    {
      name: "xrugc_get_scene_plan_status",
      title: "查询场景创作进度",
      description:
        "仅查询当前账号本页已有的请求号。找不到时请先核对原回执，不可重新创建。",
      inputSchema: {
        type: "object",
        properties: { requestId },
        required: ["requestId"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute(input) {
        const id = row(input).requestId;
        if (!validOperationId(id)) throw new TypeError("请求编号无效");
        const record = records.get(id);
        return record && record.owner === d.actor()
          ? structuredClone(record.state)
          : { requestId: id, status: "not_found" };
      },
    },
  ];
}
