// The Blockly dropdown only needs declared names. Keep the 3D editor's live
// clip validation separate. GLB 2.0 §4.4 puts the JSON chunk before mesh data.
const MAX_JSON_BYTES = 8 * 1024 * 1024;
const HEADER_BYTES = 20;

function jsonSize(header: Uint8Array): number | undefined {
  const view = new DataView(
    header.buffer,
    header.byteOffset,
    header.byteLength
  );
  if (view.getUint32(0, true) !== 0x46546c67) return; // plain .gltf JSON
  const size = view.getUint32(12, true);
  if (
    view.getUint32(4, true) !== 2 ||
    view.getUint32(16, true) !== 0x4e4f534a ||
    !size ||
    size % 4 ||
    size > MAX_JSON_BYTES ||
    HEADER_BYTES + size > view.getUint32(8, true)
  )
    throw new Error("Invalid GLB JSON header");
  return size;
}

async function readJson(
  stream: ReadableStream<Uint8Array>,
  signal: AbortSignal
) {
  const reader = stream.getReader();
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const header = new Uint8Array(HEADER_BYTES);
    let received = 0;
    let remaining: number | undefined;
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let text = "";
    while (remaining !== 0) {
      const { value, done } = await reader.read();
      if (signal.aborted) throw signal.reason;
      if (done) {
        if (received < HEADER_BYTES || remaining !== undefined)
          throw new Error("Truncated glTF metadata");
        break;
      }
      let chunk = value;
      if (received < HEADER_BYTES) {
        const count = Math.min(HEADER_BYTES - received, chunk.byteLength);
        header.set(chunk.subarray(0, count), received);
        received += count;
        if (received < HEADER_BYTES) continue;
        remaining = jsonSize(header);
        if (remaining === undefined)
          text = decoder.decode(header, { stream: true });
        chunk = chunk.subarray(count);
      }
      if (remaining !== undefined) {
        chunk = chunk.subarray(0, remaining);
        remaining -= chunk.byteLength;
      } else if ((received += chunk.byteLength) > MAX_JSON_BYTES) {
        throw new Error("Oversized glTF JSON");
      }
      text += decoder.decode(chunk, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
  }
}

export async function modelAnimationNames(
  file: string,
  signal: AbortSignal
): Promise<string[]> {
  if (signal.aborted) throw signal.reason;
  const url = new URL(file, document.baseURI);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error("Invalid model address");
  if (location.protocol === "https:") url.protocol = "https:";
  const response = await fetch(url.href, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal,
  });
  if (signal.aborted || !response.ok || !response.body) {
    void response.body?.cancel().catch(() => {});
    if (signal.aborted) throw signal.reason;
    throw new Error("Model unavailable");
  }
  const doc: { asset?: { version?: unknown }; animations?: unknown } | null =
    await readJson(response.body, signal);
  if (
    doc?.asset?.version !== "2.0" ||
    (doc.animations !== undefined && !Array.isArray(doc.animations))
  )
    throw new Error("Invalid glTF metadata");
  // Match the fallback used by GLTFLoader.loadAnimation for unnamed clips.
  return (doc.animations ?? []).map(
    (clip: { name?: string }, index: number) => {
      if (
        !clip ||
        typeof clip !== "object" ||
        Array.isArray(clip) ||
        (clip.name !== undefined && typeof clip.name !== "string")
      )
        throw new Error("Invalid animation");
      return clip.name || `animation_${index}`;
    }
  );
}
