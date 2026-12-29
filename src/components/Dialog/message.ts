import { createVNode, render, type VNode } from "vue";
import { useGlobalConfig, useZIndex } from "element-plus";
import MessageConstructor from "./Message.vue";

export type MessageType = "success" | "warning" | "info" | "error";

export interface MessageOptions {
  message: string;
  type?: MessageType;
  duration?: number;
  showClose?: boolean;
  offset?: number;
  zIndex?: number;
  onClose?: () => void;
}

type MessageInstance = {
  id: string;
  vm: VNode["component"];
  element: HTMLElement;
  offset: number;
};

const instances: MessageInstance[] = [];
let seed = 1;
const { nextZIndex } = useZIndex(useGlobalConfig("zIndex", 2000));
const observer =
  typeof ResizeObserver === "undefined"
    ? undefined
    : new ResizeObserver(reposition);

function reposition() {
  let height = 0;
  for (const instance of instances) {
    instance.vm?.exposed?.positionAt?.(instance.offset + height);
    height += (instance.element.offsetHeight || 48) + 12;
  }
}

function Message(input: MessageOptions | string) {
  const options = typeof input === "string" ? { message: input } : input;
  const id = `message_${seed++}`;
  const container = document.createElement("div");
  const offset = options.offset ?? 20;
  function close() {
    const index = instances.findIndex((item) => item.id === id);
    if (index === -1) return;
    const [instance] = instances.splice(index, 1);
    observer?.unobserve(instance.element);
    instance.vm?.exposed?.close();
    reposition();
    options.onClose?.();
  }

  const vnode = createVNode(MessageConstructor, {
    ...options,
    id,
    // Share the overlay counter with the active drawer or dialog.
    zIndex: Math.max(nextZIndex(), options.zIndex ?? 0),
    offset,
    onClose: close,
    onDestroy: () => render(null, container),
  });
  render(vnode, container);
  const element = vnode.el as HTMLElement;
  document.body.appendChild(element);
  instances.push({ id, vm: vnode.component, element, offset });
  observer?.observe(element);
  reposition();
  return { close };
}

function withType(type: MessageType) {
  return (options: string | MessageOptions) =>
    Message(
      typeof options === "string"
        ? { message: options, type }
        : { ...options, type }
    );
}

Message.success = withType("success");
Message.warning = withType("warning");
Message.info = withType("info");
Message.error = withType("error");

export default Message;
