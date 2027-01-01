import type { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import type { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";

// 根组件只依赖释放函数。真正进入模型页时才加载 Three.js 和两个解码器。
export const decoders: { draco?: DRACOLoader; ktx2?: KTX2Loader } = {};

export function disposeKTX2Loader() {
  const loader = decoders.ktx2;
  delete decoders.ktx2;
  try {
    loader?.dispose();
  } catch {
    // 页面卸载时底层 WebGL 上下文可能已释放。
  }
}

export function disposeModelDecoders() {
  const draco = decoders.draco;
  delete decoders.draco;
  try {
    draco?.dispose();
  } finally {
    disposeKTX2Loader();
  }
}

if (import.meta.hot) import.meta.hot.dispose(disposeModelDecoders);
