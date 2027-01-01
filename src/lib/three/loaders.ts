import { logger } from "@/utils/logger";
import { WebGLRenderer } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { decoders } from "./decoderPool";
export { disposeKTX2Loader } from "./decoderPool";

function createTextureDecoder() {
  const renderer = new WebGLRenderer();
  try {
    return new KTX2Loader()
      .setTranscoderPath("/js/three.js/libs/basis/")
      .detectSupport(renderer);
  } finally {
    renderer.dispose();
    renderer.forceContextLoss?.();
  }
}

/** 模型各自拥有加载器，共享有独立 worker 池的解码器。 */
export function getConfiguredGLTFLoader(): GLTFLoader {
  const loader = new GLTFLoader();
  if (!decoders.draco) {
    const draco = new DRACOLoader();
    draco.setDecoderPath("/js/three.js/libs/draco/");
    decoders.draco = draco;
  }
  loader.setDRACOLoader(decoders.draco);
  try {
    decoders.ktx2 ??= createTextureDecoder();
    loader.setKTX2Loader(decoders.ktx2);
  } catch (error) {
    logger.warn("KTX2Loader 初始化失败 (shared)", error);
  }
  return loader;
}
