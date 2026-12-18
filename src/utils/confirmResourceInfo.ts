import { ElMessageBox } from "element-plus";
import { h } from "vue";
import i18n from "@/lang";

export type ResourceInfoWarning = {
  resourceId: number;
  entityId: number;
  name: string;
  type: string;
  reason: string;
};

export async function confirmResourceInfo(
  warnings: ResourceInfoWarning[]
): Promise<boolean> {
  const { t } = i18n.global;
  const prefix = "verse.view.sceneEditor.resourceInfoWarning";
  const items = warnings.map(({ resourceId, entityId, name, reason }) => {
    const field = ["duration", "size", "bounds"].includes(reason)
      ? reason
      : "info";
    return h("li", { style: { marginTop: "0.75em" } }, [
      name && h("strong", [h("bdi", name), " "]),
      t(`${prefix}.reference`, { resourceId, entityId }),
      h("div", t(`${prefix}.${field}`)),
    ]);
  });

  const message = h("div", { style: { overflowWrap: "anywhere" } }, [
    h("p", t(`${prefix}.notice`)),
    h(
      "ul",
      {
        tabindex: 0,
        style: {
          maxHeight: "35vh",
          overflowY: "auto",
          paddingInlineStart: "1.25em",
        },
      },
      items
    ),
  ]);
  try {
    const action = await ElMessageBox.confirm(message, t(`${prefix}.title`), {
      type: "warning",
      autofocus: false,
      confirmButtonText: t(`${prefix}.publish`),
      cancelButtonText: t("verse.view.sceneEditor.cancel"),
    });
    return action === "confirm";
  } catch (action) {
    if (action === "cancel" || action === "close") return false;
    throw action;
  }
}
