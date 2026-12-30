import type { ObjectKind } from "./authoring-tools";

type Opening = {
  owner: string;
  kind: ObjectKind;
  id: number;
  check: () => void;
  delays: number;
};

// The only automatic remount window is between opening a newly created
// object and its first ready snapshot. This holds no write permissions.
let opening: Opening | undefined;
export async function waitForNewEditor(
  owner: string,
  kind: ObjectKind,
  id: number,
  check: () => void,
  wait: () => Promise<void>
) {
  const entry = { owner, kind, id, check, delays: 0 };
  opening = entry;
  try {
    await wait();
  } finally {
    if (opening === entry) opening = undefined;
  }
}

export function retryNewEditorConnection(
  owner: string,
  kind: ObjectKind,
  id: number,
  remount: () => void
) {
  const entry = opening;
  if (!entry || entry.owner !== owner || entry.kind !== kind || entry.id !== id)
    return false;
  try {
    entry.check();
  } catch {
    return false;
  }
  // Wait through one late handshake. After 30 s remount once, then
  // allow the replacement the same 30 s to connect.
  if (++entry.delays === 2) remount();
  return entry.delays < 4;
}
