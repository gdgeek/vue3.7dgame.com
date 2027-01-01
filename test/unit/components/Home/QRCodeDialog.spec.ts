import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, nextTick } from "vue";

const { getUserLinkedMock } = vi.hoisted(() => ({
  getUserLinkedMock: vi.fn(),
}));

vi.mock("@/api/v1/tools", () => ({
  getUserLinked: getUserLinkedMock,
}));

vi.mock("@/utils/logger", () => ({
  logger: {
    error: vi.fn(),
  },
}));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string, params?: { seconds?: number }) =>
      params?.seconds === undefined ? key : `${key}:${params.seconds}`,
  }),
}));

vi.mock("qrcode.vue", async () => {
  const { defineComponent } = await import("vue");
  return {
    default: defineComponent({
      name: "QrcodeVueStub",
      props: {
        value: {
          type: String,
          required: true,
        },
      },
      template: '<div class="qrcode-vue-stub" :data-value="value"></div>',
    }),
  };
});

type DialogExpose = {
  openDialog: () => void;
};

const cleanups: Array<() => void> = [];

const flushAsync = async () => {
  await Promise.resolve();
  await nextTick();
  await Promise.resolve();
  await nextTick();
};

const mountDialog = async () => {
  const { default: QRCodeDialog } = await import(
    "@/components/Home/QRCodeDialog.vue"
  );
  const el = document.createElement("div");
  document.body.appendChild(el);

  const app = createApp(QRCodeDialog);
  app.component("ElDialog", {
    props: {
      modelValue: Boolean,
    },
    emits: ["update:modelValue", "close"],
    methods: {
      closeDialog() {
        this.$emit("update:modelValue", false);
        this.$emit("close");
      },
    },
    template: `
      <section v-if="modelValue" class="dialog-stub">
        <slot name="header"></slot>
        <slot></slot>
        <button class="dialog-close-stub" @click="closeDialog">close</button>
      </section>
    `,
  });
  app.component("ElButton", {
    emits: ["click"],
    template:
      '<button class="el-button-stub" @click="$emit(\'click\')"><slot></slot></button>',
  });
  app.component("FontAwesomeIcon", {
    template: '<i class="font-awesome-icon-stub"></i>',
  });
  const vm = app.mount(el) as unknown as DialogExpose;
  let mounted = true;
  const unmount = () => {
    if (!mounted) return;
    mounted = false;
    app.unmount();
    el.remove();
  };
  cleanups.push(unmount);
  await nextTick();

  return { el, unmount, vm };
};

afterEach(() => {
  cleanups
    .splice(0)
    .reverse()
    .forEach((cleanup) => cleanup());
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("QRCodeDialog", () => {
  it("reserves one square while loading and only then announces a scannable code", async () => {
    let finish!: (value: unknown) => void;
    getUserLinkedMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const { el, vm } = await mountDialog();
    vm.openDialog();
    vm.openDialog();
    await nextTick();
    const box = el.querySelector(".qrcode-box")!;
    expect(box.getAttribute("aria-busy")).toBe("true");
    expect(
      box.querySelector(".workspace-skeleton")?.getAttribute("aria-hidden")
    ).toBe("true");
    expect(el.querySelector('[role="status"]')?.textContent).toBe(
      "login.loginCodeLoading"
    );
    expect(el.textContent).not.toContain("login.scanTip");
    expect(el.querySelector(".qrcode-refresh")).toBeNull();
    expect(getUserLinkedMock).toHaveBeenCalledTimes(1);

    finish({ data: { key: "ready", expires_in: 30 } });
    await flushAsync();
    expect(el.querySelector(".qrcode-box")).toBe(box);
    expect(box.getAttribute("aria-busy")).toBe("false");
    expect(box.querySelector(".workspace-skeleton")).toBeNull();
    expect(
      box
        .querySelector(".qrcode-img.content-reveal")
        ?.getAttribute("data-value")
    ).toBe("web_ready");
    expect(el.querySelector('[role="status"]')?.textContent).toBe(
      "login.scanTip"
    );
    expect(el.querySelector(".qrcode-subtip")).not.toBeNull();
  });

  it.each(["request error", "missing code", "blank code"])(
    "offers a single manual retry after a %s",
    async (failure) => {
      if (failure === "request error")
        getUserLinkedMock.mockRejectedValueOnce(new Error("offline"));
      else
        getUserLinkedMock.mockResolvedValueOnce({
          data: failure === "blank code" ? { key: " " } : {},
        });
      getUserLinkedMock.mockResolvedValueOnce({ data: { key: "second" } });
      const { el, vm } = await mountDialog();
      vm.openDialog();
      await flushAsync();
      expect(el.querySelector(".qrcode-box")?.getAttribute("aria-busy")).toBe(
        "false"
      );
      expect(el.querySelector(".workspace-skeleton")).toBeNull();
      expect(el.querySelector(".qrcode-img")).toBeNull();
      expect(el.querySelector('[role="status"]')?.textContent).toBe(
        "login.loginCodeFailed"
      );
      expect(getUserLinkedMock).toHaveBeenCalledTimes(1);
      const retry = el.querySelector<HTMLButtonElement>(".qrcode-refresh")!;
      expect(retry.textContent).toBe("tools.retry");
      retry.click();
      retry.click();
      await flushAsync();
      expect(getUserLinkedMock).toHaveBeenCalledTimes(2);
      expect(el.querySelector(".qrcode-img")?.getAttribute("data-value")).toBe(
        "web_second"
      );
      expect(el.querySelector(".qrcode-refresh")).toBeNull();
    }
  );

  it("ignores a late failure from a closed dialog after reopening", async () => {
    let fail!: (reason: Error) => void;
    getUserLinkedMock
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            fail = reject;
          })
      )
      .mockResolvedValueOnce({ data: { key: "new" } });
    const { el, vm } = await mountDialog();
    vm.openDialog();
    await nextTick();
    el.querySelector<HTMLButtonElement>(".dialog-close-stub")!.click();
    await nextTick();
    vm.openDialog();
    await flushAsync();
    fail(new Error("stale"));
    await flushAsync();
    expect(el.querySelector(".qrcode-img")?.getAttribute("data-value")).toBe(
      "web_new"
    );
    expect(el.querySelector(".qrcode-refresh")).toBeNull();
  });

  it("does not poll for another login code after loading or expiry", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-08T00:00:00Z"));
    getUserLinkedMock.mockResolvedValue({
      data: { key: "single-request", expires_in: 1 },
    });
    const { el, vm } = await mountDialog();

    vm.openDialog();
    await flushAsync();
    expect(
      el.querySelector(".qrcode-vue-stub")?.getAttribute("data-value")
    ).toBe("web_single-request");
    expect(getUserLinkedMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(10_000);
    await nextTick();
    expect(getUserLinkedMock).toHaveBeenCalledTimes(1);
  });

  it("covers an expired code and refreshes only after user action", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-08T00:00:00Z"));
    getUserLinkedMock
      .mockResolvedValueOnce({ data: { key: "expired", expires_in: 1 } })
      .mockResolvedValueOnce({ data: { key: "fresh", expires_in: 60 } });
    const { el, vm } = await mountDialog();

    vm.openDialog();
    await flushAsync();
    await vi.advanceTimersByTimeAsync(1_000);
    await nextTick();

    expect(el.querySelector(".qrcode-blocker")).not.toBeNull();
    expect(el.querySelector(".qrcode-img")).toBeNull();
    expect(el.textContent).toContain("login.loginCodeExpired");
    expect(getUserLinkedMock).toHaveBeenCalledTimes(1);

    (el.querySelector(".qrcode-refresh") as HTMLButtonElement).click();
    await flushAsync();
    expect(
      el.querySelector(".qrcode-vue-stub")?.getAttribute("data-value")
    ).toBe("web_fresh");
    expect(el.querySelector(".qrcode-blocker")).toBeNull();
    expect(getUserLinkedMock).toHaveBeenCalledTimes(2);
  });

  it("requests a new code every time the dialog opens", async () => {
    getUserLinkedMock
      .mockResolvedValueOnce({ data: { key: "first", expires_in: 60 } })
      .mockResolvedValueOnce({ data: { key: "second", expires_in: 60 } });
    const { el, vm } = await mountDialog();

    vm.openDialog();
    await flushAsync();
    expect(
      el.querySelector(".qrcode-vue-stub")?.getAttribute("data-value")
    ).toBe("web_first");

    (el.querySelector(".dialog-close-stub") as HTMLButtonElement).click();
    await nextTick();
    expect(el.querySelector(".qrcode-vue-stub")).toBeNull();

    vm.openDialog();
    await flushAsync();
    expect(
      el.querySelector(".qrcode-vue-stub")?.getAttribute("data-value")
    ).toBe("web_second");
    expect(getUserLinkedMock).toHaveBeenCalledTimes(2);
  });

  it("ignores a pending response after the dialog closes", async () => {
    let resolveFirstRequest: ((value: unknown) => void) | undefined;
    getUserLinkedMock
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirstRequest = resolve;
          })
      )
      .mockResolvedValueOnce({ data: { key: "next-open", expires_in: 60 } });
    const { el, vm } = await mountDialog();

    vm.openDialog();
    await nextTick();
    (el.querySelector(".dialog-close-stub") as HTMLButtonElement).click();
    await nextTick();

    resolveFirstRequest?.({ data: { key: "stale", expires_in: 60 } });
    await flushAsync();
    expect(el.querySelector(".qrcode-vue-stub")).toBeNull();

    vm.openDialog();
    await flushAsync();
    expect(
      el.querySelector(".qrcode-vue-stub")?.getAttribute("data-value")
    ).toBe("web_next-open");
    expect(el.textContent).not.toContain("web_stale");
  });

  it("invalidates a pending response when the component unmounts", async () => {
    vi.useFakeTimers();
    let resolveRequest: ((value: unknown) => void) | undefined;
    getUserLinkedMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRequest = resolve;
        })
    );
    const { unmount, vm } = await mountDialog();

    vm.openDialog();
    await nextTick();
    unmount();
    resolveRequest?.({ data: { key: "stale", expires_in: 60 } });
    await flushAsync();

    expect(vi.getTimerCount()).toBe(0);
  });
});
