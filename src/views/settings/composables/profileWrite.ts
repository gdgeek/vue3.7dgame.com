import type { AxiosError } from "axios";

export function profileWriteErrorKey(error: unknown, fallback: string) {
  const failure = error as AxiosError | undefined;
  const status = failure?.response?.status;
  return status === 409 ||
    (status !== undefined && status >= 500) ||
    (failure?.isAxiosError && !failure.response)
    ? "request.profileWriteUnknown"
    : fallback;
}
