// Exercise the production material hooks on a real WebGL2 context.
import { chromium } from "playwright";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const root = fileURLToPath(new URL("../../", import.meta.url));
const server = await createServer({
  root,
  logLevel: "error",
  server: { host: "127.0.0.1", port: 43178, strictPort: false },
  plugins: [
    {
      name: "webxr-tourism-test",
      resolveId(id) {
        if (id === "/tourism-probe.js") return id;
      },
      load(id) {
        if (id === "/tourism-probe.js")
          return 'import * as T from "three";export { T }; export { Effects } from "/src/webxr/effects.ts"; export {configureSurface} from "/src/webxr/media.ts";export {Visuals} from "/src/webxr/visuals.ts";';
      },
    },
  ],
});
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || undefined,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({ serviceWorkers: "block" });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url === origin)
      return route.fulfill({
        contentType: "text/html",
        body: '<link rel="icon" href="data:,">',
      });
    return url.startsWith(origin) ? route.continue() : route.abort();
  });
  await page.goto(origin);
  const samples = await page.evaluate(async () => {
    const { T, configureSurface, Visuals, Effects } = await import(
      "/tourism-probe.js"
    );
    const renderer = new T.WebGLRenderer({
      alpha: true,
      preserveDrawingBuffer: true,
    });
    renderer.setSize(64, 64);
    const gl = renderer.getContext();
    const scene = new T.Scene();
    scene.background = new T.Color(0x00ff00);
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    camera.position.z = 2;
    function read(x, y) {
      renderer.render(scene, camera);
      const pixel = new Uint8Array(4);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return Array.from(pixel.slice(0, 3));
    }
    // Linear filtering must not pull the surrounding blue into any edge,
    // even when only one source texel survives the crop.
    function border(width) {
      const source = document.createElement("canvas");
      source.width = source.height = 16;
      const context = source.getContext("2d");
      context.fillStyle = "blue";
      context.fillRect(0, 0, 16, 16);
      context.fillStyle = "red";
      context.fillRect(4, 4, width, width);
      const texture = new T.CanvasTexture(source);
      texture.generateMipmaps = false;
      texture.minFilter = T.LinearFilter;
      const panel = new T.Mesh(
        new T.PlaneGeometry(2, 2),
        new T.MeshBasicMaterial({ map: texture })
      );
      const uvRect = {
        x: 4 / 16,
        y: 1 - (4 + width) / 16,
        width: width / 16,
        height: width / 16,
      };
      configureSurface(panel, { uvRect }, true);
      scene.add(panel);
      const corners = [read(0, 0), read(63, 0), read(0, 63), read(63, 63)];
      scene.remove(panel);
      panel.material.dispose();
      panel.geometry.dispose();
      texture.dispose();
      return corners;
    }
    const corners = [...border(8), ...border(1)];
    const canvas = document.createElement("canvas");
    canvas.width = 4;
    canvas.height = 4;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "blue";
    ctx.fillRect(0, 2, 4, 2);
    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, 2, 2);
    ctx.fillStyle = "red";
    ctx.fillRect(2, 0, 2, 2);
    const map = new T.CanvasTexture(canvas);
    map.colorSpace = T.SRGBColorSpace;
    map.magFilter = T.NearestFilter;
    map.minFilter = T.NearestFilter;
    const mesh = new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.MeshBasicMaterial({ map, transparent: true })
    );
    scene.add(mesh);
    const toggle = configureSurface(
      mesh,
      { uvRect: { x: 0, y: 0.5, width: 1, height: 0.5 } },
      true
    );
    const before = read(12, 10);
    toggle(true);
    const keyed = read(12, 10),
      colored = read(52, 10);
    toggle(false);
    const restored = read(12, 10);
    const effects = new Visuals(),
      node = { object: mesh };
    effects.visibility(node, false, [null, false, 1, "dissolve", 4, 0], () => {
      mesh.visible = false;
    });
    effects.update(0.5);
    const left = read(12, 30),
      right = read(52, 30);
    effects.visibility(node, true, [null, true, 1, "fade"], () => {});
    effects.update(0.5);
    const faded = read(52, 30);
    effects.update(0.5);
    effects.glow(node, true, "#00ffff", 100);
    const glow = read(12, 10);
    effects.glow(node, false);
    const base = read(12, 10);
    effects.dispose();
    // Exercise an actual video decoder, including Three's sRGB video path,
    // with a short silent, locally recorded control pattern.
    canvas.width = canvas.height = 64;
    const stream = canvas.captureStream(12);
    const recorder = new MediaRecorder(stream, {
      mimeType: "video/webm;codecs=vp8",
    });
    const chunks = [];
    recorder.ondataavailable = (event) => chunks.push(event.data);
    const recorded = new Promise((resolve) => {
      recorder.onstop = resolve;
    });
    recorder.start();
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = "blue";
      ctx.fillRect(0, 32, 64, 32);
      ctx.fillStyle = "black";
      ctx.fillRect(0, 0, 32, 32);
      ctx.fillStyle = "red";
      ctx.fillRect(32, 0, 32, 32);
      await new Promise((resolve) => setTimeout(resolve, 85));
    }
    recorder.stop();
    await recorded;
    stream.getTracks().forEach((track) => track.stop());
    const media = document.createElement("video");
    media.muted = true;
    media.src = URL.createObjectURL(new Blob(chunks, { type: "video/webm" }));
    const videoTexture = new T.VideoTexture(media);
    videoTexture.colorSpace = T.SRGBColorSpace;
    mesh.material.map = videoTexture;
    mesh.material.needsUpdate = true;
    const target = {
      ...node,
      index: "room",
      uuid: "screen",
      media,
      setBlackKey: toggle,
      setTimeGate: toggle.gate,
      cues: [{ start: 0, end: 10, text: "视频测试" }],
    };
    const events = [];
    let caption = false;
    const player = new Effects(
      () => target,
      (m) => {
        throw Error(m);
      },
      {
        ended: (_index, uuid) => events.push(uuid),
        display: (rows) => {
          if (rows[0]?.text === "视频测试") caption = true;
        },
      }
    );
    const ref = { index: "room", uuid: "screen" };
    const command = (op, arg) => player.command({ op, args: [ref, arg] });
    const wait = (event) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(Error("video " + event + " timeout")),
          10000
        );
        media.addEventListener(
          event,
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
      });
    // The playing event can precede the first texture upload.
    const frame = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("no video frame")), 10000);
      media.requestVideoFrameCallback(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    const playing = wait("playing");
    command("video.play", "show");
    // Register after the player so test cleanup cannot remove its listener
    // during Chrome's microtask checkpoint between event callbacks.
    const finished = wait("ended");
    await Promise.all([playing, frame]);
    videoTexture.needsUpdate = true;
    player.update(0.01);
    const time = media.currentTime;
    // The discarded half is blue. Inspect the first raster row on both
    // sides of the black/red boundary, not just the interior of the video.
    const edgeBefore = [read(12, 0), read(52, 0)];
    command("point.play_particle", "videoKeyOn");
    const edgeKeyed = [read(12, 0), read(52, 0)];
    const clearPixel = read(12, 10),
      opaquePixel = read(52, 10);
    command("point.play_particle", "videoKeyOff");
    const blackPixel = read(12, 10);
    const edgeRestored = [read(12, 0), read(52, 0)];
    const continuous =
      media.currentTime >= time && mesh.material.map === videoTexture;
    command("point.play_particle", "timeGateOn");
    const gateOpen = [read(2, 2), read(43, 30), read(62, 32)];
    await finished;
    const gateEnded = read(2, 2);
    command("point.play_particle", "timeGateOff");
    const gateOff = read(2, 2);
    player.dispose();
    URL.revokeObjectURL(media.src);
    videoTexture.dispose();
    map.dispose();
    renderer.dispose();
    const video = {
      gateOpen,
      gateEnded,
      gateOff,
      edgeBefore,
      edgeKeyed,
      edgeRestored,
      events,
      caption,
      clearPixel,
      opaquePixel,
      blackPixel,
      continuous,
    };
    return {
      video,
      corners,
      before,
      keyed,
      colored,
      restored,
      left,
      right,
      faded,
      glow,
      base,
    };
  });
  console.log(JSON.stringify(samples));
  assert.deepEqual(errors, []);
  const black = [0, 0, 0],
    green = [0, 255, 0],
    red = [255, 0, 0];
  assert.deepEqual(samples.video.gateOpen[0], green);
  assert(samples.video.gateOpen[1][0] > 240);
  assert(samples.video.gateOpen[2][2] > 135);
  assert.deepEqual(samples.video.gateEnded, green);
  assert(Math.max(...samples.video.gateOff) < 12);
  assert.deepEqual(samples.video.events, ["video-ended:screen"]);
  assert(samples.video.caption && samples.video.continuous);
  assert(
    samples.video.clearPixel[1] > 240 && samples.video.opaquePixel[0] > 240
  );
  assert(Math.max(...samples.video.blackPixel) < 12);
  for (const [left, right] of [
    samples.video.edgeBefore,
    samples.video.edgeKeyed,
    samples.video.edgeRestored,
  ]) {
    assert(left[2] < 12 && right[2] < 12, "blue leaked across video crop");
    assert(right[0] > 240);
  }
  assert(Math.max(...samples.video.edgeBefore[0]) < 12);
  assert(samples.video.edgeKeyed[0][1] > 240);
  assert(Math.max(...samples.video.edgeRestored[0]) < 12);
  for (const corner of samples.corners) assert.deepEqual(corner, red);
  assert.deepEqual(samples.before, black);
  assert.deepEqual(samples.keyed, green);
  assert.deepEqual(samples.colored, red);
  assert.deepEqual(samples.restored, black);
  assert.deepEqual(samples.left, green);
  assert.deepEqual(samples.right, red);
  assert(samples.faded[0] > 0 && samples.faded[1] > 0);
  assert(samples.glow[1] > 0);
  assert.deepEqual(samples.base, black);
} finally {
  await browser?.close();
  await server.close();
}
