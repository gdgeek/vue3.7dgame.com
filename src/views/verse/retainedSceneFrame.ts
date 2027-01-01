import { shallowRef } from "vue";
import { validRevision } from "@/api/v1/write-contract";
import type { VerseData } from "@/api/v1/verse";
import { useIframeMessaging } from "@/composables/useIframeMessaging";
import { createIframeRpc } from "@/utils/iframeRpc";
import authClient from "@/services/auth/authClient";

// Normal DOM reparenting (including KeepAlive's storage container) unloads
// iframe documents. Only use a connected, state-preserving move.
type MoveTarget = HTMLElement & {
  moveBefore?: (child: Node, before: Node | null) => void;
};
export const SCENE_RETENTION_MS = 90_000;
export type RetainedScene = {
  frame: HTMLIFrameElement;
  scope: string;
  session: string;
  documentId: string;
  snapshot: string;
};
type Parked = {
  expires: number;
  scene: RetainedScene;
  release: () => void;
};
let parked: Parked | undefined;

function move(target: MoveTarget, frame: HTMLIFrameElement) {
  if (!target.isConnected || !frame.isConnected || !target.moveBefore)
    return false;
  const source = frame.contentWindow;
  try {
    target.moveBefore(frame, null);
    return !!source && frame.contentWindow === source;
  } catch {
    return false;
  }
}

export function parkSceneFrame(scene: RetainedScene) {
  parked?.release();
  const { frame } = scene;
  const container = document.createElement("div");
  container.hidden = true;
  container.inert = true;
  document.body.append(container);
  if (!move(container, frame)) {
    container.remove();
    return false;
  }
  frame.removeAttribute("id");
  frame.inert = true;
  frame.tabIndex = -1;
  const expires = Date.now() + SCENE_RETENTION_MS;
  const release = () => {
    if (parked?.scene !== scene) return;
    parked = undefined;
    window.clearTimeout(timer);
    unsubscribe();
    window.removeEventListener("pagehide", release);
    frame.removeEventListener("load", release);
    container.remove();
  };
  const unsubscribe = authClient.onTokenChanged((_, { reason }) => {
    if (reason !== "refresh") release();
  });
  const timer = window.setTimeout(release, SCENE_RETENTION_MS);
  window.addEventListener("pagehide", release);
  frame.addEventListener("load", release);
  parked = { scene, release, expires };
  return true;
}

export function takeSceneFrame(scope: string | null, target: HTMLElement) {
  if (!parked) return;
  const { scene, release } = parked;
  const { frame } = scene;
  const valid = scene.scope === scope && Date.now() < parked.expires;
  if (!valid || !move(target, frame)) {
    release();
    return;
  }
  release();
  frame.id = "editor";
  frame.style.visibility = "hidden";
  return scene;
}

export function hasParkedScene() {
  return !!parked;
}

// A host revision alone does not cover changed entity resources. Compare the
// complete expanded scene sent to the editor, including its permissions.
export function sceneSnapshot(data: VerseData) {
  return data.viewable && validRevision(data.serverRevision)
    ? JSON.stringify(data)
    : null;
}

export async function probeRetainedScene(
  scene: RetainedScene,
  signal: AbortSignal
) {
  const { frame, session } = scene;
  const messaging = useIframeMessaging(shallowRef(frame));
  messaging.resumeHostSession(session);
  const rpc = createIframeRpc({
    frame: () => frame,
    session: () => session,
    send: messaging.sendRequest,
  });
  const abort = () => rpc.cancel();
  if (signal.aborted) return false;
  signal.addEventListener("abort", abort);
  window.addEventListener("message", rpc.handleMessage);
  try {
    const state = await rpc.request("webmcp-get-scene-state", {}, 900);
    const progress = state.loadProgress as { phase?: string } | undefined;
    return (
      state.ok === true &&
      state.loading === false &&
      state.changed === false &&
      (!progress || progress.phase === "ready")
    );
  } catch {
    return false;
  } finally {
    window.removeEventListener("message", rpc.handleMessage);
    signal.removeEventListener("abort", abort);
  }
}
