import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import path from "node:path";

export async function stageCosArtifacts(runtimeRoot, active, output) {
  assert.match(active.runtimeReleaseId, /^[a-f0-9]{24}$/);
  assert.match(active.buildId, /^sha256:[a-f0-9]{64}$/);
  const release = path.join(runtimeRoot, "releases", active.runtimeReleaseId);
  const destination = path.resolve(output);
  const parent = path.dirname(destination);
  await mkdir(parent, { recursive: true });
  const temporary = await mkdtemp(path.join(parent, ".webgl-cos-"));
  try {
    const build = path.join(
      temporary,
      "webgl-preview",
      "builds",
      active.buildId.slice("sha256:".length),
      "Build"
    );
    await mkdir(build, { recursive: true });
    for (const name of ["public.data.gz", "public.wasm.gz"]) {
      await copyFile(path.join(release, "Build", name), path.join(build, name));
    }
    // Publish both files together so the upload step sees the complete build.
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
