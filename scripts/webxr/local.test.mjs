import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  buildCatalog,
  buildSnapshotCatalog,
  localMiddleware,
} from "./local.mjs";

const digest = (value) => createHash("md5").update(value).digest("hex");
function request(catalog, route, headers = {}, method = "GET") {
  const result = { headers: {} };
  const response = {
    setHeader(name, value) {
      result.headers[name] = value;
    },
    writeHead(status, extra) {
      Object.assign(result.headers, extra);
      result.status = status;
      return this;
    },
    end(body) {
      result.body = body;
    },
  };
  localMiddleware(catalog)(
    {
      method,
      url: route.startsWith("/") ? route : "/__webxr_local/" + route,
      headers: {
        host: "127.0.0.1:43182",
        "sec-fetch-site": "same-origin",
        "x-webxr-local": "1",
        ...headers,
      },
    },
    response,
    () => assert.fail("Local API must not fall through to Vite")
  );
  return result;
}

test("catalog exposes only projected scene fields and referenced, checksum-matched local assets", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "local-webxr-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const resources = join(dir, "resources");
  const nested = join(resources, "nested");
  const outside = join(dir, "outside");
  await mkdir(nested, { recursive: true });
  await mkdir(outside);
  await writeFile(join(outside, "other.png"), "other");
  await symlink(outside, join(resources, "linked"), "dir");
  await symlink(join(outside, "other.png"), join(resources, "link.png"));
  await writeFile(join(nested, "picture.JFIF"), "image");
  await writeFile(join(nested, "sound.MP3"), "sound");
  await writeFile(join(resources, "unreferenced.glb"), "unused");
  await writeFile(join(dir, "unrelated.json"), "invalid");
  await writeFile(join(nested, "scene.json"), "invalid");
  const asset = (id, bytes) => ({
    id,
    type: "picture",
    info: '{"size":{"x":5}}',
    file: { md5: digest(bytes).toUpperCase(), url: "private-url" },
  });
  const scene = {
    verse: {
      id: 42,
      name: "Two",
      author_id: 123,
      data: { children: { modules: [] }, src: "private-url" },
      verseCode: { lua: "print(42)", js: "private-js" },
    },
    metas: [
      {
        id: 8,
        title: "Meta",
        metaCode: { lua: "print(8)", blockly: "private-blockly" },
        resources: [{ file: { url: "private-url" } }],
      },
    ],
    resources: [
      asset(1, "image"),
      asset(2, "sound"),
      asset(3, "other"),
      { id: 4, file: { md5: "invalid" } },
    ],
  };
  await writeFile(join(dir, "2_scene_pretty.json"), JSON.stringify(scene));
  await writeFile(
    join(dir, "10_scene_pretty.json"),
    JSON.stringify({ verse: { name: "Ten" }, metas: [] })
  );
  await symlink(join(dir, "2_scene_pretty.json"), join(dir, "scene.json"));
  const catalog = await buildCatalog(dir, resources);
  assert.deepEqual(JSON.parse(request(catalog, "list").body), [
    { id: 1, name: "Two", total: 4, missing: ["3", "4"] },
    { id: 2, name: "Ten", total: 0, missing: [] },
  ]);
  const response = request(catalog, "scene/1");
  assert.equal(response.headers["Cache-Control"], "no-store");
  assert.doesNotMatch(response.body, /private-|author_id/);
  const projected = JSON.parse(response.body);
  assert.deepEqual(projected.verse.verseCode, { lua: "print(42)" });
  assert.deepEqual(projected.metas[0].metaCode, { lua: "print(8)" });
  assert.equal(projected.resources[0].info.size.x, 5);
  await writeFile(join(nested, "picture.JFIF"), "different bytes");
  for (const [value, type] of [
    ["image", "image/jpeg"],
    ["sound", "audio/mpeg"],
  ]) {
    const assetResponse = request(catalog, "asset/" + digest(value));
    assert.equal(assetResponse.headers["Content-Type"], type);
    assert.equal(assetResponse.headers["Cache-Control"], "no-store");
    assert.equal(assetResponse.body.toString(), value);
  }
  for (const path of [
    "scene/3",
    "scene/0",
    "asset/" + digest("other"),
    "asset/" + digest("unused"),
    "asset/../outside/other.png",
  ]) {
    assert.equal(request(catalog, path).status, 404);
  }
});

test("only same-origin local GETs with the opt-in header can access the catalog", () => {
  const catalog = { list: [], scenes: [], assets: new Map() };
  for (const headers of [
    { host: "remote.example:43182" },
    { "x-webxr-local": undefined },
    { "sec-fetch-site": undefined },
    { "sec-fetch-site": "same-site" },
    { origin: "https://remote.example" },
    { origin: "null" },
  ]) {
    const denied = request(catalog, "list", headers);
    assert.equal(denied.status, 403);
    assert.equal(denied.headers["Access-Control-Allow-Origin"], undefined);
  }
  for (const method of ["POST", "OPTIONS", "PUT"])
    assert.equal(request(catalog, "list", {}, method).status, 403);
  assert.equal(
    request(catalog, "list", {
      "sec-fetch-site": undefined,
      origin: "http://127.0.0.1:43182",
    }).status,
    200
  );
  assert.equal(request(catalog, "list").status, 200);
});

test("local exports preserve Blockly fallback only when Lua is absent", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "local-blockly-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const blockly = JSON.stringify({
    blocks: { blocks: [{ type: "init_trigger" }] },
  });
  await writeFile(
    join(dir, "scene.json"),
    JSON.stringify({
      verse: { verseCode: { blockly } },
      metas: [{ metaCode: { blockly, js: "private-js" } }],
    })
  );
  const { scenes } = await buildCatalog(dir, dir);
  assert.deepEqual(scenes[0].verse.verseCode, {
    lua: "",
    blockly: JSON.parse(blockly),
  });
  assert.deepEqual(scenes[0].metas[0].metaCode, scenes[0].verse.verseCode);
});

test("optional Unity School directory exposes only referenced allowlisted meshes", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "local-schools-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const schools = join(dir, "School");
  await mkdir(schools);
  for (const key of ["kaifu", "lunan", "other"])
    await writeFile(join(schools, key + ".glb"), key);
  await symlink(join(schools, "other.glb"), join(schools, "xinglin.glb"));
  const entities = ["KaiFu", "other", "xinglin", "../other"].map((index) => ({
    type: "Phototype",
    parameters: {
      data: JSON.stringify({ type: "particle", context: { index } }),
    },
  }));
  await writeFile(
    join(dir, "scene.json"),
    JSON.stringify({
      verse: {},
      metas: [
        { data: { children: { entities: [{ children: { entities } }] } } },
      ],
    })
  );
  const catalog = await buildCatalog(dir, dir, schools);
  assert.deepEqual(JSON.parse(request(catalog, "scene/1").body).schools, [
    "kaifu",
  ]);
  assert.equal(request(catalog, "school/kaifu").body.toString(), "kaifu");
  for (const key of ["lunan", "other", "xinglin", "../other"])
    assert.equal(request(catalog, "school/" + key).status, 404);
  assert.equal(
    request(catalog, "school/kaifu", { "x-webxr-local": undefined }).status,
    403
  );
  assert.equal(
    request(await buildCatalog(dir, dir), "school/kaifu").status,
    404
  );
});

test("snapshot mode limits scene IDs, scripts and cache bytes to the requested selection", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "local-snapshot-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const input = join(dir, "scenes.ndjson");
  const scene = {
    kind: "verse",
    id: 304,
    name: "demo",
    data: {
      children: {
        modules: [{ type: "Module", parameters: { uuid: "i", meta_id: 2 } }],
      },
    },
  };
  const meta = {
    kind: "meta",
    id: 2,
    uuid: "m",
    data: {
      children: {
        entities: [{ type: "Polygen", parameters: { uuid: "p", resource: 4 } }],
      },
    },
    workspace: { blocks: { blocks: [{ type: "init_trigger" }] } },
  };
  const file = {
    md5: digest("model"),
    type: "model/gltf-binary",
    url: "https://data.7dgame.com/private-file.glb",
  };
  const records = [
    scene,
    { ...scene, id: 1, name: "private-title" },
    meta,
    { kind: "vm", verse: 304, meta: 2 },
    { kind: "mr", meta: 2, resource: 4 },
    { kind: "resource", id: 4, type: "polygen", file },
  ];
  await writeFile(input, records.map((r) => JSON.stringify(r)).join("\n"));
  await writeFile(join(dir, file.md5), "model");
  await writeFile(join(dir, digest("private")), "private");
  await assert.rejects(buildSnapshotCatalog(input, dir, "*"));
  const catalog = await buildSnapshotCatalog(input, dir, "304,304");
  assert.deepEqual(JSON.parse(request(catalog, "list").body), [
    { id: 304, name: "demo", total: 1, missing: [] },
  ]);
  const response = request(catalog, "scene/304");
  assert.doesNotMatch(response.body, /private-/);
  assert.deepEqual(
    JSON.parse(response.body).metas[0].metaCode.blockly,
    meta.workspace
  );
  assert.equal(request(catalog, "scene/1").status, 404);
  assert.equal(request(catalog, "asset/" + digest("private")).status, 404);
  assert.equal(request(catalog, "asset/" + file.md5).body.toString(), "model");
});

test("Unity Resources opt-in serves only needed effect files, not sibling directories or links", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "local-effects-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const resources = join(root, "Resources"),
    particles = join(resources, "Particle"),
    textures = join(particles, "Textures");
  const school = join(particles, "School");
  for (const dir of [textures, school]) await mkdir(dir, { recursive: true });
  await writeFile(join(textures, "Circle_17.png"), "wave");
  await writeFile(join(textures, "Glow_9.png"), "glow");
  await writeFile(join(school, "kaifu.glb"), "school");
  await mkdir(join(root, "outside"));
  await writeFile(join(root, "outside", "in.MP3"), "external");
  await mkdir(join(resources, "Mesh/candy"), { recursive: true });
  await symlink(
    join(root, "outside"),
    join(resources, "Mesh/candy/sound"),
    "dir"
  );
  const entities = [
    { type: "particle", context: { index: "wave" } },
    { type: "particle", context: { index: "kaifu" } },
    { type: "candy", context: {} },
  ].map((data) => ({ type: "Phototype", parameters: { data } }));
  await writeFile(
    join(root, "scene.json"),
    JSON.stringify({ verse: {}, metas: [{ data: { children: { entities } } }] })
  );
  const narrow = await buildCatalog(root, school, school);
  assert.equal(request(narrow, "school/Circle_17.png").status, 404);
  const wide = await buildCatalog(root, school, undefined, resources);
  assert.deepEqual(JSON.parse(request(wide, "scene/1").body).schools, [
    "Circle_17.png",
    "kaifu",
  ]);
  assert.equal(
    request(wide, "school/Circle_17.png").headers["Content-Type"],
    "image/png"
  );
  assert.equal(request(wide, "school/kaifu").body.toString(), "school");
  for (const key of ["candy-in", "Glow_9.png", "../textures/Circle_17.png"])
    assert.equal(request(wide, "school/" + key).status, 404);
});

test("only the bundled same-origin voice worker may omit the local scene header", () => {
  const catalog = {
    list: [],
    scenes: [],
    assets: new Map(),
    voiceModel: Buffer.from("model"),
  };
  const path = "/webxr-voice/vosk-model-small-cn-0.22.tar.gz";
  const headers = { "x-webxr-local": undefined };
  const model = request(catalog, path, headers);
  assert.equal(model.status, 200);
  assert.equal(model.body.toString(), "model");
  assert.equal(model.headers["Content-Type"], "application/gzip");
  assert.equal(request(catalog, "list", headers).status, 403);
  assert.equal(
    request(catalog, path, { ...headers, "sec-fetch-site": "cross-site" })
      .status,
    403
  );
  assert.equal(
    request(catalog, path, { ...headers, origin: "https://untrusted.invalid" })
      .status,
    403
  );
  assert.equal(request(catalog, path, headers, "POST").status, 403);
});
