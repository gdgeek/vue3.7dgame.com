import assert from "node:assert/strict";
import expected from "../../test/fixtures/webxr/motion-trace.json" with { type: "json" };

// Same camera, render resolution and drags as the locked Unity WebGL probe.
export const paths = [
  [56, 43, 0.152],
  [49, -2, 0.597],
  [-2, 49, -0.597],
  [49, -5, 0.632],
];

// Check the rendered position after release independently from the Lua events.
export async function blueCenter(canvas) {
  const image = (await canvas.screenshot()).toString("base64");
  return canvas.evaluate(async (_, src) => {
    const img = new Image();
    img.src = "data:image/png;base64," + src;
    await img.decode();
    const raster = document.createElement("canvas");
    raster.width = img.width;
    raster.height = img.height;
    const ctx = raster.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, img.width, img.height);
    let x = 0,
      n = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (
        data[i + 2] > 155 &&
        data[i + 2] - data[i + 1] > 60 &&
        data[i] < 100
      ) {
        x += (i / 4) % img.width;
        n++;
      }
    }
    return n ? x / n - img.width / 2 : null;
  }, image);
}

export async function verifyMotion(page, origin) {
  const canvas = page.locator("canvas");
  const logs = page.locator("aside p");
  for (const xr of [false, true]) {
    await page.goto(origin + "test/fixtures/webxr/index.html?motion");
    await page.addStyleTag({
      content:
        ".viewport {width:640px;height:360px} .viewport aside {position:fixed;top:150px;right:14px;pointer-events:none;width:210px}",
    });
    await page.getByRole("button", { name: /运行日志/ }).click();
    await page.getByText("MOVE_ENABLED", { exact: true }).waitFor();
    const box = await canvas.boundingBox();
    assert.equal(box.width, 640);
    assert.equal(box.height, 360);
    if (xr) {
      await page.getByRole("button", { name: "进入 VR" }).click();
      await page.waitForFunction(() => window.sampleSession?.frames >= 3);
    }
    const centers = [];
    for (const [i, [a, b, dx]] of paths.entries()) {
      if (!xr) {
        await page.mouse.move(box.x + 320 + a, box.y + 180);
        await page.mouse.down();
        await page.mouse.move(box.x + 320 + b, box.y + 180, {
          steps: Math.ceil(Math.abs(a - b) / 6),
        });
        await page.mouse.up();
      } else {
        await page.evaluate(
          async ({ dx, start }) => {
            const session = window.sampleSession;
            const tick = () =>
              new Promise((resolve) => session.requestAnimationFrame(resolve));
            session.move(start);
            await tick();
            session.button(true);
            session.move(start + dx);
            await tick();
            await tick();
            session.button(false);
          },
          { dx, start: i === 2 ? -0.65 + 0.597 : -0.65 }
        );
      }
      await logs.nth(i + 2).waitFor();
      assert.deepEqual(
        (await logs.allTextContents()).reverse(),
        expected.slice(0, i + 3)
      );
      if (!xr) {
        const x = await blueCenter(canvas);
        const goal = [56, 5, 56, 2][i];
        assert(
          x !== null && Math.abs(x - goal) < 2,
          "Expected blue panel at x offset " + goal + ", got " + x
        );
        centers.push(x.toFixed(1));
      }
    }
    if (xr) await page.getByRole("button", { name: "退出沉浸模式" }).click();
    assert.deepEqual((await logs.allTextContents()).reverse(), expected);
    console.log(
      "Motion",
      xr ? "simulated XR controller" : "mouse",
      expected,
      centers
    );
  }
}
