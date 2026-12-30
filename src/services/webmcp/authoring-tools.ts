import {
  creationQueryFailure,
  type CreationAck,
  type CreationLookup,
} from "@/api/v1/authoring-create";
import type { WebMcpTool } from "./model-context";
import { takeSceneCreationApproval } from "./scene-plan-approval";
import { validRevision, type WriteReceipt } from "@/api/v1/write-contract";
import {
  createSceneNameTools,
  getSceneNamingGuidance,
  SCENE_NAME_GUIDANCE,
} from "./scene-name-tools";

export type ObjectKind = "entity" | "scene";
export const ASSET_TYPES = [
  "picture",
  "polygen",
  "audio",
  "video",
  "voxel",
  "particle",
] as const;
export type AssetKind = (typeof ASSET_TYPES)[number];
export type AuthoringObject = {
  uuid?: string;
  id: number;
  kind: ObjectKind;
  name: string;
  editable: boolean;
  serverRevision?: string;
  imageId: number | null;
};
export type AuthoringAsset = {
  id: number;
  type: AssetKind;
  name: string;
  imageId: number | null;
  fileId: number | null;
  mimeType: string | null;
  size: number | null;
  metadata: unknown;
  animationNames?: string[];
  animationSource?: "stored_metadata" | "unknown";
  animationParseStatus?: "metadata_only" | "unknown";
  hasAnimations?: boolean | null;
};
type Operation = {
  operationId: string;
  actor: string;
  action: "create" | "cover";
  kind: ObjectKind;
  targetId?: number;
  status:
    | "awaiting_confirmation"
    | "submitting"
    | "completed"
    | "cancelled"
    | "conflict"
    | "rejected"
    | "unknown";
  createdAt: number;
  uuid?: string;
  result?: Record<string, unknown>;
};
type Draft = {
  operationId: string;
  actor: string;
  context: string;
  expiresAt: number;
  action: Operation["action"];
  kind: ObjectKind;
  name?: string;
  description?: string;
  uuid?: string;
  target?: AuthoringObject;
  pictureResourceId?: number;
  imageId?: number;
};
export type AuthoringDependencies = {
  actor: () => string | null;
  context: () => string;
  canCreate: (kind: ObjectKind) => boolean;
  canUpload: (kind: AssetKind) => boolean;
  capabilities: () => Record<string, unknown>;
  search: (
    kind: ObjectKind,
    query: string,
    page: number,
    pageSize: number
  ) => Promise<AuthoringObject[]>;
  read: (kind: ObjectKind, id: number) => Promise<AuthoringObject>;
  asset: (kind: AssetKind, id: number) => Promise<AuthoringAsset>;
  searchAssets: (
    kind: AssetKind,
    query: string,
    page: number,
    pageSize: number
  ) => Promise<AuthoringAsset[]>;
  create: (draft: {
    kind: ObjectKind;
    name: string;
    description: string;
    uuid: string;
    operationId: string;
    imageId?: number;
  }) => Promise<{
    id: number;
    uuid: string;
    receipt?: CreationAck["writeReceipt"];
  }>;
  creationReceipt?: (
    kind: ObjectKind,
    operationId: string
  ) => Promise<CreationAck>;
  creationLookup?: (
    kind: ObjectKind,
    query: { operationId?: string; creationUuid?: string }
  ) => Promise<CreationLookup>;
  cover: (draft: {
    kind: ObjectKind;
    id: number;
    imageId: number;
    revision: string;
    operationId: string;
  }) => Promise<WriteReceipt>;
  receipt: (
    kind: ObjectKind,
    id: number,
    operationId: string
  ) => Promise<WriteReceipt>;
  open: (kind: ObjectKind, id: number) => Promise<boolean>;
  startUpload: (kind: AssetKind) => Promise<Record<string, unknown>>;
  uploadStatus: (id: string) => unknown;
  confirm: (message: string) => Promise<boolean>;
  storage?: Pick<Storage, "getItem" | "setItem">;
  now?: () => number;
};
const KEY = "xrugc-webmcp-authoring-v1";
const MAX = 100;
const TTL = 5 * 60 * 1000;
const record = (input: unknown): Record<string, unknown> => {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Expected an object");
  return input as Record<string, unknown>;
};
const positive = (value: unknown) => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0)
    throw new Error("Expected a positive integer ID");
  return value;
};
const string = (value: unknown, max = 200) => {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new Error(`Expected text of 1–${max} characters`);
  return value.trim();
};
const kind = (value: unknown): ObjectKind => {
  if (value !== "entity" && value !== "scene")
    throw new Error("kind must be entity or scene");
  return value;
};
const assetKind = (value: unknown): AssetKind => {
  if (!ASSET_TYPES.includes(value as AssetKind))
    throw new Error("Unsupported resource type");
  return value as AssetKind;
};
const httpStatus = (e: unknown) =>
  (e as { response?: { status?: number } })?.response?.status;
const fields = {
  kind: { type: "string", enum: ["entity", "scene"] },
  id: { type: "integer", minimum: 1 },
};
const assetFields = {
  resourceType: { type: "string", enum: [...ASSET_TYPES] },
  id: fields.id,
};
const queryFields = {
  query: { type: "string", maxLength: 200 },
  page: { type: "integer", minimum: 1 },
  pageSize: { type: "integer", minimum: 1, maximum: 50 },
};
const exhibitNameField = { type: "string", minLength: 1, maxLength: 200 };
const exhibitAssetPageSize = 50;
const exhibitAssetMaxPages = 3;
const coverAdvice =
  "强烈建议配清晰且符合内容的封面：AI 能生成则生成，否则合法网络图片或真实编辑器截图。上传素材后再绑定封面；不得假装已生图或已显示。";

export function createAuthoringTools(d: AuthoringDependencies): WebMcpTool[] {
  const now = d.now ?? Date.now;
  const drafts = new Map<string, Draft>();
  const operations = new Map<string, Operation>();
  let storageAvailable = Boolean(d.storage);
  try {
    const saved: unknown = JSON.parse(d.storage?.getItem(KEY) ?? "[]");
    if (Array.isArray(saved))
      for (const op of saved.slice(-MAX)) {
        if (
          op &&
          typeof op.operationId === "string" &&
          typeof op.actor === "string" &&
          ["create", "cover"].includes(op.action) &&
          ["entity", "scene"].includes(op.kind) &&
          Number.isFinite(op.createdAt)
        ) {
          if (op.status === "submitting") op.status = "unknown";
          if (op.status === "awaiting_confirmation") op.status = "cancelled";
          operations.set(op.operationId, op);
        }
      }
  } catch {
    storageAvailable = false;
  }
  const persist = () => {
    try {
      d.storage?.setItem(KEY, JSON.stringify([...operations.values()]));
    } catch {
      storageAvailable = false;
    }
  };
  const actor = () => {
    const id = d.actor();
    if (!id) throw new Error("请先登录");
    return id;
  };
  const assertActor = (id: string) => {
    if (d.actor() !== id) throw new Error("账号已改变，请重新读取上下文");
  };
  const current = (draft: Draft) =>
    d.actor() === draft.actor &&
    d.context() === draft.context &&
    draft.expiresAt > now();
  const publicOp = (op: Operation) => ({
    operationId: op.operationId,
    creationUuid: op.uuid,
    action: op.action,
    kind: op.kind,
    targetId: op.targetId,
    status: op.status,
    result: op.result,
    ...(op.result?.verification === "uuid_readback"
      ? {
          verification: "uuid_readback",
          operationVerified: false,
          operationStatus: "indeterminate",
        }
      : {}),
    storageAvailable,
    retrySafe: false,
    nextStep:
      op.status === "unknown"
        ? "查询原 operationId 的服务端回执；跨会话新建查询加 kind。unknown 不代表失败，不换键重新创建。"
        : undefined,
  });
  const remember = (draft: Draft) => {
    for (const [id, entry] of drafts)
      if (entry.expiresAt <= now()) drafts.delete(id);
    if (drafts.size >= 20) throw new Error("待确认草稿过多，请完成或等待过期");
    drafts.set(draft.operationId, structuredClone(draft));
    return {
      draftId: draft.operationId,
      operationId: draft.operationId,
      expiresAt: draft.expiresAt,
      preview: {
        action: draft.action,
        kind: draft.kind,
        name: draft.name,
        creationUuid: draft.uuid,
        target: draft.target,
        pictureResourceId: draft.pictureResourceId,
        imageId: draft.imageId,
      },
      coverAdvice,
    };
  };
  const creationLookup = async (
    owner: string,
    k: ObjectKind,
    operationId: string | undefined,
    creationUuid: string | undefined,
    op: Operation | undefined,
    reconcile: boolean
  ) => {
    try {
      if (!d.creationLookup) throw new Error("Creation lookup unavailable");
      const evidence = await d.creationLookup(k, { operationId, creationUuid });
      assertActor(owner);
      const verified = evidence.status === "completed";
      const observed = evidence.status === "observed";
      const result = {
        id: evidence.id,
        uuid: evidence.uuid,
        verification: evidence.verification,
        operationVerified: evidence.operationVerified,
        ...(verified ? { receipt: evidence.writeReceipt } : {}),
        ...(observed ? { currentRevision: evidence.currentRevision } : {}),
      };
      if (verified || (reconcile && observed)) {
        // UUID reconciliation resolves the object reference only. It does not certify the original write.
        if (operationId) {
          const recovered: Operation = {
            operationId,
            actor: owner,
            action: "create",
            kind: k,
            targetId: evidence.id,
            status: "completed",
            createdAt: op?.createdAt ?? now(),
            uuid: evidence.uuid,
            result,
          };
          operations.set(operationId, recovered);
          persist();
        }
        return {
          operationId,
          creationUuid: evidence.uuid,
          action: "create",
          kind: k,
          targetId: evidence.id,
          status: "completed",
          result,
          verification: evidence.verification,
          operationVerified: verified,
          operationStatus: verified ? "completed" : "indeterminate",
          serverStatus: evidence.status,
          reason: evidence.reason,
          retrySafe: false,
        };
      }
      return {
        ...(op ? publicOp(op) : {}),
        operationId,
        creationUuid,
        kind: k,
        status: "unknown",
        operationStatus: "indeterminate",
        serverStatus: evidence.status,
        reason: evidence.reason,
        verification: evidence.verification,
        operationVerified: false,
        retrySafe: false,
        ...(observed ? { candidate: result } : {}),
        nextStep: observed
          ? "UUID 对象已读回，但原创建回执未确认；核对原 creationUuid 后调用 reconcile，不重放创建。"
          : "未确认原创建结果；检查查询原因和原标识，不把未观察到证据当作未创建。",
      };
    } catch (error) {
      assertActor(owner);
      return {
        ...(op ? publicOp(op) : {}),
        operationId,
        creationUuid,
        kind: k,
        ...creationQueryFailure(error),
      };
    }
  };
  const resolvePicture = async (id: number) => {
    const resource = await d.asset("picture", id);
    if (resource.type !== "picture" || resource.id !== id || !resource.fileId)
      throw new Error("需要可访问的图片素材及其原始图片文件");
    // Bind the picture itself, not its thumbnail or the resource row ID.
    return positive(resource.fileId);
  };
  const run = async (draft: Draft, op: Operation, checkPlan?: () => void) => {
    try {
      const approved = await (checkPlan
        ? true
        : d.confirm(
            draft.action === "create"
              ? `新建${draft.kind === "scene" ? "场景" : "实体"}：${draft.name}\n${draft.description ?? ""}\n封面文件：${draft.imageId ?? "暂缺，创建后请补齐"}`
              : `设置${draft.kind === "scene" ? "场景" : "实体"} #${draft.target!.id}「${draft.target!.name}」的封面\n原文件：${draft.target!.imageId ?? "无"} → 新文件：${draft.imageId}\n当前编辑器不会自动刷新，请保护未保存内容。`
          ));
      if (!approved || !current(draft)) {
        op.status = "cancelled";
        return;
      }
      if (draft.action === "create" && !d.canCreate(draft.kind)) {
        op.status = "rejected";
        return;
      }
      if (
        draft.pictureResourceId &&
        (await resolvePicture(draft.pictureResourceId)) !== draft.imageId
      ) {
        op.status = "conflict";
        return;
      }
      checkPlan?.();
      if (!current(draft)) {
        op.status = "cancelled";
        return;
      }
      op.status = "submitting";
      persist();
      if (draft.action === "create") {
        const result = await d.create({
          kind: draft.kind,
          name: draft.name!,
          description: draft.description ?? "",
          uuid: draft.uuid!,
          operationId: op.operationId,
          imageId: draft.imageId,
        });
        positive(result.id);
        if (result.uuid !== draft.uuid)
          throw new Error("Creation acknowledgment mismatch");
        op.targetId = result.id;
        op.result = {
          id: result.id,
          uuid: result.uuid,
          receipt: result.receipt,
          coverImageId: draft.imageId ?? null,
          coverDisplayVerified: false,
        };
        op.status = "completed";
      } else {
        const receipt = await d.cover({
          kind: draft.kind,
          id: draft.target!.id,
          imageId: draft.imageId!,
          revision: draft.target!.serverRevision!,
          operationId: op.operationId,
        });
        op.status = "completed";
        op.result = {
          receipt,
          coverImageId: draft.imageId,
          bindingVerified: false,
          coverDisplayVerified: false,
          editorReloadRequired: true,
        };
        persist();
        // An acknowledged save remains completed even if readback fails or identity changes.
        if (d.actor() !== op.actor) return;
        try {
          const refreshed = await d.read(draft.kind, draft.target!.id);
          assertActor(op.actor);
          op.result.bindingVerified = refreshed.imageId === draft.imageId;
        } catch {
          /* Keep acknowledged receipt. */
        }
      }
    } catch (error) {
      if (op.status !== "completed") {
        const status = httpStatus(error);
        op.status =
          status === 409 || status === 412
            ? "conflict"
            : status && [400, 401, 403, 404, 422].includes(status)
              ? "rejected"
              : op.status === "submitting"
                ? "unknown"
                : "rejected";
      }
    } finally {
      persist();
    }
  };
  const tool = (
    name: string,
    description: string,
    properties: Record<string, unknown>,
    required: string[],
    readOnly: boolean,
    execute: (input: Record<string, unknown>, signal?: AbortSignal) => unknown
  ): WebMcpTool => ({
    name,
    description,
    inputSchema: {
      type: "object",
      properties,
      required,
      additionalProperties: false,
    },
    annotations: { readOnlyHint: readOnly, untrustedContentHint: true },
    execute: (input, execution) => execute(record(input), execution?.signal),
  });
  const paging = (input: Record<string, unknown>) => ({
    query:
      input.query === undefined || input.query === ""
        ? ""
        : string(input.query),
    page: input.page === undefined ? 1 : positive(input.page),
    pageSize:
      input.pageSize === undefined
        ? 20
        : Math.min(50, positive(input.pageSize)),
  });
  return [
    tool(
      "xrugc_get_authoring_capabilities",
      "读取实际注册工具、契约版本和当前权限。对象级写权限以 API 为准。",
      {},
      [],
      true,
      () => ({
        contractVersion: "1.3.0",
        ...d.capabilities(),
        authenticated: Boolean(d.actor()),
        createKinds: (["entity", "scene"] as const).filter(
          (k) => d.actor() && d.canCreate(k)
        ),
        uploadTypes: ASSET_TYPES.filter((k) => d.actor() && d.canUpload(k)),
        limitations: {
          // A registered client callback cannot establish the deployed server contract.
          durableCreateIdempotency: null,
          durableCreateClientSupported: Boolean(d.creationReceipt),
          creationRecoveryClientSupported: Boolean(d.creationLookup),
          backendCapabilityStatus: "unverified",
          legacyCreationRecovery:
            "owned_uuid_readback_without_operation_receipt",
          notObservedProvesNotCreated: false,
          durableBackendRequired:
            "authoring-tasks-v1; unavailable endpoints fail closed",
          idempotencyScope:
            "authenticated actor + original operation ID + identical body",
          uploadNeedsUserFileSelection: true,
          generatedImagesProvidedByClient: true,
          runtimeAcceptanceIncluded: false,
        },
        coverAdvice,
        sceneNaming: getSceneNamingGuidance(),
      })
    ),
    ...createSceneNameTools(now),
    tool(
      "xrugc_search_authoring_objects",
      "按名称查找可访问的场景或实体，分页结果不代表全部对象。",
      { kind: fields.kind, ...queryFields },
      ["kind"],
      true,
      async (input) => {
        const owner = actor();
        const k = kind(input.kind);
        const p = paging(input);
        const items = await d.search(k, p.query, p.page, p.pageSize);
        assertActor(owner);
        return {
          kind: k,
          ...p,
          items,
          hasMorePossible: items.length === p.pageSize,
        };
      }
    ),
    tool(
      "xrugc_open_authoring_object",
      "打开场景或实体编辑器，保留现有未保存提示；被取消时 opened=false。",
      fields,
      ["kind", "id"],
      false,
      async (input) => {
        const owner = actor();
        const context = d.context();
        const k = kind(input.kind);
        const id = positive(input.id);
        await d.read(k, id);
        assertActor(owner);
        if (d.context() !== context)
          return { opened: false, reason: "context_changed" };
        const opened = await d.open(k, id);
        assertActor(owner);
        return { opened, kind: k, id };
      }
    ),
    tool(
      "xrugc_stage_authoring_creation",
      `预览新建场景或实体，不写入。${SCENE_NAME_GUIDANCE} ${coverAdvice}`,
      {
        kind: fields.kind,
        name: {
          type: "string",
          minLength: 1,
          maxLength: 200,
          description:
            "完整名称。场景需要日期后缀时，使用 xrugc_format_scene_name 返回的 name；普通名称不要求加日期。",
        },
        description: { type: "string", maxLength: 255 },
        pictureResourceId: fields.id,
      },
      ["kind", "name"],
      true,
      async (input) => {
        const owner = actor();
        const context = d.context();
        const k = kind(input.kind);
        if (!d.canCreate(k)) throw new Error("当前账号不能创建此类对象");
        const name = string(input.name);
        const description =
          input.description === undefined || input.description === ""
            ? ""
            : string(input.description, 255);
        const pictureResourceId =
          input.pictureResourceId === undefined
            ? undefined
            : positive(input.pictureResourceId);
        const imageId = pictureResourceId
          ? await resolvePicture(pictureResourceId)
          : undefined;
        assertActor(owner);
        if (context !== d.context()) throw new Error("页面已改变");
        return remember({
          operationId: crypto.randomUUID(),
          actor: owner,
          context,
          expiresAt: now() + TTL,
          action: "create",
          kind: k,
          name,
          description,
          uuid: crypto.randomUUID(),
          pictureResourceId,
          imageId,
        });
      }
    ),
    tool(
      "xrugc_get_object_cover",
      "读取已保存封面关联，不代表图片已在页面显示。",
      fields,
      ["kind", "id"],
      true,
      async (input) => {
        const owner = actor();
        const object = await d.read(kind(input.kind), positive(input.id));
        assertActor(owner);
        return {
          object,
          hasCover: Boolean(object.imageId),
          coverDisplayVerified: false,
          coverAdvice,
        };
      }
    ),
    tool(
      "xrugc_stage_object_cover",
      "预览绑定图片素材为封面；只改 image_id，不保存编辑器未保存内容。",
      { ...fields, pictureResourceId: fields.id },
      ["kind", "id", "pictureResourceId"],
      true,
      async (input) => {
        const owner = actor();
        const context = d.context();
        const k = kind(input.kind);
        const id = positive(input.id);
        const target = await d.read(k, id);
        assertActor(owner);
        if (!target.editable || !validRevision(target.serverRevision))
          throw new Error("对象不可编辑或服务器未提供版本，请重新读取");
        const pictureResourceId = positive(input.pictureResourceId);
        const imageId = await resolvePicture(pictureResourceId);
        assertActor(owner);
        if (context !== d.context()) throw new Error("页面已改变");
        return remember({
          operationId: crypto.randomUUID(),
          actor: owner,
          context,
          expiresAt: now() + TTL,
          action: "cover",
          kind: k,
          target,
          pictureResourceId,
          imageId,
        });
      }
    ),
    tool(
      "xrugc_complete_authoring_draft",
      "请求用户确认新建或封面草稿，立即返回 operationId。重复调用同一草稿不会重复写入；请查询操作状态。",
      { draftId: { type: "string" } },
      ["draftId"],
      false,
      (input) => {
        const owner = actor();
        const id = string(input.draftId);
        const previous = operations.get(id);
        if (previous?.actor === owner) return publicOp(previous);
        const draft = drafts.get(id);
        if (!draft || !current(draft)) throw new Error("草稿失效，请重新预览");
        if (operations.size >= MAX)
          throw new Error("本会话操作记录已满，请先核对结果后使用新标签页");
        const checkPlan = takeSceneCreationApproval(input, id, draft.action);
        drafts.delete(id);
        const op: Operation = {
          operationId: id,
          actor: owner,
          action: draft.action,
          kind: draft.kind,
          targetId: draft.target?.id,
          status: "awaiting_confirmation",
          createdAt: now(),
          uuid: draft.uuid,
        };
        operations.set(id, op);
        persist();
        void run(draft, op, checkPlan);
        return publicOp(op);
      }
    ),
    tool(
      "xrugc_get_authoring_operation",
      "只读查询原 operationId 或 creationUuid；跨会话需 kind，无需对象 ID。UUID 命中只提供候选对象证据；not_observed/unknown 不代表未创建，不自动重试。",
      {
        operationId: { type: "string", format: "uuid" },
        kind: fields.kind,
        creationUuid: { type: "string", format: "uuid" },
      },
      [],
      true,
      async (input) => {
        const owner = actor();
        const id =
          input.operationId === undefined
            ? undefined
            : string(input.operationId);
        const op = id ? operations.get(id) : undefined;
        if (op && op.actor !== owner) return { status: "not_found" };
        const uuid =
          input.creationUuid === undefined
            ? op?.uuid
            : string(input.creationUuid);
        if (!id && !uuid) throw new Error("需要原 operationId 或 creationUuid");
        if (op && input.kind !== undefined && input.kind !== op.kind)
          throw new Error("对象种类与原操作不匹配");
        if (op?.uuid && uuid?.toLowerCase() !== op.uuid.toLowerCase())
          throw new Error("creationUuid 与原操作不匹配");
        if (
          d.creationLookup &&
          ((!op && input.kind !== undefined) ||
            (op?.action === "create" && op.status === "unknown"))
        )
          return creationLookup(
            owner,
            op?.kind ?? kind(input.kind),
            id,
            uuid,
            op,
            false
          );
        if (
          id &&
          d.creationReceipt &&
          ((!op && input.kind !== undefined) ||
            (op?.action === "create" && op.status === "unknown"))
        ) {
          try {
            const k = op?.kind ?? kind(input.kind);
            const ack = await d.creationReceipt(k, id);
            assertActor(owner);
            const recovered: Operation = {
              operationId: id,
              actor: owner,
              action: "create",
              kind: k,
              targetId: ack.id,
              status: "completed",
              createdAt: now(),
              uuid: ack.uuid,
              result: { id: ack.id, uuid: ack.uuid, receipt: ack.writeReceipt },
            };
            operations.set(id, recovered);
            persist();
            return publicOp(recovered);
          } catch (error) {
            assertActor(owner);
            return {
              ...(op ? publicOp(op) : {}),
              operationId: id,
              ...creationQueryFailure(error),
            };
          }
        }
        if (!op)
          return {
            status: "unknown",
            operationId: id,
            creationUuid: uuid,
            reason:
              input.kind === undefined
                ? "kind_required"
                : "creation_lookup_unavailable",
            operationStatus: "indeterminate",
            verification: "none",
            retrySafe: false,
          };
        if (op.status === "unknown" && op.action === "cover" && op.targetId) {
          try {
            const receipt = await d.receipt(
              op.kind,
              op.targetId,
              op.operationId
            );
            assertActor(owner);
            op.status = "completed";
            op.result = {
              receipt,
              bindingVerified: false,
              coverDisplayVerified: false,
              editorReloadRequired: true,
            };
            persist();
          } catch {
            /* Unknown is not failure or permission to replay. */
          }
        }
        assertActor(owner);
        return publicOp(op);
      }
    ),
    tool(
      "xrugc_reconcile_authoring_creation",
      "按原 creationUuid 只读核对当前账号对象，无需先知道对象 ID；跨会话提供 kind 与 creationUuid。UUID 回读仅恢复对象引用，不证明原操作执行，不生成创建回执，不重建。",
      {
        operationId: { type: "string", format: "uuid" },
        kind: fields.kind,
        creationUuid: { type: "string", format: "uuid" },
        id: fields.id,
      },
      [],
      true,
      async (input) => {
        const owner = actor();
        const operationId =
          input.operationId === undefined
            ? undefined
            : string(input.operationId);
        const op = operationId ? operations.get(operationId) : undefined;
        if (op && op.actor !== owner) return { status: "not_found" };
        if (op && (op.action !== "create" || op.status !== "unknown"))
          throw new Error("当前操作不需要新建核对");
        if (op && input.kind !== undefined && input.kind !== op.kind)
          throw new Error("对象种类与原操作不匹配");
        const uuid =
          input.creationUuid === undefined
            ? op?.uuid
            : string(input.creationUuid);
        if (op?.uuid && uuid?.toLowerCase() !== op.uuid.toLowerCase())
          throw new Error("creationUuid 与原操作不匹配");
        if (d.creationLookup && uuid)
          return creationLookup(
            owner,
            op?.kind ?? kind(input.kind),
            operationId,
            uuid,
            op,
            true
          );
        if (
          !op ||
          op.actor !== owner ||
          op.action !== "create" ||
          op.status !== "unknown" ||
          !op.uuid
        )
          throw new Error("当前操作不需要新建核对");
        const found = await d.read(op.kind, positive(input.id));
        assertActor(owner);
        if (found.uuid !== op.uuid)
          throw new Error("对象 UUID 与创建操作不匹配");
        op.targetId = found.id;
        op.status = "completed";
        op.result = {
          id: found.id,
          uuid: found.uuid,
          verification: "uuid_readback",
          coverImageId: found.imageId,
          coverDisplayVerified: false,
        };
        persist();
        return publicOp(op);
      }
    ),
    tool(
      "xrugc_search_authoring_assets",
      "按类型和名称搜索素材，返回有界元数据，不读取文件二进制。",
      { resourceType: assetFields.resourceType, ...queryFields },
      ["resourceType"],
      true,
      async (input) => {
        const owner = actor();
        const type = assetKind(input.resourceType);
        const p = paging(input);
        const items = await d.searchAssets(type, p.query, p.page, p.pageSize);
        assertActor(owner);
        return {
          resourceType: type,
          ...p,
          items,
          hasMorePossible: items.length === p.pageSize,
        };
      }
    ),
    tool(
      "xrugc_preview_exhibit_blueprint",
      "预览包含 1–3 个展品的小型 AR 讲解蓝图。按当前账号可访问的资源名称和类型匹配展品模型与点击播放的讲解音频。向用户展示蓝图和匹配结果并等待确认。此工具不上传、创建或保存对象。",
      {
        projectName: exhibitNameField,
        entities: {
          type: "array",
          minItems: 1,
          maxItems: 3,
          items: {
            type: "object",
            properties: {
              name: exhibitNameField,
              narrationName: {
                ...exhibitNameField,
                description: "资源管理中已经上传的讲解音频显示名称。",
              },
              modelName: {
                ...exhibitNameField,
                description: "可选的模型资源显示名称；省略时先确定展示方式。",
              },
            },
            required: ["name", "narrationName"],
            additionalProperties: false,
          },
        },
      },
      ["projectName", "entities"],
      true,
      async (input, signal) => {
        const owner = actor();
        const context = d.context();
        const projectName = string(input.projectName);
        if (
          !Array.isArray(input.entities) ||
          input.entities.length < 1 ||
          input.entities.length > 3
        )
          throw new Error("小型展品讲解蓝图需要 1–3 个展品");
        const exhibits = input.entities.map((value: unknown) => {
          const exhibit = record(value);
          return {
            name: string(exhibit.name),
            narrationName: string(exhibit.narrationName),
            modelName:
              exhibit.modelName === undefined
                ? undefined
                : string(exhibit.modelName),
          };
        });
        const assertCurrent = () => {
          signal?.throwIfAborted();
          assertActor(owner);
          if (d.context() !== context)
            throw new Error("编辑上下文已改变，请重新预览蓝图");
        };
        const matchAsset = async (type: "audio" | "polygen", name: string) => {
          const matches = new Map<
            number,
            Pick<AuthoringAsset, "id" | "type" | "name" | "fileId">
          >();
          const exactName = name.normalize("NFC");
          let exhausted = false;
          for (let page = 1; page <= exhibitAssetMaxPages; page += 1) {
            assertCurrent();
            const items = await d.searchAssets(
              type,
              name,
              page,
              exhibitAssetPageSize
            );
            assertCurrent();
            for (const item of items) {
              if (
                item.type === type &&
                item.name.trim().normalize("NFC") === exactName
              ) {
                const { id, name: matchName, fileId } = item;
                matches.set(id, { id, type, name: matchName, fileId });
              }
            }
            if (items.length < exhibitAssetPageSize) {
              exhausted = true;
              break;
            }
          }
          const candidates = [...matches.values()].slice(0, 10);
          const query = { resourceType: type, name };
          if (matches.size > 1)
            return { ...query, status: "ambiguous", candidates } as const;
          if (!exhausted)
            return {
              ...query,
              status: "search_incomplete",
              candidates,
            } as const;
          const candidate = candidates[0];
          if (!candidate) return { ...query, status: "missing" } as const;
          if (!candidate.fileId)
            return { ...query, status: "missing_file", candidate } as const;
          return { ...query, status: "matched", asset: candidate } as const;
        };
        const entities = await Promise.all(
          exhibits.map(async ({ name, narrationName, modelName }) => {
            const [narration, model] = await Promise.all([
              matchAsset("audio", narrationName),
              modelName ? matchAsset("polygen", modelName) : null,
            ]);
            return {
              name,
              interaction: { trigger: "click", action: "play_narration" },
              narration,
              model,
            };
          })
        );
        assertCurrent();
        return {
          status: "awaiting_blueprint_confirmation",
          blueprint: { projectName, entities },
          assetMatchComplete: entities.every(
            ({ narration, model }) =>
              narration.status === "matched" &&
              (!model || model.status === "matched")
          ),
          nextStep:
            "展示蓝图并等待用户确认。素材重名、缺失、缺少关联文件或搜索未完成时先核对资源；确认后沿用编辑器的暂存、网页人工确认和原操作回执查询。",
        };
      }
    ),
    tool(
      "xrugc_get_asset_metadata",
      "查询素材类型、文件 ID、大小及平台存储的有界元数据；动画字段仅为存储提示，不代表导入解析就绪。当前实体已加载模型的真实 clips 请调用 xrugc_get_model_animation_metadata；未知字段不推测。",
      assetFields,
      ["resourceType", "id"],
      true,
      async (input) => {
        const owner = actor();
        const result = await d.asset(
          assetKind(input.resourceType),
          positive(input.id)
        );
        assertActor(owner);
        return result;
      }
    ),
    tool(
      "xrugc_start_authoring_upload",
      "在当前标签页打开现有素材上传页面，需要用户选择文件。返回 uploadId 后查询状态，打开窗口不代表上传完成。",
      { resourceType: assetFields.resourceType },
      ["resourceType"],
      false,
      async (input) => {
        const owner = actor();
        const type = assetKind(input.resourceType);
        if (!d.canUpload(type)) throw new Error("当前账号不能上传此类型");
        const result = await d.startUpload(type);
        assertActor(owner);
        return result;
      }
    ),
    tool(
      "xrugc_get_authoring_upload",
      "查询当前标签页上传工作流的真实资源创建回调。刷新不保留此跟踪；无回调不能声称上传成功。",
      { uploadId: { type: "string" } },
      ["uploadId"],
      true,
      (input) => {
        actor();
        return d.uploadStatus(string(input.uploadId));
      }
    ),
  ];
}
