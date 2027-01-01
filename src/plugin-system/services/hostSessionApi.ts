import type { AxiosResponse } from "axios";

import request from "@/utils/request";

interface HostSessionResponse {
  code?: number;
  success?: boolean;
  data?: unknown;
}

export function verifyPluginHostSession(
  signal?: AbortSignal
): Promise<AxiosResponse<HostSessionResponse>> {
  return request.get("/v1/plugin/verify-token", {
    authScope: "host",
    skipErrorMessage: true,
    signal,
  });
}
