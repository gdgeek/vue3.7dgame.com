<template>
  <el-card
    class="box-card"
    shadow="never"
    style="background: transparent; border: none"
  >
    <div id="three" ref="three" style="width: 100%; height: 400px"></div>

    <!-- Animation Controls - Visible only when animations exist -->
    <div class="animation-bar" v-if="showAnimationBar">
      <div class="animation-main-controls">
        <div
          class="animation-play-btn"
          :class="{ disabled: animations.length === 0 }"
          @click="animations.length > 0 && toggleAnimation(!isAnimationPlaying)"
        >
          <font-awesome-icon
            :icon="['fas', isAnimationPlaying ? 'pause' : 'play']"
          ></font-awesome-icon>
        </div>

        <div class="animation-progress-wrapper">
          <el-slider
            v-model="animationProgress"
            class="animation-progress-slider"
            :min="0"
            :max="100"
            :step="0.1"
            :show-tooltip="false"
            :disabled="animations.length === 0"
            @input="handleProgressInput"
            @change="handleProgressChange"
          ></el-slider>
        </div>

        <div class="animation-time">
          {{ formatTime(currentAnimationTime) }} /
          {{ formatTime(totalAnimationDuration) }}
        </div>
      </div>

      <div class="animation-select-wrapper">
        <el-select
          v-model="selectedAnimationIndex"
          @change="playAnimation"
          placeholder="Static"
          class="animation-select"
          size="default"
          :disabled="animations.length === 0"
        >
          <el-option
            v-if="animations.length === 0"
            :key="-1"
            label="Static"
            :value="-1"
          ></el-option>
          <el-option
            v-for="(animation, index) in animations"
            :key="index"
            :label="animation.name || 'Animation ' + (index + 1)"
            :value="index"
          ></el-option>
        </el-select>
      </div>
    </div>
  </el-card>
</template>

<script setup lang="ts">
import { isDshStudio } from "@/utils/dshStudio";
import { logger } from "@/utils/logger";
import { computed, ref, watch, onMounted, onUnmounted } from "vue";
import { useDark } from "@vueuse/core";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js"; // ★ 新增
import { convertToHttps } from "@/assets/js/helper";

// 将Vector3的坐标值固定到小数点后n位
function toFixedVector3(vec: THREE.Vector3, n: number): THREE.Vector3 {
  const result = new THREE.Vector3();
  result.x = parseFloat(vec.x.toFixed(n));
  result.y = parseFloat(vec.y.toFixed(n));
  result.z = parseFloat(vec.z.toFixed(n));
  return result;
}

const props = defineProps<{
  file: { url: string };
  target?: number;
  hasAnimations?: boolean;
}>();
const emit = defineEmits<{
  (
    e: "loaded",
    data: {
      size: THREE.Vector3;
      center: THREE.Vector3;
      faces?: number;
      vertices?: number;
      anim?: { name: string; length: number }[];
    }
  ): void;
  (e: "progress", progress: number): void;
}>();

const three = ref<HTMLDivElement | null>(null);

const scene = new THREE.Scene();
let camera: THREE.PerspectiveCamera | null = null;
let renderer: THREE.WebGLRenderer | null = null;
let mixer: THREE.AnimationMixer | null = null; // 添加动画混合器
let clock = new THREE.Clock(); // 用于更新动画的时钟
let sleep = false;

const animations = ref<THREE.AnimationClip[]>([]);
const selectedAnimationIndex = ref<number>(0);
const isAnimationPlaying = ref(true);
const isShadowEnabled = ref(false); // 阴影开关状态
const animationProgress = ref(0); // 动画进度（百分比）
const currentAnimationTime = ref(0); // 当前动画时间（秒）
const totalAnimationDuration = ref(0); // 总动画时长（秒）
const isSeeking = ref(false); // 是否正在拖拽进度条
let currentAction: THREE.AnimationAction | null = null; // 当前播放的动画
let resizeObserver: ResizeObserver | null = null;
let currentModel: THREE.Object3D | null = null;
const showAnimationBar = computed(
  () => Boolean(props.hasAnimations) || animations.value.length > 0
);

const isDark = isDshStudio ? ref(false) : useDark();

// 监听主题变化，调整 3D 场景氛围
watch(
  isDark,
  (dark) => {
    if (scene) {
      // 可以在这里调整背景色或灯光强度，实现更好的风格适配
      scene.traverse((child) => {
        if (child instanceof THREE.AmbientLight) {
          child.intensity = dark ? 0.6 : 0.8;
        }
        if (child instanceof THREE.DirectionalLight) {
          child.intensity = dark ? 1.5 : 2.0;
        }
      });
    }
  },
  { immediate: true }
);

// 格式化时间为 MM:SS 格式
const formatTime = (seconds: number) => {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const collectModelStats = (model: THREE.Object3D) => {
  let faces = 0;
  let vertices = 0;

  model.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;

    const position = child.geometry?.getAttribute("position");
    if (!position) return;

    vertices += position.count;
    faces += child.geometry.index
      ? Math.floor(child.geometry.index.count / 3)
      : Math.floor(position.count / 3);
  });

  return { faces, vertices };
};

const seekToProgress = (progressValue: number) => {
  if (!mixer || !currentAction || animations.value.length === 0) return;
  const selectedAnimation = animations.value[selectedAnimationIndex.value];
  if (!selectedAnimation || selectedAnimation.duration <= 0) return;

  const normalizedProgress = clamp(progressValue, 0, 100);
  const targetTime = (normalizedProgress / 100) * selectedAnimation.duration;

  currentAction.time = targetTime;
  currentAction.enabled = true;
  currentAnimationTime.value = targetTime;
  animationProgress.value = normalizedProgress;
  mixer.update(0);
};

const handleProgressInput = (value: number | number[]) => {
  if (Array.isArray(value)) return;
  isSeeking.value = true;
  seekToProgress(value);
};

const handleProgressChange = (value: number | number[]) => {
  if (Array.isArray(value)) return;
  seekToProgress(value);
  isSeeking.value = false;
};

// 动画切换
const playAnimation = (index: number) => {
  if (index === 0 && animations.value.length === 0) return;
  if (mixer && animations.value.length > 0) {
    // 停止之前的所有动画
    mixer.stopAllAction();

    // 获取选择的动画并播放
    currentAction = mixer.clipAction(animations.value[index]);
    totalAnimationDuration.value = animations.value[index].duration;
    currentAnimationTime.value = 0;
    animationProgress.value = 0;

    // 检查是否存在动画并播放
    if (currentAction) {
      currentAction.reset();
      currentAction.setLoop(THREE.LoopRepeat, Infinity); // 设置动画循环模式
      currentAction.fadeIn(0.5); // 平滑过渡到新动画
      if (isAnimationPlaying.value) {
        currentAction.play();
      }
    }
  }
};

// 切换动画的播放状态
const toggleAnimation = (value: string | number | boolean) => {
  isAnimationPlaying.value = Boolean(value);

  if (mixer && currentAction) {
    if (isAnimationPlaying.value) {
      // 从当前位置继续播放，不需要额外设置时间
      // 直接取消暂停状态
      currentAction.paused = false;
      // 确保时钟重置，避免暂停后第一帧出现跳跃
      clock.getDelta();
    } else {
      // 暂停动画
      currentAction.paused = true;
    }
  }
};

let ktx2Loader: KTX2Loader | null = null; // ★ 新增

const resetAnimationState = () => {
  animations.value = [];
  selectedAnimationIndex.value = 0;
  isAnimationPlaying.value = true;
  animationProgress.value = 0;
  currentAnimationTime.value = 0;
  totalAnimationDuration.value = 0;
  currentAction = null;
  mixer = null;
};

const clearCurrentModel = () => {
  if (currentModel) {
    scene.remove(currentModel);
    currentModel = null;
  }
};

// 刷新场景并加载新模型
const refresh = () => {
  if (!props.file || !props.file.url) {
    return;
  }
  resetAnimationState();
  clearCurrentModel();

  const gltfLoader = new GLTFLoader();

  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath("/js/three.js/libs/draco/");
  gltfLoader.setDRACOLoader(dracoLoader);

  // ★ KTX2
  if (renderer && !ktx2Loader) {
    ktx2Loader = new KTX2Loader()
      .setTranscoderPath("/js/three.js/libs/basis/") // 放 basis_transcoder.* 的目录
      .detectSupport(renderer); // 侦测 GPU 支持
  }
  if (ktx2Loader) {
    gltfLoader.setKTX2Loader(ktx2Loader);
  }

  const url = convertToHttps(props.file.url);
  gltfLoader.load(
    url,
    (gltf) => {
      const model = gltf.scene;

      animations.value = gltf.animations || [];

      if (animations.value && animations.value.length > 0) {
        mixer = new THREE.AnimationMixer(model);
        playAnimation(selectedAnimationIndex.value);
      } else {
      }

      const box = new THREE.Box3().setFromObject(model);
      const center = new THREE.Vector3();
      box.getCenter(center);
      const size = new THREE.Vector3();
      box.getSize(size);
      const scale = (props.target ?? 1.5) / size.x;
      model.position.set(
        -center.x * scale,
        -center.y * scale,
        -center.z * scale
      );
      model.scale.set(scale, scale, scale);

      model.traverse((child) => {
        child.castShadow = isShadowEnabled.value;
        if (child instanceof THREE.Mesh) {
          child.geometry.computeVertexNormals();
          child.receiveShadow = isShadowEnabled.value;
        }
      });

      const { faces, vertices } = collectModelStats(model);

      scene?.add(model);
      currentModel = model;

      // 创建动画信息数组
      const animationsInfo = animations.value.map((anim) => ({
        name: anim.name,
        length: anim.duration,
      }));

      emit("loaded", {
        size: toFixedVector3(size, 5),
        center: toFixedVector3(center, 5),
        faces,
        vertices,
        anim: animationsInfo,
      });
    },
    (xhr: ProgressEvent) => {
      emit("progress", parseFloat(((xhr.loaded / xhr.total) * 100).toFixed(1)));
      logger.log((xhr.loaded / xhr.total) * 100 + "% loaded");
    }
  );
};

// 截图功能
const screenshot = (): Promise<Blob> => {
  return new Promise<Blob>((resolve, reject) => {
    if (!renderer || !camera || !scene)
      return reject("Renderer or Camera or Scene is not initialized");

    sleep = true;
    renderer.setSize(512, 512);
    camera.aspect = 1 / 1;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    const element = renderer.domElement;

    element.toBlob((blob) => {
      if (!blob) return reject("Failed to create blob");

      const content = three.value;
      if (!content) return reject("Element #three not found");

      const width = content.clientWidth;
      const height = content.clientHeight;

      if (renderer && camera) {
        renderer.setSize(width, height);
        renderer.render(scene, camera);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();

        sleep = false;
        resolve(blob);
      } else {
        sleep = false;
        reject("Renderer or Camera is not initialized");
      }
    }, "image/png");
  });
};
defineExpose({ screenshot });

onMounted(() => {
  const content = three.value;
  if (content) {
    const width = content.clientWidth;
    const height = content.clientHeight;

    camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
    camera.position.set(0, 0, 2);
    renderer = new THREE.WebGLRenderer({
      preserveDrawingBuffer: true,
      antialias: true,
      alpha: true, // Allow transparency
    });
    renderer.setViewport(0, 0, width, height);
    renderer.setSize(width, height, true);
    renderer.setClearColor(0x000000, 0); // Transparent background
    renderer.setClearColor(0x000000, 0); // Transparent background
    renderer.shadowMap.enabled = false;
    content.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);

    controls.enableDamping = true; // 启用阻尼效果，使旋转更加平滑
    controls.dampingFactor = 0.05; // 阻尼系数

    // 调整主光源位置和强度
    const mainLight = new THREE.DirectionalLight(0xffffff, 1.8);
    mainLight.position.set(2, 1, 1);
    scene.add(mainLight);

    // 添加补光，从反方向照亮模型
    const fillLight = new THREE.DirectionalLight(0xffffff, 1.2);
    fillLight.position.set(-1, 0.5, -1);
    scene.add(fillLight);

    // 添加顶光
    const topLight = new THREE.PointLight(0xffffff, 2);
    topLight.position.set(0, 3, 0);
    scene.add(topLight);

    // 保持适量环境光
    scene.add(new THREE.AmbientLight(0xffffff, 1.2));

    resizeObserver = new ResizeObserver(() => {
      if (!sleep && renderer && camera) {
        const width = content.clientWidth;
        const height = content.clientHeight;
        renderer.setSize(width, height);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      }
    });
    resizeObserver.observe(content);

    const animate = () => {
      if (!renderer || !camera) {
        return;
      }
      const delta = clock.getDelta();
      if (mixer) {
        // 拖拽进度条时暂停自动推进，避免时间抖动
        if (isAnimationPlaying.value && !isSeeking.value) {
          mixer.update(delta);
        }

        if (animations.value.length > 0 && currentAction) {
          const selectedAnimation =
            animations.value[selectedAnimationIndex.value];
          if (selectedAnimation && selectedAnimation.duration > 0) {
            const duration = selectedAnimation.duration;
            if (duration < 0.1) {
              currentAnimationTime.value = Math.min(
                currentAnimationTime.value + delta,
                duration
              );
              animationProgress.value =
                currentAnimationTime.value >= duration
                  ? 100
                  : (currentAnimationTime.value / duration) * 100;
            } else {
              const actionTime = currentAction.time % duration;
              currentAnimationTime.value = actionTime;
              animationProgress.value = (actionTime / duration) * 100;
            }
          }
        }
      }

      requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };

    animate();
    refresh();
  }
});

onUnmounted(() => {
  resizeObserver?.disconnect();
});
watch(
  () => props.file?.url,
  (url, prevUrl) => {
    if (!url || url === prevUrl) return;
    refresh();
  }
);
</script>

<style scoped>
/* Animation Bar - New Style */
.animation-bar {
  display: flex;
  gap: var(--polygen-animbar-gap, 16px);
  align-items: center;
  padding: var(--polygen-animbar-padding-top, 12px)
    var(--polygen-animbar-padding-x, 16px)
    var(--polygen-animbar-padding-bottom, 8px);
  background: var(--polygen-animbar-bg, var(--bg-card, #fff));
  border-top: var(
    --polygen-animbar-border-top,
    1px solid var(--border-color, #e2e8f0)
  );
}

.animation-main-controls {
  display: flex;
  flex: 1;
  gap: var(--polygen-anim-main-gap, 12px);
  align-items: center;
  min-width: 0;
}

.animation-play-btn {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: var(--polygen-anim-play-btn-size, 44px);
  height: var(--polygen-anim-play-btn-size, 44px);
  cursor: pointer;
  background: var(--polygen-anim-play-btn-bg, var(--bg-hover, #f1f5f9));
  border: var(
    --polygen-anim-play-btn-border,
    1px solid var(--border-color, #e2e8f0)
  );
  border-radius: 50%;
  transition: all var(--transition-normal, 0.2s ease);
}

.animation-play-btn:hover:not(.disabled) {
  background: var(--polygen-anim-play-btn-hover-bg, var(--bg-active, #e2e8f0));
}

.animation-play-btn.disabled {
  cursor: not-allowed;
  opacity: var(--polygen-anim-play-btn-disabled-opacity, 0.5);
}

.animation-play-btn .svg-inline--fa {
  font-size: var(--polygen-anim-play-icon-size, 24px);
  color: var(--polygen-anim-play-icon-color, var(--text-secondary, #64748b));
}

.animation-select-wrapper {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  width: var(--polygen-anim-select-width, 220px);
  min-width: 160px;
  max-width: 100%;
  margin-left: auto;
}

.animation-select {
  width: 100%;
}

.animation-select :deep(.el-input__wrapper) {
  background: var(--polygen-anim-select-bg, var(--bg-hover, #f8fafc));
  border: var(
    --polygen-anim-select-border,
    1px solid var(--border-color, #e2e8f0)
  );
  border-radius: var(--polygen-anim-select-radius, var(--radius-md, 12px));
  box-shadow: none;
}

.animation-select :deep(.el-input__inner) {
  color: var(--polygen-anim-select-text-color, var(--text-primary, #1e293b));
}

.animation-progress-wrapper {
  flex: 1;
  min-width: var(--polygen-anim-progress-min-width, 120px);
}

.animation-progress-slider {
  width: 100%;
}

.animation-progress-slider :deep(.el-slider__runway) {
  margin: 0;
  background: var(--polygen-anim-progress-track-bg, var(--bg-active, #e2e8f0));
}

.animation-progress-slider :deep(.el-slider__bar) {
  background: var(
    --polygen-anim-progress-fill-bg,
    var(--primary-color, #00baff)
  );
}

.animation-progress-slider :deep(.el-slider__button) {
  width: var(--polygen-anim-progress-thumb-size, 14px);
  height: var(--polygen-anim-progress-thumb-size, 14px);
  border: var(
    --polygen-anim-progress-thumb-border,
    2px solid var(--primary-color, #00baff)
  );
}

.animation-time {
  flex-shrink: 0;
  font-size: var(--polygen-anim-time-size, 14px);
  font-weight: var(--polygen-anim-time-weight, 500);
  color: var(--polygen-anim-time-color, var(--text-secondary, #64748b));
  white-space: nowrap;
}

@media (width <= 860px) {
  .animation-bar {
    flex-wrap: wrap;
    gap: 10px;
  }

  .animation-main-controls {
    width: 100%;
  }

  .animation-select-wrapper {
    width: 100%;
    min-width: 0;
    margin-left: 0;
  }
}
</style>
