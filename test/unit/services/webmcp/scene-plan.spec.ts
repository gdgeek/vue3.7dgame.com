import * as modelPlan from "@/services/webmcp/model-plan-entity";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createScenePlanTools } from "@/services/webmcp/scene-plan-tools";
import {
  createAuthoringTools,
  type ObjectKind,
  type AuthoringDependencies,
} from "@/services/webmcp/authoring-tools";
import { createScenePublicationTools } from "@/services/webmcp/scene-publication-tools";
import { createSceneEntityPlacementTools } from "@/services/webmcp/scene-entity-placement-tools";
import { createEntityAuthoringExtensionTools } from "@/services/webmcp/entity-authoring-extension-tools";
import {
  invokeRegisteredWebMcpTool,
  registerWebMcpTools,
  type WebMcpTool,
} from "@/services/webmcp/model-context";
import { writeOptionsForPreview } from "@/services/webmcp/operation-context";
import type { WriteReceipt } from "@/api/v1/write-contract";

const first = "sha256:" + "a".repeat(64),
  saved = "sha256:" + "b".repeat(64);
const start = "xrugc_create_scene_from_plan",
  query = "xrugc_get_scene_plan_status";
afterEach(() => vi.useRealTimers());
function fixture(existing = false) {
  vi.useFakeTimers();
  const doc = {} as Document;
  const request = {
    requestId: crypto.randomUUID(),
    name: "春分",
    lines: ["春分", "昼夜近等长"],
    theme: "jade",
    publish: true,
  };
  const settings = {
    owner: "A",
    allow: true,
    context: "home",
    warn: false,
    failRead: false,
    failDispatch: false,
    conflict: false,
    dirty: false,
    failArchive: false,
    lateHandshake: false,
  };
  const confirmPlan = vi.fn(async () => settings.allow),
    manual = vi.fn(async () => false);
  const writes: string[] = [];
  const calls: string[] = [];
  const objects = new Map<
    number,
    {
      id: number;
      name: string;
      uuid: string;
      kind: ObjectKind;
      serverRevision: string;
      editable: true;
      imageId: null;
    }
  >();
  let editor: AbortController | undefined,
    target: { kind: ObjectKind; id: number } | null = null;
  const receipts = new Map<string, WriteReceipt>();
  const version = crypto.randomUUID();
  let moduleCount = 0;
  const call = (name: string, input: unknown = {}) =>
    invokeRegisteredWebMcpTool(name, input, doc) as Promise<
      Record<string, unknown>
    >;
  function readTool(name: string, execute: () => unknown): WebMcpTool {
    return {
      name: "xrugc_" + name,
      description: name,
      inputSchema: {},
      annotations: { readOnlyHint: true },
      execute,
    };
  }
  function attach(kind: ObjectKind, id: number) {
    editor?.abort();
    target = { kind, id };
    settings.context = kind;
    const obj = objects.get(id)!;
    const scope = () => ({
      actorId: settings.owner,
      targetId: id,
      targetType: kind === "entity" ? ("meta" as const) : ("verse" as const),
      serverRevision: obj.serverRevision,
    });
    const save = (p: object, publish = false) => {
      const o = writeOptionsForPreview(p, obj.serverRevision);
      o.onSubmitting?.();
      writes.push(publish ? "publish" : "save " + kind);
      obj.serverRevision = saved;
      const receipt = {
        ...scope(),
        operationId: o.operationId,
        status: "completed" as const,
        action: publish ? ("publish" as const) : ("save" as const),
        ...(publish ? { snapshotId: 7, publicationVersionId: version } : {}),
      };
      receipts.set(o.operationId, receipt);
      o.onAcknowledged?.(receipt);
    };
    const tools =
      kind === "entity"
        ? [
            readTool("get_editor_context", () => ({
              loading: false,
              entity: obj,
              dirty: settings.dirty,
            })),
            ...createEntityAuthoringExtensionTools({
              getEntityId: () => id,
              read: vi.fn(),
              confirm: manual,
              stage: async (_, input) => ({
                entityId: id,
                proposalType: "node-creation-batch",
                items: input.items,
              }),
              complete: async (_, p) => {
                save(p);
                return { applied: true };
              },
            }),
          ]
        : [
            readTool("get_scene_editor_context", () => ({
              ready: true,
              loading: false,
              scene: { ...obj, published: false, moduleCount },
              dirty: settings.dirty,
            })),
            readTool("check_scene_publication_readiness", () => ({
              sceneId: id,
              sceneVersion: "v",
              publicationReady: true,
              blockers: [],
              resourceInfoWarnings: [],
            })),
            readTool("get_scene_publication_version", () => ({
              sceneId: id,
              snapshotId: 7,
              publicationVersionId: version,
              readBackVerified: !settings.failArchive,
              integrity: "verified",
            })),
            ...createSceneEntityPlacementTools({
              getSceneId: () => id,
              confirmEntityPlacement: manual,
              stageEntityPlacement: async ({ entityId, transform, title }) => ({
                sceneId: id,
                sceneVersion: "v",
                entityId,
                entityTitle: title!,
                proposedTitle: title!,
                entityUuid: objects.get(entityId)!.uuid,
                transform,
                resourceCount: 0,
                emptyEntity: false,
              }),
              completeEntityPlacement: async (p) => {
                save(p);
                moduleCount++;
                return {
                  entityId: p.entityId,
                  moduleId: "test",
                  moduleTitle: p.proposedTitle,
                  transform: p.transform,
                };
              },
            }),
            ...createScenePublicationTools({
              getSceneId: () => id,
              confirmScenePublication: manual,
              stageScenePublication: async () => ({
                sceneId: id,
                sceneVersion: "v",
                sceneName: obj.name,
                moduleCount,
                warningCount: Number(settings.warn),
                warnings: [],
                alreadyPublished: false,
              }),
              completeScenePublication: async (p) => {
                save(p, true);
                return {
                  sceneId: id,
                  snapshotId: 7,
                  snapshotUuid: null,
                  published: true,
                };
              },
            }),
          ];
    editor = registerWebMcpTools(tools, {
      document: doc,
      operations: {
        getScope: scope,
        readReceipt: async (_, op) => {
          if (!receipts.has(op)) throw new Error("not ready");
          return receipts.get(op)!;
        },
      },
    })!;
  }
  if (existing)
    objects.set(88, {
      id: 88,
      uuid: crypto.randomUUID(),
      name: "空展厅",
      kind: "scene",
      editable: true,
      imageId: null,
      serverRevision: first,
    });
  const model = {
    id: 77,
    name: "展品.glb",
    type: "polygen",
    md5: "a".repeat(32),
    fileId: 90,
    metadataReady: true,
    dimensions: JSON.stringify({
      size: { x: 2, y: 1, z: 1 },
      center: { x: 0, y: 0.5, z: 0 },
    }),
  };
  const deps = {
    actor: () => settings.owner,
    context: () => settings.context,
    canCreate: () => true,
    read: async (_: ObjectKind, id: number) => ({ ...objects.get(id)! }),
  };
  const authoring: AuthoringDependencies = {
    ...deps,
    confirm: manual,
    create: async ({ kind, uuid, name, operationId }) => {
      const id = kind === "entity" ? 12 : 28;
      objects.set(id, {
        id,
        kind,
        uuid,
        name,
        serverRevision: first,
        editable: true,
        imageId: null,
      });
      writes.push("create " + kind);
      return {
        id,
        uuid,
        receipt: {
          operationId,
          action: "create",
          status: "completed",
          uuid,
          serverRevision: first,
          targetType: kind === "entity" ? "meta" : "verse",
          targetId: id,
        },
      };
    },
    open: async (kind, id) => {
      attach(kind, id);
      return true;
    },
    canUpload: vi.fn(),
    capabilities: vi.fn(),
    search: vi.fn(),
    searchAssets: vi.fn(),
    asset: vi.fn(),
    cover: vi.fn(),
    receipt: vi.fn(),
    startUpload: vi.fn(),
    uploadStatus: vi.fn(),
  };
  registerWebMcpTools(
    [
      ...createAuthoringTools(authoring),
      ...createScenePlanTools({
        ...deps,
        getTarget: () => target,
        confirmPlan,
        asset: async () => ({ ...model }),
        read: async (kind, id) => ({
          ...(await deps.read(kind, id)),
          ...(settings.conflict ? { serverRevision: saved } : {}),
        }),
        invokeTool: async (name, input) => {
          calls.push(name);
          if (
            settings.lateHandshake &&
            name === "xrugc_get_scene_editor_context"
          ) {
            const count = calls.filter((n) => n === name).length;
            if (count <= 26)
              return {
                status: "error",
                ready: false,
                loading: false,
                error: "timeout",
                dirty: false,
              };
            if (count <= 28)
              return {
                ready: true,
                loading: false,
                dirty: false,
                scene: { ...objects.get(28), published: null, moduleCount },
              };
          }
          if (settings.failRead && name === "xrugc_get_editor_context") {
            if (calls.filter((action) => action === name).length < 4)
              return { isError: true, errorCode: "session_closed" };
            settings.failRead = false;
            throw new Error("lost read");
          }
          const value = await call(name, input);
          if (settings.failDispatch && name.startsWith("xrugc_complete_"))
            throw new Error("lost response");
          return value;
        },
      }),
    ],
    { document: doc }
  );
  const status = () => call(query, { requestId: request.requestId });
  const finish = async () => {
    await vi.advanceTimersByTimeAsync(120000);
    return status();
  };
  return {
    settings,
    objects,
    model,
    setCount: (n: number) => {
      moduleCount = n;
    },
    request,
    confirmPlan,
    manual,
    writes,
    call,
    status,
    finish,
    calls,
  };
}
describe("one decision across real WebMCP registrations", () => {
  it("asks once, saves only new objects and verifies one archived publication", async () => {
    const f = fixture();
    expect(await f.call(start, f.request)).toMatchObject({
      status: "awaiting_confirmation",
    });
    f.request.lines[0] = "mutated";
    expect(await f.finish()).toMatchObject({
      status: "completed",
      entityId: 12,
      sceneId: 28,
      saved: true,
      published: true,
      snapshotId: 7,
      readBackVerified: true,
    });
    expect(f.confirmPlan).toHaveBeenCalledTimes(1);
    expect(f.confirmPlan).toHaveBeenCalledWith(
      "春分",
      expect.stringContaining("「春分」"),
      true
    );
    expect(f.manual).not.toHaveBeenCalled();
    expect(f.writes).toEqual([
      "create entity",
      "save entity",
      "create scene",
      "save scene",
      "publish",
    ]);
  });
  it("waits through a nine second late handshake and two unavailable status reads without repeating a write", async () => {
    const f = fixture();
    f.settings.lateHandshake = true;
    await f.call(start, f.request);
    expect(await f.finish()).toMatchObject({
      status: "completed",
      saved: true,
      published: true,
      readBackVerified: true,
    });
    expect(f.confirmPlan).toHaveBeenCalledTimes(1);
    expect(f.writes).toEqual([
      "create entity",
      "save entity",
      "create scene",
      "save scene",
      "publish",
    ]);
  });
  it("joins the same request, rejects overlap and keeps a save-only plan private", async () => {
    const f = fixture();
    f.request.publish = false;
    await f.call(start, f.request);
    await f.call(start, f.request);
    expect(
      await f.call(start, { ...f.request, requestId: crypto.randomUUID() })
    ).toMatchObject({ status: "busy" });
    expect(await f.finish()).toMatchObject({
      status: "completed",
      saved: true,
      published: false,
    });
    expect((await f.call(start, f.request)).status).toBe("completed");
    expect(f.confirmPlan).toHaveBeenCalledTimes(1);
    expect(f.writes).toHaveLength(4);
    expect(f.calls.some((n) => n.includes("publication"))).toBe(false);
  });
  it("does not create anything on cancellation", async () => {
    const f = fixture();
    f.settings.allow = false;
    await f.call(start, f.request);
    expect((await f.finish()).status).toBe("cancelled");
    expect(f.writes).toEqual([]);
  });
  it("recovers read loss and all lost write responses without repeating any write", async () => {
    const f = fixture();
    f.settings.failRead = f.settings.failDispatch = true;
    await f.call(start, f.request);
    expect((await f.finish()).status).toBe("completed");
    expect(f.calls.filter((n) => n.startsWith("xrugc_complete_"))).toHaveLength(
      5
    );
    expect(f.writes).toHaveLength(5);
  });
  it.each(["dirty", "warn", "conflict", "failArchive"] as const)(
    "stops on %s and keeps the latest receipt",
    async (k) => {
      const f = fixture();
      f.settings[k] = true;
      await f.call(start, f.request);
      const result = await f.finish();
      expect(result.status).toBe("stopped");
      expect(result.operations).toHaveProperty("create_entity");
      expect(f.writes).toHaveLength(
        k === "warn" ? 4 : k === "failArchive" ? 5 : 1
      );
      expect(f.manual).not.toHaveBeenCalled();
    }
  );
  it("hides a previous account's result", async () => {
    const f = fixture();
    await f.call(start, f.request);
    f.settings.owner = "B";
    expect(await f.finish()).toEqual({
      requestId: f.request.requestId,
      status: "not_found",
    });
    expect(f.writes).not.toContain("publish");
  });
  it.each([
    { sceneId: 2 },
    { entityId: 3 },
    { tools: [] },
    { publish: "yes" },
    { lines: [] },
    { lines: ["<img>"] },
    { lines: ["a\nb"] },
    { lines: ["\u202eabc"] },
  ])("rejects unapproved input %o", async (extra) => {
    const f = fixture();
    expect(await f.call(start, { ...f.request, ...extra })).toMatchObject({
      isError: true,
    });
    expect(f.confirmPlan).not.toHaveBeenCalled();
    expect(f.writes).toHaveLength(0);
  });
});

describe("interactive model plan", () => {
  const tool = "xrugc_create_interactive_scene_from_plan";
  function setup() {
    const f = fixture(true);
    const data = {
      requestId: f.request.requestId,
      sceneId: 88,
      entityName: "互动展品",
      resourceId: 77,
      publish: true,
    };
    return { ...f, data, submit: () => f.call(tool, data) };
  }
  afterEach(() => vi.restoreAllMocks());
  it("edits the exact empty scene once and verifies a single publication", async () => {
    const f = setup();
    const populate = vi
      .spyOn(modelPlan, "populateModelEntity")
      .mockResolvedValue({ nodeId: "node", actionId: "action" });
    await f.submit();
    const result = await f.finish();
    expect(result).toMatchObject({
      status: "completed",
      sceneId: 88,
      entityId: 12,
      resourceId: 77,
      scriptVerified: true,
      readBackVerified: true,
      snapshotId: 7,
    });
    expect(f.confirmPlan).toHaveBeenCalledOnce();
    expect(f.confirmPlan).toHaveBeenCalledWith(
      "空展厅",
      expect.stringContaining("展品.glb"),
      true,
      88
    );
    expect(f.writes).toEqual(["create entity", "save scene", "publish"]);
    expect(f.manual).not.toHaveBeenCalled();
    await f.submit();
    expect(populate).toHaveBeenCalledTimes(1);
    expect(f.writes.filter((x) => x === "publish")).toHaveLength(1);
  });
  it("can also make a new scene without publishing", async () => {
    const f = setup();
    vi.spyOn(modelPlan, "populateModelEntity").mockResolvedValue({
      nodeId: "node",
      actionId: "action",
    });
    await f.call(tool, {
      requestId: f.data.requestId,
      name: "展馆",
      entityName: "互动展品",
      resourceId: 77,
      publish: false,
    });
    expect(await f.finish()).toMatchObject({
      status: "completed",
      sceneId: 28,
      scriptVerified: true,
      published: false,
    });
    expect(f.confirmPlan).toHaveBeenCalledOnce();
    expect(f.writes).not.toContain("publish");
  });
  it.each([
    "nonempty",
    "dirty",
    "cancel",
    "switched",
    "changedAsset",
    "invalidMetadata",
    "changedAfterApproval",
  ])("stops before writes on %s", async (what) => {
    const f = setup();
    if (what === "nonempty") f.setCount(1);
    if (what === "dirty") f.settings.dirty = true;
    if (what === "cancel") f.settings.allow = false;
    if (what === "invalidMetadata") f.model.metadataReady = false;
    if (
      what === "switched" ||
      what === "changedAsset" ||
      what === "changedAfterApproval"
    )
      f.confirmPlan.mockImplementationOnce(async () => {
        if (what === "switched") f.settings.owner = "B";
        if (what === "changedAsset") f.model.fileId++;
        if (what === "changedAfterApproval")
          f.objects.get(88)!.serverRevision = saved;
        return true;
      });
    await f.submit();
    expect(["stopped", "cancelled", "not_found"]).toContain(
      (await f.finish()).status
    );
    expect(f.writes).toEqual([]);
  });
  it("rejects target ambiguity, caller scripts, injected identifiers and tools", async () => {
    for (const payload of [
      { sceneId: -1 },
      { resourceId: 0 },
      { name: "另建" },
      { entityId: 100 },
      { script: "" },
      { tool: "save" },
    ]) {
      const f = setup();
      expect(await f.call(tool, { ...f.data, ...payload })).toMatchObject({
        isError: true,
      });
      expect(f.confirmPlan).not.toHaveBeenCalled();
    }
  });
});
