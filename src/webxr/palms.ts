import * as T from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

// A held copy must not move the scripted node, its colliders or its children.
export function createPalms(
  renderer: T.WebGLRenderer,
  camera: T.Camera,
  scene: T.Scene
) {
  const displays = new Map<string, T.Group>();
  const sources = [0, 1].map((i) => {
    const grip = renderer.xr.getControllerGrip(i);
    const hand = renderer.xr.getHand(i);
    let side = "";
    grip.addEventListener("connected", (e) => {
      side = e.data.handedness;
    });
    grip.addEventListener("disconnected", () => {
      side = "";
    });
    scene.add(hand, grip);
    return { grip, hand, side: () => side };
  });
  function set(side: string, source?: T.Object3D) {
    displays.get(side)?.removeFromParent();
    displays.delete(side);
    if (!source) return;
    const model = clone(source);
    model.traverse((o) => {
      o.raycast = () => {};
    });
    const decorations: T.Object3D[] = [];
    model.traverse((o) => {
      if (o.userData.xrDecoration) decorations.push(o);
    });
    decorations.forEach((o) => o.removeFromParent());
    model.visible = true;
    model.position.set(0, 0, 0);
    const box = new T.Box3().setFromObject(model);
    const size = box.getSize(new T.Vector3());
    const scale = 0.2 / Math.max(0.001, size.x, size.y, size.z);
    model.scale.multiplyScalar(scale);
    model.position.copy(box.getCenter(new T.Vector3())).multiplyScalar(-scale);
    const group = new T.Group();
    group.add(model);
    displays.set(side, group);
  }
  function update() {
    for (const [side, display] of displays) {
      if (!renderer.xr.isPresenting) {
        if (display.parent !== camera) camera.add(display);
        display.position.set(side === "left" ? -0.21 : 0.21, -0.12, -0.74);
        display.visible = true;
      } else {
        const input = sources.find((s) => s.side() === side);
        const wrist = input?.hand.joints.wrist;
        const anchor = wrist?.visible ? wrist : input?.grip;
        display.visible = !!anchor?.visible;
        if (anchor && display.parent !== anchor) anchor.add(display);
        display.position.set(0, 0.13, -0.06);
      }
    }
  }
  return {
    set,
    update,
    dispose() {
      for (const display of displays.values()) display.removeFromParent();
      displays.clear();
    },
  };
}
