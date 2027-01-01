import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick } from "vue";
import ElementPlus from "element-plus";
import NamePassword from "@/components/Account/NamePassword.vue";

const mock = vi.hoisted(() => ({
  login: vi.fn(),
  getUserInfo: vi.fn().mockResolvedValue({ id: 7, roles: ["root"] }),
  push: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
}));
vi.mock("@/store", () => ({ useUserStore: () => mock }));
vi.mock("@/store/modules/settings", () => ({
  useSettingsStore: () => ({ theme: "light" }),
}));
vi.mock("@/components/Dialog", () => ({ Message: mock }));
vi.mock("@/api/v1/password", () => ({}));
vi.mock("@/utils/password-validator", () => ({
  createPasswordFormRules: () => [],
}));
vi.mock("@/components/PasswordStrength/index.vue", () => ({
  default: { template: "<span></span>" },
}));
vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("vue-router", () => ({
  useRouter: () => mock,
  useRoute: () => ({ query: { redirect: "/manager/user" } }),
}));

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.splice(0).forEach((clean) => clean());
  vi.clearAllMocks();
});
function mount() {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const app = createApp(NamePassword);
  app.use(ElementPlus);
  app.config.globalProperties.$t = (key: string) => key;
  app.mount(el);
  cleanups.push(() => {
    app.unmount();
    el.remove();
  });
  const username = el.querySelector<HTMLInputElement>(
    'input[autocomplete="username"]'
  )!;
  const password = el.querySelector<HTMLInputElement>(
    'input[autocomplete="current-password"]'
  )!;
  const submit = () =>
    el.querySelector<HTMLButtonElement>("button[type=submit]")!.click();
  const fill = async (value = "local-fixture") => {
    username.value = "fixture";
    password.value = value;
    for (const field of [username, password])
      field.dispatchEvent(new Event("input", { bubbles: true }));
    await nextTick();
  };
  return { username, password, submit, fill };
}
describe("account sign-in", () => {
  it("submits once while the first click is validating and clears the password on success", async () => {
    const page = mount();
    await page.fill();
    page.submit();
    page.submit();
    await vi.waitFor(() => expect(mock.push).toHaveBeenCalledOnce());
    expect(mock.login).toHaveBeenCalledOnce();
    expect(mock.getUserInfo).toHaveBeenCalledOnce();
    expect(mock.push).toHaveBeenCalledWith("/manager/user");
    expect(page.password.value).toBe("");
  });
  it("never navigates to a plugin on an unconfirmed sign-in", async () => {
    const page = mount();
    mock.getUserInfo.mockResolvedValueOnce(undefined);
    await page.fill();
    page.submit();
    await vi.waitFor(() =>
      expect(mock.error).toHaveBeenCalledWith("login.profileInvalid")
    );
    expect(mock.push).not.toHaveBeenCalled();
    expect(page.password.value).toBe("");
  });
  it("recovers the destination without resubmitting credentials after a network error", async () => {
    const page = mount();
    mock.getUserInfo.mockRejectedValueOnce({ response: { status: 503 } });
    await page.fill();
    page.submit();
    await vi.waitFor(() =>
      expect(mock.push).toHaveBeenCalledWith({
        path: "/session/retry",
        state: { profileTarget: "/manager/user" },
        replace: true,
      })
    );
    expect(mock.login).toHaveBeenCalledOnce();
    expect(mock.error).not.toHaveBeenCalled();
    expect(page.password.value).toBe("");
  });
  it("submits existing long passwords without applying registration limits", async () => {
    const page = mount();
    expect(page.password.placeholder).toBe("login.rules.password.message1");
    const password = "fixture.".repeat(6);
    await page.fill(password);
    page.submit();
    await vi.waitFor(() => expect(mock.login).toHaveBeenCalledOnce());
    expect(mock.login).toHaveBeenCalledWith({ username: "fixture", password });
  });
  it("does not share unsent credentials with another dialog", async () => {
    const first = mount();
    await first.fill();
    const next = mount();
    expect(next.password.value).toBe("");
    expect(next.username.value).toBe("");
    expect(mock.login).not.toHaveBeenCalled();
  });
});
