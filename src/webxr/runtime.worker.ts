import { createLuaRuntime, type RuntimeInput } from "./lua";

let vm: ReturnType<typeof createLuaRuntime> | undefined;
self.onmessage = ({ data }: MessageEvent<RuntimeInput>) => {
  try {
    vm ??= createLuaRuntime((message) => self.postMessage(message));
    vm.accept(data);
  } catch (error) {
    self.postMessage({ type: "fatal", message: String(error).slice(0, 1000) });
    self.close();
  }
};
