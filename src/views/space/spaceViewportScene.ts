import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { getConfiguredGLTFLoader } from "@/lib/three/loaders";
import type { SlamAnchor, SpacePoint } from "@/api/v1/experience-space";
import {
  previewAnchor,
  previewPosition,
  previewRotation,
  unityPosition,
  unityRotation,
} from "./spaceCoordinates";

export type SpatialFields = Pick<SpacePoint, "placement" | "exit">;
export type Tool = "move" | "turn" | "center" | "size";
export type ModelState = "loading" | "error" | "ready" | "none";

function release(root: THREE.Object3D) {
  root.traverse((obj) => {
    if (
      !(
        obj instanceof THREE.Mesh ||
        obj instanceof THREE.Line ||
        obj instanceof THREE.Points ||
        obj instanceof THREE.Sprite
      )
    )
      return;
    if (!(obj instanceof THREE.Sprite)) obj.geometry.dispose();
    const materials = Array.isArray(obj.material)
      ? obj.material
      : [obj.material];
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) value.dispose();
      }
      material.dispose();
    }
  });
  root.removeFromParent();
}

function pin(anchor: SlamAnchor) {
  const label = document.createElement("canvas");
  label.width = label.height = 96;
  const ctx = label.getContext("2d")!;
  ctx.fillStyle = "#b85c12";
  ctx.beginPath();
  ctx.arc(48, 48, 43, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.font = "bold 52px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(anchor.pointId, 48, 49);
  const map = new THREE.CanvasTexture(label);
  map.colorSpace = THREE.SRGBColorSpace;
  const marker = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map,
      depthTest: false,
      depthWrite: false,
      sizeAttenuation: false,
    })
  );
  marker.name = anchor.pointId;
  marker.scale.setScalar(0.062);
  marker.position.copy(previewPosition(anchor.position));
  marker.center.set(0.5, -0.18);
  marker.renderOrder = 10;
  return marker;
}

export function createSpaceViewport(
  host: HTMLDivElement,
  onChange: (value: SpatialFields) => void,
  onSelect: (id: string) => void,
  onLoad: (value: ModelState) => void
) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const canvas = renderer.domElement;
  host.appendChild(canvas);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 1, 0.015, 1500);
  const transform = new TransformControls(camera, canvas);
  transform.setSize(0.8);
  const orbit = new OrbitControls(camera, canvas);
  orbit.minDistance = 0.2;
  const frame = new THREE.Group();
  const marker = new THREE.Group();
  const pins = new THREE.Group();
  const grid = new THREE.GridHelper(24, 48, 0x68859b, 0x9cabb7);
  grid.material.opacity = 0.34;
  grid.material.transparent = true;
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(-4, 7, 5);
  scene.add(
    frame,
    pins,
    sun,
    transform,
    new THREE.HemisphereLight(0xffffff, 0xb9c2d1, 1.85)
  );

  // Both translations are anchor-local. Rotating the work must never move its exit box.
  const area = new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshBasicMaterial({
      color: 0x00ab95,
      transparent: true,
      opacity: 0.105,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  area.add(
    new THREE.LineSegments(
      new THREE.EdgesGeometry(area.geometry),
      new THREE.LineBasicMaterial({ color: 0x008879 })
    )
  );
  frame.add(marker, area, grid);
  const diamond = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.27),
    new THREE.MeshStandardMaterial({ color: 0x2079ee, flatShading: true })
  );
  diamond.position.y = 0.34;
  marker.add(
    diamond,
    new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(0, 0.06, 0),
      0.86,
      0x1853cc,
      0.26,
      0.2
    )
  );
  const base = new THREE.Mesh(
    new THREE.RingGeometry(0.3, 0.35, 40),
    new THREE.MeshBasicMaterial({ color: 0x1560dc, side: THREE.DoubleSide })
  );
  base.rotation.x = -Math.PI / 2;
  marker.add(base);

  let model: THREE.Group | undefined;
  let requestId = 0;
  let visible = true;
  let tool: Tool = "move";
  let current: SpatialFields;
  let pointer: THREE.Vector2 | undefined;
  let animation = 0;
  let stopped = false;

  function draw() {
    if (animation || stopped) return;
    animation = requestAnimationFrame(() => {
      animation = 0;
      renderer.render(scene, camera);
    });
  }

  function resize() {
    const width = host.clientWidth,
      height = host.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    draw();
  }

  function frameView(view: "all" | "top" | "point" = "all") {
    const bounds = new THREE.Box3();
    if (view !== "point") {
      if (model?.visible) bounds.expandByObject(model);
      for (const item of pins.children) bounds.expandByPoint(item.position);
    }
    if (frame.visible) {
      bounds.expandByObject(marker);
      if (area.visible) bounds.expandByObject(area);
      bounds.expandByPoint(frame.position);
    }
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const radius = Math.max(sphere.radius, view === "point" ? 1.4 : 2.4);
    const distance =
      (radius * 1.2) /
      (Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) *
        Math.min(1, camera.aspect));
    const direction =
      view === "top"
        ? new THREE.Vector3(0, 1, 0.00001)
        : new THREE.Vector3(-0.7, 0.93, 1.3);
    orbit.target.copy(sphere.center);
    camera.position.copy(direction.setLength(distance)).add(orbit.target);
    camera.far = Math.max(1500, distance * 5);
    camera.updateProjectionMatrix();
    orbit.update();
    draw();
  }

  function update(
    value: SpatialFields,
    anchor: SlamAnchor | null | undefined,
    nextTool: Tool,
    disabled: boolean
  ) {
    if (transform.dragging) {
      transform.enabled = false;
      transform.pointerUp(null);
      pointer = undefined;
    }
    current = value;
    tool = nextTool;
    // null = uncalibrated SLAM; undefined = local image or confirmed voice frame.
    frame.visible = anchor !== null;
    frame.position.copy(previewPosition(anchor?.position ?? [0, 0, 0]));
    frame.quaternion.copy(previewAnchor(anchor?.rotation ?? [0, 0, 0, 1]));
    marker.position.copy(previewPosition(value.placement.position));
    marker.quaternion.copy(previewRotation(value.placement.eulerAngles));
    area.visible = value.exit.type === "leave-area";
    if (value.exit.type === "leave-area") {
      area.position.copy(previewPosition(value.exit.center));
      area.scale.fromArray(value.exit.size);
    }
    const editingArea = tool === "center" || tool === "size";
    transform.enabled =
      !disabled && frame.visible && (!editingArea || area.visible);
    if (transform.enabled) {
      transform.setMode(
        tool === "size" ? "scale" : tool === "turn" ? "rotate" : "translate"
      );
      transform.attach(editingArea ? area : marker);
    } else {
      transform.detach();
    }
    grid.visible = !model?.visible;
    frame.updateMatrixWorld(true);
    draw();
  }

  function updatePins(anchors: SlamAnchor[]) {
    [...pins.children].forEach(release);
    for (const anchor of anchors) pins.add(pin(anchor));
    frameView();
  }

  function toggleModel(show: boolean) {
    visible = show;
    if (model) model.visible = show;
    grid.visible = !model?.visible;
    draw();
  }

  const loader = getConfiguredGLTFLoader();
  async function loadModel(url?: string) {
    const ticket = ++requestId;
    if (model) release(model);
    model = undefined;
    grid.visible = true;
    frameView();
    if (!url) {
      onLoad("none");
      return;
    }
    onLoad("loading");
    try {
      const source = new URL(url, window.location.href);
      if (!["https:", "http:"].includes(source.protocol))
        throw new Error("Invalid model URL");
      const gltf = await loader.loadAsync(source.href);
      if (ticket !== requestId) {
        release(gltf.scene);
        return;
      }
      // The authored map origin belongs to the scanner. Fit the camera only.
      model = gltf.scene;
      scene.add(model);
      toggleModel(visible);
      onLoad("ready");
      frameView();
    } catch {
      if (ticket === requestId) onLoad("error");
    }
  }

  function commit() {
    if (!transform.enabled) return;
    if (tool === "move" || tool === "turn") {
      const placement = { ...current.placement };
      if (tool === "move") placement.position = unityPosition(marker.position);
      else placement.eulerAngles = unityRotation(marker.quaternion);
      onChange({ placement, exit: current.exit });
    } else if (current.exit.type === "leave-area") {
      const exit = { ...current.exit };
      if (tool === "center") exit.center = unityPosition(area.position);
      else
        exit.size = area.scale.toArray().map((n) => Number(n.toFixed(4))) as [
          number,
          number,
          number,
        ];
      onChange({ placement: current.placement, exit });
    }
  }
  const cursor = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  function down(e: PointerEvent) {
    pointer =
      e.button === 0 && !transform.dragging && e.isPrimary
        ? new THREE.Vector2(e.clientX, e.clientY)
        : undefined;
  }
  function up(e: PointerEvent) {
    const start = pointer;
    pointer = undefined;
    if (
      !start ||
      !e.isPrimary ||
      Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4
    )
      return;
    const rect = canvas.getBoundingClientRect();
    cursor.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((e.clientY - rect.top) / rect.height) * 2
    );
    ray.setFromCamera(cursor, camera);
    const selected = ray.intersectObjects(pins.children, false)[0];
    if (selected) {
      onSelect(selected.object.name);
      return;
    }
    if (!transform.enabled || tool !== "move") return;
    const localPlane = new THREE.Plane(
      new THREE.Vector3(0, 1, 0),
      0
    ).applyMatrix4(frame.matrixWorld);
    const hit = model?.visible
      ? ray.intersectObject(model, true)[0]?.point
      : ray.ray.intersectPlane(localPlane, new THREE.Vector3());
    if (!hit) return;
    marker.position.copy(frame.worldToLocal(hit));
    commit();
    draw();
  }
  function cancel() {
    pointer = undefined;
    if (transform.dragging) {
      transform.reset();
      transform.pointerUp(null);
    }
  }
  orbit.addEventListener("change", draw);
  transform.addEventListener("dragging-changed", (e) => {
    orbit.enabled = !e.value;
    pointer = undefined;
  });
  transform.addEventListener("change", draw);
  transform.addEventListener("objectChange", () => {
    if (tool === "size") area.scale.clampScalar(0.01, Number.MAX_VALUE);
  });
  transform.addEventListener("mouseUp", commit);
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", cancel);
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();
  function dispose() {
    stopped = true;
    ++requestId;
    cancelAnimationFrame(animation);
    observer.disconnect();
    canvas.removeEventListener("pointerdown", down);
    canvas.removeEventListener("pointerup", up);
    canvas.removeEventListener("pointercancel", cancel);
    transform.detach();
    transform.removeFromParent();
    transform.dispose();
    orbit.dispose();
    release(scene);
    renderer.dispose();
    canvas.remove();
  }
  return { update, updatePins, toggleModel, loadModel, frameView, dispose };
}
