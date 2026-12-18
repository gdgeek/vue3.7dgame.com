import { Model, type KaldiRecognizer } from "vosk-browser";
import { mandarinCommands, type Listen } from "./voice";

// The host opts into one trusted, same-origin model. Scene data can only
// contribute vocabulary. Never accept a model or worker URL from a scene.
const modelPath = "/webxr-voice/vosk-model-small-cn-0.22.tar.gz";

export function loadModel(signal: AbortSignal): Promise<Model> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const model = new Model(new URL(modelPath, location.origin).href, -1);
    // In vosk-browser 0.0.8 terminate() calls delete() on a model that may
    // not exist yet. Stop the loading worker directly on cancellation.
    const worker = (model as unknown as { worker?: Worker }).worker;
    let settled = false;
    const timer = window.setTimeout(fail, 45000);
    function fail() {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", fail);
      if (worker) worker.terminate();
      else model.terminate();
      reject(Error("无法初始化本机中文识别"));
    }
    signal.addEventListener("abort", fail, { once: true });
    model.addEventListener("error", fail, { once: true });
    model.on("load", () => {
      if (settled || signal.aborted) return;
      if (!model.ready) return fail();
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", fail);
      model.removeEventListener("error", fail);
      signal.addEventListener("abort", () => model.terminate(), { once: true });
      resolve(model);
    });
  });
}

export function commandGrammar(commands: string[]) {
  if (
    !commands.length ||
    commands.length > 100 ||
    commands.some((s) => !/^[\u4e00-\u9fff]{1,40}$/u.test(s))
  )
    return undefined;
  // Include the platform vocabulary even when a scene only has one command.
  // Otherwise the decoder forces unrelated speech into that one phrase.
  // These are whole words of the 0.22 CN graph; e.g. it has 岳麓山 but no 麓.
  const words =
    /岳麓山|潇湘|麓南|展示|校区|打开|关闭|背景音乐|沙盘|特效|旋转|介绍|放大|缩小|还原|分解|说明|显示|下一步|返回|主界面|./gu;
  const vocabulary = new Set([...mandarinCommands, ...commands]);
  return JSON.stringify([
    ...Array.from(vocabulary, (s) =>
      s.match(words)!.join(" ").replace("麓南", "路 南")
    ),
    "[unk]",
  ]);
}

export function offlineTranscript(raw: string, commands: string[]) {
  const text = raw.trim();
  if (!text || text.includes("[unk]")) return "";
  // Only the model needs this phonetic spelling. Do not override a user binding.
  const joined = text.replace(/\s/g, "");
  if (
    joined === "展示路南校区" &&
    commands.includes("展示麓南校区") &&
    !commands.includes(joined)
  )
    return "展示麓南校区";
  return text;
}

export async function offlineVoice(
  commands: string[],
  signal: AbortSignal
): Promise<Listen> {
  const model = await loadModel(signal);
  const grammar = commandGrammar(commands);
  return (done, continuous = false) => {
    signal.throwIfAborted();
    const audio = new AudioContext();
    let stream: MediaStream | undefined;
    let input: AudioWorkletNode | undefined;
    let recognizer: KaldiRecognizer | undefined;
    let closed = false;
    let timer: number | undefined;
    function stop() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      model.removeEventListener("error", failed);
      stream?.getTracks().forEach((track) => track.stop());
      if (input) {
        input.port.onmessage = null;
        input.port.close();
        input.disconnect();
      }
      void audio.close().catch(() => {});
      if (model.ready) recognizer?.remove();
    }
    function failed() {
      if (closed) return;
      stop();
      done("");
    }
    async function capture() {
      // Resume in the click handler. Permission is only requested here.
      const ready = audio.resume();
      await Promise.all([
        ready,
        audio.audioWorklet.addModule(
          new URL("./microphone.worklet.js", import.meta.url).href
        ),
      ]);
      if (closed) return;
      stream = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      if (closed) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      for (const track of stream.getTracks())
        track.addEventListener("ended", failed, { once: true });
      recognizer = new model.KaldiRecognizer(audio.sampleRate, grammar);
      recognizer.on("error", failed);
      recognizer.on("result", (message) => {
        if (closed || message.event !== "result") return;
        const text = offlineTranscript(message.result.text, commands);
        if (!text) return;
        if (!continuous) stop();
        done(text);
      });
      input = new AudioWorkletNode(audio, "webxr-input", {
        numberOfOutputs: 0,
        channelCount: 1,
        channelCountMode: "explicit",
      });
      input.onprocessorerror = failed;
      input.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        if (!closed) recognizer?.acceptWaveformFloat(data, audio.sampleRate);
      };
      audio.createMediaStreamSource(stream).connect(input);
      if (!continuous) timer = window.setTimeout(failed, 12000);
    }
    signal.addEventListener("abort", stop, { once: true });
    model.addEventListener("error", failed);
    void capture().catch(failed);
    return stop;
  };
}
