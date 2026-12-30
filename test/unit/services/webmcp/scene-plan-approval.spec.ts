import { afterEach, describe, expect, it, vi } from "vitest";
import {
  approvedScenePlanInput,
  bindScenePlanOperation,
  consumeScenePlanApproval,
} from "@/services/webmcp/scene-plan-approval";
import {
  createAuthoringTools,
  type AuthoringDependencies,
} from "@/services/webmcp/authoring-tools";
import {
  invokeRegisteredWebMcpTool,
  registerWebMcpTools,
  type WebMcpTool,
} from "@/services/webmcp/model-context";
import { writeOptionsForPreview } from "@/services/webmcp/operation-context";
import { createScenePublicationTools } from "@/services/webmcp/scene-publication-tools";
import { createSceneEntityPlacementTools } from "@/services/webmcp/scene-entity-placement-tools";
import { createEntityAuthoringExtensionTools } from "@/services/webmcp/entity-authoring-extension-tools";

const revision = "sha256:" + "a".repeat(64);
const create = "xrugc_complete_authoring_draft";
const publish = "xrugc_complete_scene_publication";
const place = "xrugc_complete_scene_entity_placement";
const nodes = "xrugc_complete_node_creation_batch";
const guard = () => {};
const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

function register(
  tools: WebMcpTool[],
  scope?: {
    actorId: string;
    targetType: "meta" | "verse";
    targetId: number;
    serverRevision: string;
  }
) {
  const doc = {} as Document;
  const lifecycle = registerWebMcpTools(tools, {
    document: doc,
    operations: scope
      ? {
          getScope: () => scope,
          readReceipt: async () => {
            throw new Error("no remote receipt");
          },
        }
      : undefined,
  })!;
  const call = (name: string, input: unknown = {}) =>
    invokeRegisteredWebMcpTool(name, input, doc) as Promise<{
      draftId: string;
      operationId: string;
      status: string;
      isError?: boolean;
    }>;
  return { call, lifecycle };
}

function creations() {
  const state = { actor: "17", context: "home", canCreate: true, now: 1 };
  const save = vi.fn(async ({ uuid }: { uuid: string }) => ({ id: 13, uuid }));
  const confirm = vi.fn(async () => false);
  const cover = vi.fn();
  const d: AuthoringDependencies = {
    actor: () => state.actor,
    context: () => state.context,
    now: () => state.now,
    canCreate: () => state.canCreate,
    confirm,
    create: save,
    cover,
    read: async (kind, id) => ({
      kind,
      id,
      name: "测试",
      editable: true,
      imageId: 1,
      serverRevision: revision,
    }),
    asset: async (type, id) => ({
      type,
      id,
      name: "封面",
      imageId: 1,
      fileId: 2,
      mimeType: "image/png",
      size: 100,
      metadata: null,
    }),
    search: vi.fn(),
    searchAssets: vi.fn(),
    canUpload: vi.fn(),
    capabilities: vi.fn(),
    open: vi.fn(),
    receipt: vi.fn(),
    startUpload: vi.fn(),
    uploadStatus: vi.fn(),
  };
  const { call } = register(createAuthoringTools(d));
  const stage = (kind: string) =>
    call("xrugc_stage_authoring_creation", { kind, name: "测试" });
  return { call, state, stage, save, cover, confirm };
}

function editor(tool = publish, beforeSubmit?: () => void) {
  const scope = {
    actorId: "17",
    targetId: 13,
    targetType: (tool === nodes ? "meta" : "verse") as "meta" | "verse",
    serverRevision: revision,
  };
  const save = vi.fn();
  const confirm = vi.fn(async () => false);
  const commit = (preview: object) => {
    const write = writeOptionsForPreview(preview, revision);
    beforeSubmit?.();
    write.onSubmitting?.();
    save(write.operationId);
    write.onAcknowledged?.({
      ...scope,
      operationId: write.operationId,
      action: tool === publish ? "publish" : "save",
      status: "completed",
    });
  };
  const tools =
    tool === nodes
      ? createEntityAuthoringExtensionTools({
          getEntityId: () => scope.targetId,
          read: vi.fn(),
          confirm,
          stage: async () => ({
            entityId: 13,
            proposalType: "node-creation-batch",
          }),
          complete: async (_, preview) => {
            commit(preview);
            return { applied: true };
          },
        })
      : tool === place
        ? createSceneEntityPlacementTools({
            getSceneId: () => scope.targetId,
            confirmEntityPlacement: confirm,
            stageEntityPlacement: async ({ entityId, transform }) => ({
              entityId,
              transform,
              sceneId: 13,
              sceneVersion: "v",
              entityUuid: "uuid",
              entityTitle: "展牌",
              proposedTitle: "展牌",
              resourceCount: 0,
              emptyEntity: false,
            }),
            completeEntityPlacement: async (p) => {
              commit(p);
              return {
                moduleId: "m",
                moduleTitle: p.proposedTitle,
                entityId: p.entityId,
                transform: p.transform,
              };
            },
          })
        : createScenePublicationTools({
            getSceneId: () => scope.targetId,
            confirmScenePublication: confirm,
            stageScenePublication: async () => ({
              sceneId: 13,
              sceneName: "展厅",
              sceneVersion: "v",
              moduleCount: 1,
              warningCount: 0,
              warnings: [],
              alreadyPublished: false,
            }),
            completeScenePublication: async (p) => {
              commit(p);
              return {
                sceneId: 13,
                snapshotId: 8,
                snapshotUuid: "uuid",
                published: true,
              };
            },
          });
  const { call, lifecycle } = register(tools, scope);
  const stage = () =>
    call(
      tool.replace("_complete_", "_stage_"),
      tool === nodes
        ? { items: [{ kind: "text", text: "展牌", clientKey: "label" }] }
        : tool === place
          ? { entityId: 7 }
          : {}
    );
  return { stage, call, scope, save, confirm, lifecycle };
}
afterEach(() => {
  vi.useRealTimers();
  sessionStorage.clear();
});

describe("scene plan per-draft approval", () => {
  it.each(["entity", "scene"])(
    "applies to a new %s through the normal creation path only once",
    async (kind) => {
      const d = creations();
      const { draftId } = await d.stage(kind);
      const input = approvedScenePlanInput(create, draftId, guard);
      await d.call(create, input);
      await flush();
      expect(d.confirm).not.toHaveBeenCalled();
      expect(d.save).toHaveBeenCalledWith(
        expect.objectContaining({ kind, operationId: draftId })
      );
      expect(await d.call(create, { draftId })).toMatchObject({
        status: "completed",
        targetId: 13,
      });
      expect(d.save).toHaveBeenCalledTimes(1);
      const next = await d.stage(kind);
      await d.call(create, { draftId: next.draftId, approved: true });
      await flush();
      expect(d.confirm).toHaveBeenCalledTimes(1);
      expect(d.save).toHaveBeenCalledTimes(1);
    }
  );
  it("excludes cover changes even though they use the same completion tool", async () => {
    const d = creations();
    const { draftId } = await d.call("xrugc_stage_object_cover", {
      kind: "scene",
      id: 5,
      pictureResourceId: 3,
    });
    expect(
      await d.call(create, approvedScenePlanInput(create, draftId, guard))
    ).toMatchObject({ isError: true });
    await d.call(create, { draftId });
    await flush();
    expect(d.confirm).toHaveBeenCalledOnce();
    expect(d.cover).not.toHaveBeenCalled();
  });
  it.each(["actor", "context", "permission", "expiry", "plan"])(
    "rechecks %s after issuing a creation input",
    async (reason) => {
      const d = creations();
      const { draftId } = await d.stage("entity");
      let active = true;
      const pending = d.call(
        create,
        approvedScenePlanInput(create, draftId, () => {
          if (!active) throw new Error("expired");
        })
      );
      if (reason === "actor") d.state.actor = "42";
      if (reason === "context") d.state.context = "another-page";
      if (reason === "permission") d.state.canCreate = false;
      if (reason === "expiry") d.state.now += 300001;
      if (reason === "plan") active = false;
      await pending;
      await flush();
      expect(d.save).not.toHaveBeenCalled();
      expect(d.confirm).not.toHaveBeenCalled();
    }
  );
  it.each([nodes, place, publish])(
    "routes %s through its operation scope and receipt",
    async (tool) => {
      const d = editor(tool);
      const { draftId } = await d.stage();
      const input = approvedScenePlanInput(tool, draftId, guard);
      expect(await d.call(tool, input)).toMatchObject({ operationId: draftId });
      await flush();
      expect(d.confirm).not.toHaveBeenCalled();
      expect(d.save).toHaveBeenCalledWith(draftId);
      expect(
        await d.call("xrugc_get_operation_status", { operationId: draftId })
      ).toMatchObject({
        status: "completed",
        writeReceipt: { operationId: draftId, targetType: d.scope.targetType },
      });
      await d.call(tool, input);
      expect(d.save).toHaveBeenCalledTimes(1);
      const next = await d.stage();
      const clone = JSON.parse(
        JSON.stringify(approvedScenePlanInput(tool, next.draftId, guard))
      );
      await d.call(tool, clone);
      await flush();
      expect(d.confirm).toHaveBeenCalledTimes(1);
      expect(d.save).toHaveBeenCalledTimes(1);
    }
  );
  it.each(["actor", "target", "revision", "expiry", "abort", "plan"])(
    "fails closed on %s between operation dispatch and draft consumption",
    async (reason) => {
      vi.useFakeTimers();
      const d = editor();
      const { draftId } = await d.stage();
      let active = true;
      const pending = d.call(
        publish,
        approvedScenePlanInput(publish, draftId, () => {
          if (!active) throw new Error("expired");
        })
      );
      if (reason === "actor") d.scope.actorId = "42";
      if (reason === "target") d.scope.targetId++;
      if (reason === "revision")
        d.scope.serverRevision = "sha256:" + "b".repeat(64);
      if (reason === "expiry") vi.setSystemTime(Date.now() + 300001);
      if (reason === "abort") d.lifecycle.abort();
      if (reason === "plan") active = false;
      await pending;
      await flush();
      expect(d.save).not.toHaveBeenCalled();
      expect(d.confirm).not.toHaveBeenCalled();
    }
  );
  it("checks the approved plan again just before submitting the write", async () => {
    let active = true;
    const revoked = vi.fn(() => {
      active = false;
    });
    const d = editor(publish, revoked);
    const { draftId } = await d.stage();
    const input = approvedScenePlanInput(publish, draftId, () => {
      if (!active) throw new Error("plan expired");
    });
    await d.call(publish, input);
    await flush();
    expect(revoked).toHaveBeenCalledOnce();
    expect(d.confirm).not.toHaveBeenCalled();
    expect(d.save).not.toHaveBeenCalled();
  });

  it("rejects unlisted operations, stale guards, mismatched tools and cross-draft use", () => {
    const id = crypto.randomUUID();
    const signal = new AbortController().signal;
    expect(() =>
      approvedScenePlanInput("xrugc_complete_node_deletion", id, guard)
    ).toThrow();
    expect(() => approvedScenePlanInput(publish, "", guard)).toThrow();
    const stale = approvedScenePlanInput(publish, id, () => {
      throw new Error("changed");
    });
    expect(() =>
      bindScenePlanOperation(stale, publish, id, "verse", signal)
    ).toThrow("changed");
    const wrong = approvedScenePlanInput(publish, id, guard);
    expect(() =>
      bindScenePlanOperation(wrong, place, id, "verse", signal)
    ).toThrow();
    expect(() =>
      bindScenePlanOperation(
        approvedScenePlanInput(publish, id, guard),
        publish,
        id,
        "meta",
        signal
      )
    ).toThrow();
    expect(consumeScenePlanApproval(signal, id)).toBe(false);
    const input = approvedScenePlanInput(publish, id, guard);
    expect(Object.isFrozen(input)).toBe(true);
    bindScenePlanOperation(input, publish, id, "verse", signal);
    expect(() =>
      consumeScenePlanApproval(signal, crypto.randomUUID())
    ).toThrow();
    expect(consumeScenePlanApproval(signal, id)).toBe(false);
    expect(
      bindScenePlanOperation(input, publish, id, "verse", signal)
    ).toBeUndefined();
  });
});
