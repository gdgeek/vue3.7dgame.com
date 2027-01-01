import { describe, expect, it, vi } from "vitest";
import pako from "pako";
import { populateModelEntity } from "@/services/webmcp/model-plan-entity";
import {
  approvedScenePlanInput,
  bindScenePlanOperation,
  consumeScenePlanApproval,
} from "@/services/webmcp/scene-plan-approval";

const resource = { id: 42, name: "windmill.glb", fileId: 327, md5: "pin" };
const nodeId = crypto.randomUUID();
const actionId = crypto.randomUUID();
const action = {
  componentId: actionId,
  componentType: "Action",
  settings: { actionName: "放大或复原", modes: ["pinch"] },
};

function fixture() {
  const entity = {
    kind: "entity" as const,
    id: 100,
    uuid: crypto.randomUUID(),
    name: "展品",
    revision: "initial",
  };
  const entityId = entity.id;
  const source = {
    empty: true,
    md5: resource.md5,
    canSave: true,
    dirty: false,
    scriptId: entityId,
    storedId: actionId,
    storedResource: resource.id,
    compressed: true,
    linked: false,
  };
  let blocks: unknown;
  const call = vi.fn(
    async (
      name: string,
      input: Record<string, unknown> = {}
    ): Promise<Record<string, unknown>> => {
      switch (name) {
        case "get_entity_tree":
          return { entityId, nodeCount: source.empty ? 0 : 1, dirty: false };
        case "stage_node_creation_batch":
          expect(input.items).toMatchObject([
            {
              kind: "resource",
              resourceId: resource.id,
              resourceType: "polygen",
              transform: { scale: { x: 1, y: 1, z: 1 } },
            },
          ]);
          return {
            preview: {
              entityId,
              items: input.items,
              resourceVersions: [
                { ...resource, type: "polygen", md5: source.md5 },
              ],
            },
          };
        case "stage_component_batch":
          expect(input.changes).toMatchObject([
            {
              nodeId,
              operation: "add",
              componentType: "Action",
              settings: action.settings,
            },
          ]);
          return {
            preview: {
              entityId,
              changedCount: 1,
              changes: [
                { nodeId, operation: "add", ...action, proposed: action },
              ],
            },
          };
        case "get_node_components":
          return { nodeId, components: [action] };
        case "open_entity_script_editor":
          return { status: "opened" };
        case "get_entity_workspace_context":
          return {
            entityId: source.scriptId,
            activeEditor: "entity-script",
            entity: { dirty: false },
            script: {
              open: true,
              ready: true,
              dirty: source.dirty,
              saving: false,
              needsPersistence: !blocks,
            },
          };
        case "stage_meta_script_replace":
          blocks = input.workspace;
          return {
            preview: {
              entityId,
              canSave: source.canSave,
              changed: true,
              current: { blockCount: 0, variableCount: 0, commentCount: 0 },
              warnings: [],
              proposed: {
                generatedJavaScriptBytes: 100,
                generatedLuaBytes: 100,
              },
            },
          };
        case "get_meta_script":
          return { entityId, workspace: blocks, valid: true };
        case "close_entity_script_editor":
          return { status: "closed" };
        default:
          throw new Error("unexpected " + name);
      }
    }
  );
  const complete = vi.fn(async (actionName: string) => ({
    revision: actionName,
    result: {
      items: [
        {
          nodeId,
          clientKey: "model",
          status: "applied",
          resourceId: resource.id,
        },
      ],
    },
  }));
  const unchanged = vi.fn(async () => {
    if (entity.revision !== "meta_script_replace")
      return { code: null, relatedSceneIds: source.linked ? [2] : [] };
    const json = JSON.stringify(blocks);
    const blockly = source.compressed
      ? "compressed:" + btoa(String.fromCharCode(...pako.deflate(json)))
      : json;
    const ids = [nodeId, actionId].join(" ");
    return {
      code: { blockly, lua: ids, js: ids },
      data: {
        children: {
          entities: [
            {
              parameters: { uuid: nodeId, resource: source.storedResource },
              children: {
                components: [
                  {
                    type: "Action",
                    parameters: {
                      uuid: source.storedId,
                      action: action.settings.actionName,
                    },
                  },
                ],
              },
            },
          ],
        },
      },
    };
  });
  const step = vi.fn();
  const run = () =>
    populateModelEntity(entity, resource, {
      call,
      complete,
      step,
      unchanged,
      editor: vi.fn(),
      fail: (message: string) => {
        throw new Error(message);
      },
    });
  return { entity, source, call, complete, step, run };
}

describe("interactive exhibit", () => {
  it.each([true, false])(
    "checks the live and saved graph before leaving the drawer (compressed %s)",
    async (compressed) => {
      const f = fixture();
      f.source.compressed = compressed;
      await expect(f.run()).resolves.toEqual({ nodeId, actionId });
      expect(f.complete.mock.calls.map(([name]) => name)).toEqual([
        "node_creation_batch",
        "component_batch",
        "meta_script_replace",
      ]);
      expect(f.entity.revision).toEqual("meta_script_replace");
      expect(f.call.mock.calls.at(-1)?.[0]).toBe("close_entity_script_editor");
    }
  );
  it.each([
    [{ empty: false }, 0],
    [{ linked: true }, 0],
    [{ md5: "changed" }, 0],
    [{ scriptId: 2 }, 2],
    [{ dirty: true }, 2],
    [{ canSave: false }, 2],
    [{ storedId: crypto.randomUUID() }, 3],
    [{ storedResource: 43 }, 3],
  ] as const)(
    "stops when the confirmed proposal diverges (%o)",
    async (patch, count) => {
      const f = fixture();
      Object.assign(f.source, patch);
      await expect(f.run()).rejects.toThrow();
      expect(f.complete).toHaveBeenCalledTimes(count);
      expect(
        f.call.mock.calls.some(
          ([method]) => method === "close_entity_script_editor"
        )
      ).toBe(false);
    }
  );
  it.each([
    "xrugc_complete_component_batch",
    "xrugc_complete_meta_script_replace",
  ])(
    "only the original in-process %s proposal consumes one approval",
    (tool) => {
      const id = crypto.randomUUID();
      const input = approvedScenePlanInput(tool, id, () => {});
      const signal = new AbortController().signal;
      expect(
        bindScenePlanOperation(structuredClone(input), tool, id, "meta", signal)
      ).toBeUndefined();
      expect(consumeScenePlanApproval(signal, id)).toBe(false);
      expect(
        bindScenePlanOperation(input, tool, id, "meta", signal)
      ).toBeTypeOf("function");
      expect(consumeScenePlanApproval(signal, id)).toBe(true);
      expect(consumeScenePlanApproval(signal, id)).toBe(false);
    }
  );
});
