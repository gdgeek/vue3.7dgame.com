// Browser-test adapter. Three.js still handles frames, ray casting and session teardown.
export function installMockSession() {
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const pose = { transform: { matrix: [...identity] } };
  const view = {
    transform: { matrix: identity },
    projectionMatrix: [
      1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1.00002, -1, 0, 0, -0.02, 0,
    ],
  };
  const inputSource = {
    targetRaySpace: {},
    targetRayMode: "tracked-pointer",
    handedness: "right",
  };
  WebGL2RenderingContext.prototype.makeXRCompatible = async () => {};
  window.XRWebGLLayer = class {
    framebuffer = null;
    framebufferWidth = 640;
    framebufferHeight = 640;
    getViewport() {
      return { x: 0, y: 0, width: 640, height: 640 };
    }
  };
  class Session extends EventTarget {
    renderState = {};
    visibilityState = "visible";
    frames = 0;
    frame = {
      session: this,
      getViewerPose: () => ({ views: [view] }),
      getPose: () => pose,
    };
    requestAnimationFrame(callback) {
      return window.requestAnimationFrame((t) => {
        if (++this.frames === 1)
          this.dispatchEvent(
            Object.assign(new Event("inputsourceschange"), {
              added: [inputSource],
              removed: [],
            })
          );
        callback(t, this.frame);
      });
    }
    cancelAnimationFrame(id) {
      window.cancelAnimationFrame(id);
    }
    updateRenderState(state) {
      Object.assign(this.renderState, state);
    }
    async requestReferenceSpace(space) {
      if (space !== "local") throw Error("Unexpected reference space");
      return {};
    }
    move(x, y = 0, z = 0) {
      pose.transform.matrix.splice(12, 3, x, y, z);
    }
    button(held) {
      this.dispatchEvent(
        Object.assign(new Event(held ? "selectstart" : "selectend"), {
          inputSource,
          frame: this.frame,
        })
      );
    }
    select() {
      this.button(true);
      this.button(false);
    }
    async end() {
      this.dispatchEvent(new Event("end"));
      window.sampleSession = null;
    }
  }
  Object.defineProperty(navigator, "xr", {
    configurable: true,
    value: {
      isSessionSupported: async () => true,
      requestSession: async (mode) => {
        if (!navigator.userActivation.isActive)
          throw Error("User gesture required");
        const s = new Session();
        s.environmentBlendMode =
          mode === "immersive-ar" ? "alpha-blend" : "opaque";
        s.mode = mode;
        window.sampleSession = s;
        return s;
      },
    },
  });
}
