import { onScopeDispose } from "vue";
import type { FetchParams } from "@/types/api";

/** Keep transport cancellation out of the serialized filter parameters.
 * The page still checks its request version for reads that already completed. */
export function usePageRead<T>(
  read: (params: FetchParams, signal: AbortSignal) => Promise<T>
) {
  let controller: AbortController | undefined;
  onScopeDispose(() => controller?.abort());
  return (params: FetchParams) => {
    controller?.abort();
    controller = new AbortController();
    return read(params, controller.signal);
  };
}
