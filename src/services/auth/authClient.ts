import { isTransientProfileError } from "./profileRead";
import axios, { type AxiosRequestConfig, type AxiosResponse } from "axios";

import type { UserInfoReturnType } from "@/api/user/model";
import type {
  LoginRequest,
  LoginResponse,
  RefreshTokenResponse,
  TokenInfo,
} from "@/api/v1/types/auth";
import env from "@/environment";
import { signalSensitiveRuntimeActivity } from "@/services/security/sensitiveRuntimeActivity";
import Token from "@/store/modules/token";
import { resolveAuthProvider, type AuthProvider } from "./provider";

export type TokenChangedReason =
  | "login"
  | "refresh"
  | "logout"
  | "unauthorized"
  | "wechat"
  | "register"
  | "sso"
  | "external";

export type TokenChangedListener = (
  token: TokenInfo | null,
  context: { reason: TokenChangedReason; provider: AuthProvider }
) => void;

type AuthTokenStore = typeof Token;
type AuthHttpClient = {
  get<T = unknown>(
    url: string,
    config?: AxiosRequestConfig
  ): Promise<AxiosResponse<T>>;
  post<T = unknown, D = unknown>(
    url: string,
    data?: D,
    config?: AxiosRequestConfig<D>
  ): Promise<AxiosResponse<T>>;
};

export interface AuthClientOptions {
  http?: AuthHttpClient;
  authHttp?: AuthHttpClient;
  mainHttp?: AuthHttpClient;
  tokenStore?: AuthTokenStore;
  provider?: AuthProvider;
  oidcBridge?: Partial<OidcBridgeConfig>;
}

export interface OidcBridgeConfig {
  enabled: boolean;
  clientId: string;
  redirectUri: string;
  scope: string;
}

interface OidcAuthorizationResponse {
  code: string;
  state?: string | null;
  redirect_uri?: string;
}

interface OidcTokenResponse {
  access_token: string;
  token_type: "Bearer" | string;
  expires_in: number;
  refresh_token?: string;
  id_token?: string;
  scope?: string;
}

function createDefaultHttpClient(baseURL: string): AuthHttpClient {
  return axios.create({
    baseURL,
    timeout: 50000,
    headers: { "Content-Type": "application/json;charset=utf-8" },
  });
}

function getAccessTokenFromInfo(token: TokenInfo | null): string | null {
  return token?.accessToken || token?.token || null;
}

function buildAuthHeaders(token: TokenInfo | null) {
  const accessToken = getAccessTokenFromInfo(token);
  return accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined;
}

export function createAuthClient(options: AuthClientOptions = {}) {
  const provider = options.provider ?? resolveAuthProvider();
  const mainHttp: AuthHttpClient =
    options.mainHttp ?? options.http ?? createDefaultHttpClient(env.api);
  const authHttp: AuthHttpClient =
    options.authHttp ??
    (provider === "identity" ? createDefaultHttpClient(env.authApi) : mainHttp);
  const tokenStore = options.tokenStore ?? Token;
  const oidcBridge: OidcBridgeConfig = {
    ...env.oidcBridge,
    ...options.oidcBridge,
  };
  const subscribers = new Set<TokenChangedListener>();
  let sessionVersion = 0;
  let signInAttempt = 0;
  let pendingRefresh: {
    credential: string;
    sso: boolean;
    promise: Promise<RefreshTokenResponse>;
  } | null = null;

  // Rotation keeps the same principal. A new sign-in or sign-out invalidates
  // all outstanding work, even if the server reuses a token string.
  function changeSession() {
    sessionVersion++;
    signInAttempt++;
    pendingRefresh = null;
  }

  function beginSignIn() {
    const attempt = ++signInAttempt;
    pendingRefresh = null;
    return () => {
      if (attempt !== signInAttempt)
        throw new axios.CanceledError("Sign-in superseded");
    };
  }

  function notify(token: TokenInfo | null, reason: TokenChangedReason) {
    for (const subscriber of subscribers) {
      subscriber(token, { reason, provider });
    }
  }

  function acceptToken(
    token: TokenInfo,
    reason: TokenChangedReason = "external"
  ) {
    signalSensitiveRuntimeActivity();
    tokenStore.setToken(token);
    if (reason !== "refresh") changeSession();
    notify(token, reason);
    return token;
  }

  function clearToken(reason: TokenChangedReason = "external") {
    signalSensitiveRuntimeActivity();
    tokenStore.removeToken();
    changeSession();
    notify(null, reason);
  }

  async function login(data: LoginRequest): Promise<LoginResponse> {
    signalSensitiveRuntimeActivity();
    const assertCurrent = beginSignIn();
    const response = await authHttp.post<LoginResponse>("/v1/auth/login", data);
    assertCurrent();
    if (response.data?.token) {
      acceptToken(response.data.token, "login");
      const accepted = signInAttempt;
      const oidcToken = await exchangeOidcBridgeToken(response.data.token);
      if (accepted !== signInAttempt)
        throw new axios.CanceledError("Sign-in superseded");
      if (oidcToken) {
        response.data.token = oidcToken;
        acceptToken(oidcToken, "login");
      }
    }
    return response.data;
  }

  async function exchangeOidcBridgeToken(
    identityToken: TokenInfo
  ): Promise<TokenInfo | null> {
    if (
      provider !== "identity" ||
      !oidcBridge.enabled ||
      !oidcBridge.clientId ||
      !oidcBridge.redirectUri
    ) {
      return null;
    }

    try {
      const codeVerifier = generatePkceVerifier();
      const codeChallenge = await generatePkceChallenge(codeVerifier);
      const state = generatePkceVerifier().slice(0, 32);
      signalSensitiveRuntimeActivity();
      const authorization = await authHttp.get<OidcAuthorizationResponse>(
        "/authorize",
        {
          headers: buildAuthHeaders(identityToken),
          params: {
            response_type: "code",
            response_mode: "json",
            client_id: oidcBridge.clientId,
            redirect_uri: oidcBridge.redirectUri,
            scope: oidcBridge.scope,
            state,
            code_challenge: codeChallenge,
            code_challenge_method: "S256",
          },
        }
      );

      if (!authorization.data?.code) {
        return null;
      }

      signalSensitiveRuntimeActivity();
      const token = await authHttp.post<OidcTokenResponse>("/token", {
        grant_type: "authorization_code",
        client_id: oidcBridge.clientId,
        redirect_uri: oidcBridge.redirectUri,
        code: authorization.data.code,
        code_verifier: codeVerifier,
      });

      if (!token.data?.access_token) {
        return null;
      }

      return {
        token: token.data.access_token,
        accessToken: token.data.access_token,
        refreshToken: token.data.refresh_token ?? identityToken.refreshToken,
        expires: new Date(
          Date.now() + Math.max(0, token.data.expires_in ?? 0) * 1000
        ).toISOString(),
        tokenType: token.data.token_type,
      };
    } catch (error) {
      console.warn(
        "[auth] OIDC bridge failed; keeping identity login token",
        error
      );
      return null;
    }
  }

  async function refresh(refreshToken?: string): Promise<RefreshTokenResponse> {
    signalSensitiveRuntimeActivity();
    const previous = tokenStore.getToken();
    const tokenToRefresh = refreshToken ?? previous?.refreshToken;
    if (!tokenToRefresh) {
      throw new Error("No refresh token available");
    }

    // The SSO callback may bring a different account. Never let an API
    // request waiting on a routine rotation resume with that account's token.
    const sso = refreshToken !== undefined;
    if (
      pendingRefresh?.credential === tokenToRefresh &&
      pendingRefresh.sso === sso
    )
      return pendingRefresh.promise;
    if (pendingRefresh?.sso && !sso)
      throw new axios.CanceledError("Sign-in in progress");
    if (sso) beginSignIn();

    const assertCurrent = () => {
      const stored = tokenStore.getToken();
      if (
        pendingRefresh?.promise !== request ||
        stored?.refreshToken !== previous?.refreshToken ||
        getAccessTokenFromInfo(stored) !== getAccessTokenFromInfo(previous)
      )
        throw new axios.CanceledError("Refresh superseded");
    };
    const request: Promise<RefreshTokenResponse> = authHttp
      .post<RefreshTokenResponse>("/v1/auth/refresh", {
        refreshToken: tokenToRefresh,
      })
      .then(
        (response) => {
          assertCurrent();
          if (!response.data?.token) {
            throw new Error("Refresh response is missing token");
          }
          acceptToken(response.data.token, sso ? "sso" : "refresh");
          return response.data;
        },
        (error) => {
          assertCurrent();
          throw error;
        }
      )
      .finally(() => {
        if (pendingRefresh?.promise === request) pendingRefresh = null;
      });
    pendingRefresh = { credential: tokenToRefresh, sso, promise: request };
    return request;
  }

  async function logout(): Promise<void> {
    signalSensitiveRuntimeActivity();
    const token = tokenStore.getToken();
    // Revoke the snapshot on the server. A slow response must never clear a
    // later login or allow an earlier refresh to restore this session.
    clearToken("logout");
    if (token) {
      await authHttp.post(
        "/v1/auth/logout",
        { refreshToken: token.refreshToken },
        { headers: buildAuthHeaders(token) }
      );
    }
  }

  async function getCurrentUser(
    signal?: AbortSignal,
    onRead?: (credential: string | null) => void
  ): Promise<UserInfoReturnType> {
    signalSensitiveRuntimeActivity();
    // A direct link may enter the route guard before App.onMounted. Don't
    // send an expired credential while the other startup reads refresh it.
    const version = sessionVersion;
    let token = tokenStore.getToken();
    if (token?.expires && Date.parse(token.expires) <= Date.now()) {
      await refresh();
      if (signal?.aborted || sessionVersion !== version)
        throw new axios.CanceledError("Session changed during profile refresh");
      token = tokenStore.getToken();
    }
    const credential = getAccessTokenFromInfo(token);
    // The store keys the shared request by the credential actually sent. The
    // initial refresh above may have replaced the caller's starting token.
    onRead?.(credential);
    const current = () =>
      !signal?.aborted &&
      version === sessionVersion &&
      credential === getAccessToken();
    const read = () =>
      mainHttp.get<UserInfoReturnType>("/v1/user/info", {
        headers: buildAuthHeaders(token),
        timeout: 8_000,
        ...(signal && { signal }),
      });
    // Keep a cold start within the original two-timeout budget. A fast
    // gateway outage gets one extra chance, a second slow timeout does not.
    const retryDelays = [300, 1_000];
    const started = Date.now();
    for (let attempt = 0; ; attempt++) {
      try {
        return (await read()).data;
      } catch (error) {
        const delay = retryDelays[attempt];
        if (
          delay === undefined ||
          !credential ||
          !isTransientProfileError(error) ||
          !current() ||
          (attempt > 0 && Date.now() - started + delay > 8_000)
        )
          throw error;
        await new Promise((resolve) => setTimeout(resolve, delay));
        if (!current())
          throw new axios.CanceledError("Profile read superseded");
      }
    }
  }

  function getAccessToken(): string | null {
    return getAccessTokenFromInfo(tokenStore.getToken());
  }

  function getTokenInfo(): TokenInfo | null {
    return tokenStore.getToken();
  }

  function getRefreshToken(): string | null {
    return tokenStore.getToken()?.refreshToken ?? null;
  }

  function onTokenChanged(listener: TokenChangedListener) {
    subscribers.add(listener);
    return () => {
      subscribers.delete(listener);
    };
  }

  return {
    acceptToken,
    beginSignIn,
    clearToken,
    getSessionVersion: () => sessionVersion,
    getAccessToken,
    getCurrentUser,
    getRefreshToken,
    getTokenInfo,
    login,
    logout,
    onTokenChanged,
    provider,
    refresh,
  };
}

function generatePkceVerifier(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

async function generatePkceChallenge(verifier: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier)
  );
  return base64Url(new Uint8Array(digest));
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

const authClient = createAuthClient();

export default authClient;
