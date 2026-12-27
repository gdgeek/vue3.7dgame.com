import type { TokenInfo } from "@/api/v1/types/auth";
import env from "@/environment";
import { signalSensitiveRuntimeActivity } from "@/services/security/sensitiveRuntimeActivity";

export interface MiniSession {
  scene: string;
  browserKey: string;
}

interface MiniCode extends MiniSession {
  image: string;
  checkNumber: string;
  expiresIn: number;
}

export type MiniToken = Pick<
  TokenInfo,
  "accessToken" | "refreshToken" | "expires"
>;

type MiniPoll =
  | { status: "unbound" | "binding" }
  | { status: "pending" | "scanned" | "cancelled" | "expired" | "fallback" }
  | {
      status: "confirmed";
      token: MiniToken;
    };

const trialOrigin = "https://d.dev.xrugc.com";

// The deployed development site runs a production build. Its dedicated QR
// prefix keeps its codes separate from both production and local pairing.
function scenePattern(origin: string) {
  if (origin === trialOrigin) return /^t_[a-f0-9]{30}$/;
  if (
    origin === "https://bujiaban.com" ||
    origin === "https://www.bujiaban.com" ||
    (import.meta.env.DEV && origin === "http://localhost:3001")
  ) {
    return /^w_[a-f0-9]{30}$/;
  }
}

export function miniLoginEnabled() {
  return (
    env.featureEnabled("wechatMiniLogin", false) &&
    !!scenePattern(window.location.origin)
  );
}

export function miniBindingEnabled() {
  return window.location.origin === trialOrigin && miniLoginEnabled();
}

// The separate marketing homepage has its own sign-in UI. Only this explicit
// development link stays in the app, with no change to normal homepage visits.
export function isMiniLoginTrialLink(path: string, miniLogin: unknown) {
  return (
    path === "/web/index" &&
    miniLogin === "1" &&
    window.location.origin === trialOrigin &&
    miniLoginEnabled()
  );
}

export class MiniBindingRejected extends Error {
  constructor(readonly status: number) {
    super("Binding rejected");
  }
}

// Keep scan credentials out of URLs, error interceptors, and redirect requests.
async function post<T>(
  action: "start" | "poll" | "cancel" | "bind-start" | "bind-finish",
  body: object = {}
): Promise<T> {
  if (action.startsWith("bind-") ? !miniBindingEnabled() : !miniLoginEnabled())
    throw new Error("Mini login disabled");
  const base =
    import.meta.env.DEV && env.api === "http://localhost:8081"
      ? "/api"
      : env.api.replace(/\/+$/, "");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    signalSensitiveRuntimeActivity();
    const response = await fetch(`${base}/v1/wechat/mini/${action}`, {
      method: "POST",
      mode: "same-origin",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "origin",
      cache: "no-store",
      signal: controller.signal,
      keepalive: action === "cancel",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      if (
        action === "bind-finish" &&
        [400, 401, 409, 429].includes(response.status)
      )
        throw new MiniBindingRejected(response.status);
      throw new Error("Mini login failed");
    }
    if (action === "cancel") return undefined as T;
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

function validateCode(code: MiniCode) {
  if (
    typeof code?.scene !== "string" ||
    !scenePattern(window.location.origin)?.test(code.scene) ||
    typeof code.browserKey !== "string" ||
    !code.browserKey ||
    typeof code.image !== "string" ||
    !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(code.image) ||
    typeof code.checkNumber !== "string" ||
    !/^\d{6}$/.test(code.checkNumber) ||
    !Number.isInteger(code.expiresIn) ||
    code.expiresIn <= 0 ||
    code.expiresIn > 180
  ) {
    throw new Error("Invalid mini login code");
  }
  return code;
}

export async function startMiniLogin() {
  return validateCode(
    await post<MiniCode>(
      "start",
      miniBindingEnabled() ? { linkOnMiss: true } : {}
    )
  );
}

// A login-only approval cannot be used to link. Ask for a fresh, account-specific
// approval using the separate protocol already supported by trial phones.
export async function startLegacyMiniBinding(
  username: string,
  register: boolean
) {
  return validateCode(
    await post<MiniCode>("bind-start", {
      username,
      ...(register && { register: true }),
    })
  );
}

// Project each body explicitly. Cancellation can receive an entire late QR response.
const keys = ({ scene, browserKey }: MiniSession) => ({ scene, browserKey });

export const pollMiniLogin = (session: MiniSession) =>
  post<MiniPoll>("poll", keys(session));

export const cancelMiniLogin = (session: MiniSession) =>
  post<void>("cancel", keys(session)).catch(() => undefined);

export async function finishMiniBinding(
  session: MiniSession,
  username: string,
  password: string,
  register = false
) {
  return post<MiniPoll>("bind-finish", {
    ...keys(session),
    username,
    password,
    approved: true,
    linkOnMiss: true,
    ...(register && { register: true }),
  });
}

export async function finishLegacyMiniBinding(
  session: MiniSession,
  username: string,
  password: string,
  bindingCode: string,
  register: boolean
) {
  return post<MiniPoll>("bind-finish", {
    ...keys(session),
    username,
    password,
    bindingCode,
    approved: true,
    ...(register && { register: true }),
  });
}
