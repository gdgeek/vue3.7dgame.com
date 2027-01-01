import { computed } from "vue";

declare global {
  interface Window {
    readonly __DSH_XRUGC_STUDIO__?: boolean;
  }
}

// Only the dsh2 authoring preload sets this display hint. It grants no permissions.
export const isDshStudio =
  typeof window !== "undefined" && window.__DSH_XRUGC_STUDIO__ === true;

// Keep the normal writable Pinia interface without subscribing to browser storage.
export function fixedPreference(value: string) {
  return computed({
    get: () => value,
    set: () => {
      // A shared control or a restored setting must not change the embedded view.
    },
  });
}
