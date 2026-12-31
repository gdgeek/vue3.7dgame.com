import pako from "pako";

const prefix = "draft-zlib-v1:";

// Small histories retain their original JSON format. Compress long, repetitive
// Blockly histories as one stream, without losing earlier versions.
export function encodeScriptDraft(raw: string): string {
  if (raw.length < 65536) return raw;
  const data = pako.deflate(raw, { level: 3 });
  let binary = "";
  for (let i = 0; i < data.length; i += 8192) {
    binary += String.fromCharCode(...data.subarray(i, i + 8192));
  }
  const encoded = prefix + btoa(binary);
  return encoded.length < raw.length ? encoded : raw;
}

export function decodeScriptDraft(raw: string): string {
  if (!raw.startsWith(prefix)) return raw;
  const binary = atob(raw.slice(prefix.length));
  const data = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return pako.inflate(data, { to: "string" });
}
