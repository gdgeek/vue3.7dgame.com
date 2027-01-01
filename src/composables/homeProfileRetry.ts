import type { InjectionKey, Ref } from "vue";

// The shell owns the startup read. The home page may retry only a failed read.
export const homeProfileRetryKey: InjectionKey<
  Readonly<Ref<(() => void) | null>>
> = Symbol("home-profile-retry");
