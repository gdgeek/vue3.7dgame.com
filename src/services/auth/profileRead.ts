import type { AxiosError } from "axios";

/** Only retry read failures. A rejected credential or invalid response must
 * not be interpreted as a temporary network failure. */
export function isTransientProfileError(error: unknown) {
  const { response, code } = (error ?? {}) as AxiosError;
  if (response) return [408, 502, 503, 504].includes(response.status);
  return ["ERR_NETWORK", "ECONNABORTED", "ETIMEDOUT"].includes(code ?? "");
}
