// A new model node is centred at its parent's origin. Scene placement and
// framing belong to the instance, so both tween targets use local coordinates.
export function buildModelToggleBlocks(
  nodeUuid: string,
  actionUuid: string,
  scale = 1
) {
  if (
    ![nodeUuid, actionUuid].every(
      (id) => typeof id === "string" && /^[a-zA-Z0-9_.-]{1,128}$/.test(id)
    ) ||
    nodeUuid === actionUuid ||
    !Number.isFinite(scale) ||
    !Number.isFinite(scale * 1.5) ||
    scale <= 0
  )
    throw new TypeError("模型节点、点击组件或缩放值无效");

  const variable = { name: "已放大", id: "model-expanded" };
  const variableField = () => ({ VAR: { id: variable.id } });
  const plug = (type: string, data: Record<string, unknown>) => ({
    block: { type, ...data },
  });
  const number = (NUM: number) => ({
    shadow: { type: "math_number", fields: { NUM } },
  });
  const vector = (n: number) =>
    plug("vector3_data", {
      inputs: { X: number(n), Y: number(n), Z: number(n) },
    });
  const setExpanded = (expanded: boolean) => ({
    type: "variables_set",
    fields: variableField(),
    inputs: {
      VALUE: plug("logic_boolean", {
        fields: { BOOL: expanded ? "TRUE" : "FALSE" },
      }),
    },
  });
  // Record the new state before yielding to the animation. Even a second tap
  // during the tween targets the original scale, never another multiplier.
  const animate = (expanded: boolean) => ({
    block: {
      ...setExpanded(expanded),
      next: plug("run_task", {
        inputs: {
          content: plug("task-tween-to-data", {
            fields: { Easy: "EASE_OUT" },
            inputs: {
              From: plug("entity", { fields: { Entity: nodeUuid } }),
              Transform: plug("transform_data", {
                inputs: {
                  position: vector(0),
                  rotate: vector(0),
                  scale: vector(expanded ? scale * 1.5 : scale),
                },
              }),
              Time: number(0.32),
            },
          }),
        },
      }),
    },
  });
  return {
    variables: [variable],
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: "init_trigger",
          x: 32,
          y: 32,
          inputs: { content: { block: setExpanded(false) } },
        },
        {
          type: "action_trigger",
          x: 32,
          y: 192,
          fields: { Action: actionUuid },
          inputs: {
            content: plug("controls_if", {
              extraState: { hasElse: true },
              inputs: {
                IF0: plug("variables_get", { fields: variableField() }),
                DO0: animate(false),
                ELSE: animate(true),
              },
            }),
          },
        },
      ],
    },
  };
}

// Compare the full editable graph. Blockly assigns block IDs and canvas
// positions on load. Variable IDs and reference fields remain significant.
function matches(actual: unknown, expected: unknown): boolean {
  if (actual === expected) return true;
  if (Array.isArray(expected))
    return (
      Array.isArray(actual) &&
      actual.length === expected.length &&
      expected.every((item, index) => matches(actual[index], item))
    );
  if (
    !expected ||
    typeof expected !== "object" ||
    !actual ||
    typeof actual !== "object" ||
    Array.isArray(actual)
  )
    return false;
  const block = "type" in expected;
  const ignorable = (key: string) => block && ["x", "y", "id"].includes(key);
  return (
    Object.keys(actual).every(
      (key) => ignorable(key) || Object.hasOwn(expected, key)
    ) &&
    Object.entries(expected).every(
      ([key, value]) =>
        ignorable(key) ||
        matches((actual as Record<string, unknown>)[key], value)
    )
  );
}

export function verifyModelToggleBlocks(
  workspace: unknown,
  nodeUuid: string,
  actionUuid: string,
  scale = 1
) {
  if (!workspace || typeof workspace !== "object") return false;
  const { blocks, variables } = buildModelToggleBlocks(
    nodeUuid,
    actionUuid,
    scale
  );
  return (
    "blocks" in workspace &&
    "variables" in workspace &&
    matches(workspace.blocks, blocks) &&
    matches(workspace.variables, variables)
  );
}
