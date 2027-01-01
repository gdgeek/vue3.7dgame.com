/**
 * Tests for src/layout/components/NavBar/components/UserDropdown.vue
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createApp, defineComponent, nextTick } from "vue";

// ─── Mock stores ───────────────────────────────────────────────────────────────
const RoleEnum = {
  None: null,
  Root: "root",
  Admin: "admin",
  Manager: "manager",
  User: "user",
} as const;

const pluginStore = {
  catalogRevision: 1,
  catalogLoading: false,
  incompleteConfig: false,
  accessDegraded: false,
  refreshRemoteConfig: vi.fn(async () => {}),
};
const feedback = { success: vi.fn(), warning: vi.fn() };
vi.mock("@/store/modules/plugin-system", () => ({
  usePluginSystemStore: () => pluginStore,
}));
vi.mock("@/components/Dialog", () => ({ Message: feedback }));
const mockUserStore = {
  userInfo: null,
  getRole: vi.fn(() => RoleEnum.User),
  RoleEnum,
};

vi.mock("@/store", () => ({
  useUserStore: vi.fn(() => mockUserStore),
}));

// ─── Mock router / i18n ───────────────────────────────────────────────────────
vi.mock("vue-router", () => ({
  useRouter: vi.fn(() => ({ push: vi.fn() })),
}));

vi.mock("vue-i18n", () => ({
  useI18n: vi.fn(() => ({ t: (k: string) => k })),
}));

// ─── Mock child components ─────────────────────────────────────────────────────
vi.mock("@/components/Dialog/ConfirmDialog.vue", async () => {
  const { defineComponent: dc } = await import("vue");
  return {
    default: dc({
      name: "ConfirmDialog",
      props: [
        "modelValue",
        "title",
        "message",
        "description",
        "type",
        "confirmText",
        "cancelText",
      ],
      emits: ["confirm", "update:modelValue"],
      template: '<div class="confirm-dialog-stub"></div>',
    }),
  };
});

// ─── Stubs ────────────────────────────────────────────────────────────────────
const RouterLinkStub = defineComponent({
  name: "RouterLink",
  props: { to: String },
  template: '<a class="router-link-stub" :href="to"><slot /></a>',
});

const FontAwesomeIconStub = defineComponent({
  name: "FontAwesomeIcon",
  props: { icon: Array },
  template: '<i class="fa-icon-stub"></i>',
});

// ─── Helpers ──────────────────────────────────────────────────────────────────
const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.forEach((fn) => fn());
  cleanups.length = 0;
  mockUserStore.userInfo = null;
  mockUserStore.getRole.mockReturnValue(RoleEnum.User);
  vi.resetModules();
});

async function mount(userInfo: unknown = null) {
  mockUserStore.userInfo = userInfo as never;
  const { default: UserDropdown } = await import(
    "@/layout/components/NavBar/components/UserDropdown.vue"
  );
  const el = document.createElement("div");
  document.body.appendChild(el);
  const app = createApp(UserDropdown as Parameters<typeof createApp>[0]);
  app.component("RouterLink", RouterLinkStub);
  app.component("FontAwesomeIcon", FontAwesomeIconStub);
  app.mount(el);
  cleanups.push(() => {
    app.unmount();
    el.remove();
  });
  await nextTick();
  return { el };
}

// ─── Tests ────────────────────────────────────────────────────────────────────
describe("layout/components/NavBar/components/UserDropdown.vue", () => {
  it("can recover a public-only plugin catalog from the account menu", async () => {
    const { el } = await mount();
    const trigger = el.querySelector<HTMLButtonElement>(".profile-trigger")!;
    trigger.click();
    await nextTick();
    el.querySelector<HTMLButtonElement>(".refresh-plugins")!.click();
    await nextTick();
    expect(pluginStore.refreshRemoteConfig).toHaveBeenCalledWith(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
    expect(feedback.success).toHaveBeenCalledWith("tools.refreshed");
  });

  it("mounts without throwing", async () => {
    await expect(mount()).resolves.toBeDefined();
  });

  it("renders .user-profile root element", async () => {
    const { el } = await mount();
    expect(el.querySelector(".user-profile")).not.toBeNull();
  });

  it("renders .profile-trigger button", async () => {
    const { el } = await mount();
    expect(el.querySelector(".profile-trigger")).not.toBeNull();
  });

  it("exposes the account name, supports ArrowDown entry and returns focus on Escape", async () => {
    const { el } = await mount({ userData: { nickname: "Ari" } });
    const trigger = el.querySelector<HTMLButtonElement>(".profile-trigger")!;
    expect(trigger.getAttribute("aria-label")).toContain("Ari");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    trigger.focus();
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
    );
    await nextTick();
    await nextTick();
    const menu = document.getElementById(
      trigger.getAttribute("aria-controls")!
    )!;
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(
      menu.querySelector('a[href="/settings/edit"]')
    );
    expect(menu.querySelector("button.danger")).not.toBeNull();
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
    );
    await nextTick();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
  });

  it("closes when tabbing away without stealing the next control's focus", async () => {
    const { el } = await mount();
    const trigger = el.querySelector<HTMLButtonElement>(".profile-trigger")!;
    const outside = document.createElement("button");
    el.appendChild(outside);
    trigger.focus();
    trigger.click();
    await nextTick();
    outside.focus();
    await nextTick();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(outside);
  });

  it("renders user avatar image with default path when no user info", async () => {
    const { el } = await mount();
    const img = el.querySelector(".user-avatar img") as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(img.src).toMatch(/^data:image\/svg\+xml,/);
  });

  it("switches a failed custom avatar to a local image once", async () => {
    const url = "https://images.test/profile.jpg?size=80";
    const { el } = await mount({
      userData: { username: "fixture-private" },
      userInfo: { avatar: { url } },
    });
    const img = el.querySelector<HTMLImageElement>(".user-avatar img")!;
    expect(img.src).toBe(url);
    expect(img.getAttribute("referrerpolicy")).toBe("no-referrer");
    img.dispatchEvent(new Event("error"));
    await nextTick();
    const fallback = el.querySelector<HTMLImageElement>(".user-avatar img")!;
    expect(fallback.src).toMatch(/^data:image\/svg\+xml,/);
    expect(decodeURIComponent(fallback.src)).not.toContain("fixture-private");
    fallback.dispatchEvent(new Event("error"));
    await nextTick();
    expect(el.querySelector(".user-avatar img")).toBe(fallback);
  });

  it("dropdown menu is not shown initially", async () => {
    const { el } = await mount();
    expect(el.querySelector(".dropdown-menu")).toBeNull();
  });

  it("renders confirm-dialog stub", async () => {
    const { el } = await mount();
    expect(el.querySelector(".confirm-dialog-stub")).not.toBeNull();
  });
});
