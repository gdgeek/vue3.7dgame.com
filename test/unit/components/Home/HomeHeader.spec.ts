import { afterEach, describe, expect, it, vi } from "vitest";
import { computed, createApp, nextTick, reactive, shallowRef } from "vue";
import { homeProfileRetryKey } from "@/composables/homeProfileRetry";

const profile = {
  id: 7,
  userData: { nickname: "Ada", username: "ada" },
};
const user = reactive<{ userInfo: typeof profile | null }>({
  userInfo: profile,
});
const domain = reactive({
  title: "Rokid AR Studio",
  error: "",
  isLoaded: true,
});

vi.mock("@/store/modules/domain", () => ({
  useDomainStore: () => domain,
}));

vi.mock("@/store/modules/user", () => ({
  useUserStore: vi.fn(() => user),
}));

vi.mock("@/store", () => ({
  useScreenStore: vi.fn(() => ({
    isMobile: false,
  })),
}));

vi.mock("vue-i18n", () => ({
  useI18n: vi.fn(() => ({
    t: (key: string) => key,
  })),
}));

vi.mock("@/composables/useIdentityDisplay", () => ({
  DEFAULT_SITE_TITLE: "载入中...",
  useIdentityDisplay: vi.fn(() =>
    computed(() => ({
      siteLabel: domain.title || "载入中...",
      organizations: [
        { id: 1, name: "north-campus", title: "North Campus" },
        { id: 2, name: "research-lab", title: "Research Lab" },
        { id: 3, name: "teachers-team", title: "Teachers Team" },
      ],
      visibleOrganizations: [
        { id: 1, name: "north-campus", title: "North Campus" },
        { id: 2, name: "research-lab", title: "Research Lab" },
      ],
      overflowCount: 1,
      hasOrganizations: true,
    }))
  ),
}));

vi.mock("@/components/Home/QRCodeDialog.vue", async () => {
  const { defineComponent: dc } = await import("vue");
  return {
    default: dc({
      name: "QRCodeDialog",
      template: "<div class='qr-code-dialog-stub'></div>",
    }),
  };
});

const cleanups: Array<() => void> = [];

afterEach(() => {
  cleanups
    .splice(0)
    .reverse()
    .forEach((fn) => fn());
  user.userInfo = profile;
  Object.assign(domain, {
    title: "Rokid AR Studio",
    error: "",
    isLoaded: true,
  });
  vi.clearAllMocks();
});

async function mount(retry?: () => void) {
  const { default: HomeHeader } = await import(
    "@/components/Home/HomeHeader.vue"
  );

  const el = document.createElement("div");
  document.body.appendChild(el);
  const app = createApp(HomeHeader as Parameters<typeof createApp>[0]);
  const action = shallowRef(retry ?? null);
  if (retry) app.provide(homeProfileRetryKey, action);
  app.component("ElRow", {
    template: "<div class='el-row-stub'><slot /></div>",
  });
  app.component("ElCol", {
    template: "<div class='el-col-stub'><slot /></div>",
  });
  app.component("FontAwesomeIcon", {
    template: "<i class='fa-stub'></i>",
  });
  app.mount(el);

  cleanups.push(() => {
    app.unmount();
    el.remove();
  });

  await nextTick();
  return { el, action };
}

describe("HomeHeader", () => {
  it("shows a manual retry instead of stale placeholders until profile loading resumes", async () => {
    user.userInfo = null;
    const retry = vi.fn();
    const { el, action } = await mount(retry);
    expect(el.querySelector(".workspace-skeleton")).toBeNull();
    expect(el.querySelector("h1")?.getAttribute("aria-busy")).toBe("false");
    expect(el.querySelector("h1")?.textContent).toContain(
      "login.profileUnavailable"
    );
    expect(el.textContent).toContain("login.homeProfileRetryHint");
    expect(el.textContent).toContain("Rokid AR Studio");
    expect(el.textContent).not.toContain("North Campus");
    expect(el.querySelector('[aria-haspopup="dialog"]')).toBeNull();
    el.querySelector<HTMLButtonElement>(".home-profile-retry")!.click();
    expect(retry).toHaveBeenCalledOnce();
    action.value = null;
    await nextTick();
    expect(el.querySelector(".home-profile-retry")).toBeNull();
    expect(el.querySelector(".home-name-placeholder")).not.toBeNull();

    user.userInfo = profile;
    await nextTick();
    expect(el.querySelector(".workspace-skeleton")).toBeNull();
    expect(el.querySelector(".home-username")?.textContent).toBe("Ada");
    expect(el.querySelector('[aria-haspopup="dialog"]')).not.toBeNull();
  });

  it("keeps profile actions available if branding is slow or fails", async () => {
    Object.assign(domain, { title: "", isLoaded: false });
    const { el } = await mount();
    expect(el.querySelector(".home-username")?.textContent).toBe("Ada");
    expect(el.querySelector<HTMLButtonElement>(".home-btn")!.disabled).toBe(
      false
    );
    expect(el.querySelector(".home-identity-placeholder")).not.toBeNull();
    expect(el.textContent).not.toContain("载入中...");

    domain.error = "offline";
    await nextTick();
    expect(el.querySelector(".workspace-skeleton")).toBeNull();
    expect(el.textContent).toContain("North Campus");
    expect(el.textContent).not.toContain("载入中...");
  });

  it("reserves the identity area and only enables the login code for a loaded profile", async () => {
    user.userInfo = null;
    const { el } = await mount();
    const button = el.querySelector<HTMLButtonElement>(".home-btn")!;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    expect(el.querySelector("h1")?.getAttribute("aria-busy")).toBe("true");
    expect(el.querySelector(".home-name-placeholder")).not.toBeNull();
    expect(el.querySelector(".home-identity-placeholder")).not.toBeNull();
    expect(el.querySelector(".qr-code-dialog-stub")).toBeNull();

    user.userInfo = profile;
    await nextTick();
    expect(button.disabled).toBe(false);
    expect(el.querySelector("h1")?.getAttribute("aria-busy")).toBe("false");
    expect(el.querySelector(".workspace-skeleton")).toBeNull();
    expect(el.querySelector(".home-username.content-reveal")?.textContent).toBe(
      "Ada"
    );
    const previous = el.querySelector(".qr-code-dialog-stub");
    expect(previous).not.toBeNull();

    user.userInfo = { id: 8, userData: { nickname: "", username: "bo" } };
    await nextTick();
    expect(el.querySelector(".home-username")?.textContent).toBe("bo");
    expect(el.querySelector(".qr-code-dialog-stub")).not.toBe(previous);
  });

  it("renders the identity strip below the subtitle", async () => {
    const { el } = await mount();

    expect(el.querySelector(".home-identity-strip")).not.toBeNull();
    expect(el.textContent).toContain("Rokid AR Studio");
    expect(el.textContent).toContain("North Campus");
    expect(el.textContent).toContain("Research Lab");
    expect(el.textContent).toContain("Teachers Team");
  });
});
