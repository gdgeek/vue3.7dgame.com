import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, nextTick } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import { ElLink } from "element-plus";
import Hero from "@/views/web/components/Hero.vue";
import { useTheme } from "@/composables/useTheme";
import { themes } from "@/styles/themes";

function readBrand(name: string) {
  const config = JSON.parse(
    readFileSync(`public/config/domains/${name}.json`, "utf-8")
  );
  return config.configs["zh-CN"] as { title: string; description: string };
}

const brand = vi.hoisted(() => ({ title: "", description: "" }));

vi.mock("@/store/modules/settings", () => ({
  useSettingsStore: () => ({ theme: "light", changeTheme: vi.fn() }),
}));
vi.mock("@/store/modules/domain", () => ({
  useDomainStore: () => brand,
}));
vi.mock("@/composables/useAOS", () => ({ useAOS: () => undefined }));

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  useTheme().setTheme("modern-blue");
});

async function mountHero(domain = "bujiaban.com") {
  Object.assign(brand, readBrand(domain));
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ["/web", "/web/buy"].map((path) => ({
      path,
      component: { render: () => null },
    })),
  });
  await router.push("/web");
  await router.isReady();

  const el = document.createElement("div");
  const app = createApp(Hero);
  app.use(router);
  app.component("ElLink", ElLink);
  const SlotStub = defineComponent({
    setup(_, { slots }) {
      return () => h("div", slots.default?.());
    },
  });
  for (const name of ["ElButton", "ElIcon", "ElDialog", "Bilibili"]) {
    app.component(name, SlotStub);
  }
  app.config.globalProperties.$t = (key: string) => key;
  app.mount(el);
  cleanups.push(() => app.unmount());
  return { el, router };
}

function clickLink(link: Element, options: MouseEventInit = {}) {
  const event = new MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    button: 0,
    ...options,
  });
  let preventedByLink = false;
  // Observe the router's decision before suppressing jsdom's native navigation.
  const parent = link.parentElement!;
  parent.addEventListener(
    "click",
    () => {
      preventedByLink = event.defaultPrevented;
      event.preventDefault();
    },
    { once: true }
  );
  link.dispatchEvent(event);
  return preventedByLink;
}

describe("Hero internal navigation", () => {
  it.each(["partner-card", "device-card"])(
    "%s keeps its Element Plus anchor and navigates without a document load",
    async (card) => {
      const { el, router } = await mountHero();
      const link = el.querySelector(`a.${card}`)!;
      expect(link.getAttribute("href")).toBe("/web/buy");
      expect(link.classList.contains("el-link")).toBe(true);
      expect(link.querySelector(".el-link__inner")).not.toBeNull();
      expect(clickLink(link)).toBe(true);
      await vi.waitFor(() => {
        expect(router.currentRoute.value.path).toBe("/web/buy");
      });

      router.back();
      await vi.waitFor(() => {
        expect(router.currentRoute.value.path).toBe("/web");
      });
      router.forward();
      await vi.waitFor(() => {
        expect(router.currentRoute.value.path).toBe("/web/buy");
      });
    }
  );

  it.each([
    { ctrlKey: true },
    { metaKey: true },
    { shiftKey: true },
    { altKey: true },
    { button: 1 },
  ])("leaves modified clicks to the browser (%j)", async (options) => {
    const { el, router } = await mountHero();
    expect(clickLink(el.querySelector("a.partner-card")!, options)).toBe(false);
    await nextTick();
    expect(router.currentRoute.value.path).toBe("/web");
  });
});

describe("首页沿用域名配置", () => {
  it.each(["bujiaban.com", "dev.xrugc.com"])(
    "切换六套主题时始终保留 %s 的标题和介绍",
    async (domain) => {
      const { el } = await mountHero(domain);
      const content = readBrand(domain);
      const choices = Array.from(
        el.querySelectorAll<HTMLButtonElement>(".art-options button")
      );
      expect(choices).toHaveLength(6);
      expect(el.querySelectorAll(".art-credits .art-media img")).toHaveLength(
        3
      );
      expect(
        el.querySelector(".art-demo-preview img")?.getAttribute("src")
      ).toBe("/media/themes/demo.webp");
      for (const [index, choice] of choices.entries()) {
        const theme = themes[index];
        expect(choice.getAttribute("aria-label")).toBe(theme.displayName);
        if (theme.name === "standard") {
          expect(
            choice.querySelector(".theme-preview-mini.standard")
          ).not.toBeNull();
          expect(choice.querySelector("img")).toBeNull();
        } else {
          expect(choice.querySelector("img")?.getAttribute("src")).toBe(
            `/media/themes/${theme.name}-small.webp`
          );
        }
        choice.click();
        await nextTick();
        expect(document.body.dataset.theme).toBe(theme.name);
        expect(choice.getAttribute("aria-pressed")).toBe("true");
        expect(
          el.querySelectorAll('.art-options [aria-pressed="true"]')
        ).toHaveLength(1);
        expect(el.querySelector("h1")?.textContent).toBe(content.title);
        expect(el.querySelector(".hero-subtitle")?.textContent).toBe(
          content.description
        );
      }
      choices[0].click();
      await nextTick();
      expect(document.body.dataset.theme).toBe("modern-blue");
      expect(el.querySelector(".art-shell")).not.toBeNull();
    }
  );

  it("标准主题使用原有图片和授权入口", async () => {
    useTheme().setTheme("standard");
    const { el } = await mountHero();
    expect(el.querySelector(".art-shell")).toBeNull();
    expect(
      el.querySelector(".hero-section .primary-image")?.getAttribute("src")
    ).toBe("/media/bg/bujiaban.png");
    expect(el.querySelector(".hero-cta")?.textContent).toContain(
      "web.hero.authorize"
    );
    expect(el.querySelector("h1")?.textContent).toBe(
      readBrand("bujiaban.com").title
    );
  });
});
