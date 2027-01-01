import { describe, it, expect, vi, afterEach } from "vitest";
import {
  commandGrammar,
  offlineTranscript,
  offlineVoice,
} from "@/webxr/offlineVoice";

const mock = vi.hoisted(() => ({
  load: null as null | (() => void),
  finish: null as null | ((event: unknown) => void),
  terminate: vi.fn(),
  stopLoading: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("vosk-browser", () => ({
  Model: class extends EventTarget {
    worker = { terminate: mock.stopLoading };
    ready = false;
    terminate = mock.terminate;
    on(event: string, fn: () => void) {
      if (event === "load")
        mock.load = () => {
          this.ready = true;
          fn();
        };
    }
    KaldiRecognizer = class {
      remove = mock.remove;
      on(event: string, fn: (event: unknown) => void) {
        if (event === "result") mock.finish = fn;
      }
    };
  },
}));

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  mock.load = mock.finish = null;
});

function microphone() {
  const close = vi.fn().mockResolvedValue(undefined),
    stop = vi.fn();
  const stream = { getTracks: () => [{ stop, addEventListener: vi.fn() }] };
  const getUserMedia = vi.fn().mockResolvedValue(stream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal(
    "AudioContext",
    class {
      resume = vi.fn().mockResolvedValue(undefined);
      audioWorklet = { addModule: vi.fn().mockResolvedValue(undefined) };
      createMediaStreamSource = () => ({ connect: vi.fn() });
      close = close;
    }
  );
  vi.stubGlobal(
    "AudioWorkletNode",
    class {
      port = { close: vi.fn() };
      disconnect = vi.fn();
    }
  );
  const result = (text: string) =>
    mock.finish?.({ event: "result", result: { text } });
  return { getUserMedia, stream, close, stop, result };
}

async function prepare() {
  const owner = new AbortController();
  const loading = offlineVoice(["放大", "缩小"], owner.signal);
  mock.load!();
  const listen = await loading;
  return { owner, listen };
}
describe("offline Mandarin voice commands", () => {
  it("limits the grammar and leaves unknown or ambiguous sounds unbound", () => {
    const words = JSON.parse(commandGrammar(["放大", "展示麓南校区"])!);
    expect(words).toContain("展示 路 南 校区");
    expect(words).toContain("[unk]");
    expect(words.filter((s: string) => s === "放大")).toHaveLength(1);
    expect(commandGrammar(["text with spaces"])).toBeUndefined();
    expect(commandGrammar(Array(101).fill("命令"))).toBeUndefined();
    expect(offlineTranscript("放大 [unk]", ["放大"])).toBe("");
    expect(offlineTranscript("展示 路 南 校区", ["展示麓南校区"])).toBe(
      "展示麓南校区"
    );
    expect(
      offlineTranscript("展示 路 南 校区", ["展示路南校区", "展示麓南校区"])
    ).toBe("展示 路 南 校区");
  });
  it("does not request audio to open the panel and stops a cancelled download", async () => {
    const mic = microphone();
    const owner = new AbortController();
    const pending = offlineVoice(["放大"], owner.signal);
    owner.abort();
    mock.load!();
    await expect(pending).rejects.toThrow();
    expect(mock.stopLoading).toHaveBeenCalledOnce();
    expect(mic.getUserMedia).not.toHaveBeenCalled();
  });
  it("releases a late permission grant even after closing the panel", async () => {
    const mic = microphone();
    const { owner, listen } = await prepare();
    expect(mic.getUserMedia).not.toHaveBeenCalled();
    const deferred = Promise.withResolvers<typeof mic.stream>();
    mic.getUserMedia.mockReturnValue(deferred.promise);
    const done = vi.fn();
    listen(done);
    await vi.waitFor(() => expect(mic.getUserMedia).toHaveBeenCalledOnce());
    owner.abort();
    deferred.resolve(mic.stream);
    await vi.waitFor(() => expect(mic.stop).toHaveBeenCalledOnce());
    expect(mic.close).toHaveBeenCalledOnce();
    expect(done).not.toHaveBeenCalled();
  });
  it.each([false, true])(
    "sends final results and tears down the stream (continuous %s)",
    async (repeat) => {
      const mic = microphone();
      const { owner, listen } = await prepare();
      const done = vi.fn();
      const stop = listen(done, repeat);
      await vi.waitFor(() => expect(mock.finish).toBeTypeOf("function"));
      mic.result("[unk]");
      mic.result("放大");
      mic.result("缩小");
      stop();
      mic.result("放大");
      owner.abort();
      expect(done.mock.calls).toEqual(
        repeat ? [["放大"], ["缩小"]] : [["放大"]]
      );
      expect(mock.terminate).toHaveBeenCalledOnce();
      expect(mock.remove).toHaveBeenCalledOnce();
      expect(mic.stop).toHaveBeenCalledOnce();
      expect(mic.close).toHaveBeenCalledOnce();
    }
  );
});
