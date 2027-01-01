import type { Object3D } from "three";
import type { Action } from "./lua";
import type { Point, World } from "./scene";

// Foundation/Common/Voice/VoiceCommandDatabase.cs. RokidVoiceManager registers
// the Mandarin phrase and its pronunciation. Internal keys are for scene data.
const mappings: [string, string, string][] = [
  ["openNext", "打开下一个", "da kai xia yi ge"],
  ["openFilm1", "打开第一个", "da kai di yi ge"],
  ["openFilm2", "打开第二个", "da kai di er ge"],
  ["openFilm3", "打开第三个", "da kai di san ge"],
  ["openFilm4", "打开第四个", "da kai di si ge"],
  ["openFilm5", "打开第五个", "da kai di wu ge"],
  ["scaleUp", "放大", "fang da"],
  ["scaleDown", "缩小", "suo xiao"],
  ["decompose", "分解", "fen jie"],
  ["reset", "还原", "huan yuan"],
  ["startRecord", "开始录制", "kai shi lu zhi"],
  ["rokid", "乐在其中", "le zai qi zhong"],
  ["nextStep", "下一步", "xia yi bu"],
  ["returnMain", "返回主界面", "fan hui zhu jie mian"],
  ["closeTooltip", "关闭说明卡", "guan bi shuo ming ka"],
  ["openTooltip", "显示说明卡", "xian shi shuo ming ka"],
  ["vertical", "垂直展示", "chui zhi zhan shi"],
  ["horizontal", "水平展示", "shui ping zhan shi"],
  ["hidden", "隐藏模式", "yin cang mo shi"],
  ["visible", "显示模式", "xian shi mo shi"],
  ["showYuelu", "展示岳麓山校区", "zhan shi yue lu shan xiao qu"],
  ["showLunan", "展示麓南校区", "zhan shi lu nan xiao qu"],
  ["showXiaoxiang", "展示潇湘校区", "zhan shi xiao xiang xiao qu"],
  ["showTianxin", "展示天心校区", "zhan shi tian xin xiao qu"],
  ["showXinglin", "展示杏林校区", "zhan shi xing lin xiao qu"],
  ["showKaifu", "展示开福校区", "zhan shi kai fu xiao qu"],
  ["goBack", "返回", "fan hui"],
  ["bgmOn", "打开背景音乐", "da kai bei jing yin yue"],
  ["bgmOff", "关闭背景音乐", "guan bi bei jing yin yue"],
  ["sandboxFxOn", "打开沙盘特效", "da kai sha pan te xiao"],
  ["sandboxFxOff", "关闭沙盘特效", "guan bi sha pan te xiao"],
  ["sandboxRotateOn", "打开沙盘旋转", "da kai sha pan xuan zhuan"],
  ["sandboxRotateOff", "关闭沙盘旋转", "guan bi sha pan xuan zhuan"],
  ["campusIntroOn", "打开校区介绍", "da kai xiao qu jie shao"],
  ["campusIntroOff", "关闭校区介绍", "guan bi xiao qu jie shao"],
  ["mockFace", "你真丑像怪物一样", "ni zhen chou xiang guai wu yi yang"],
  ["almostCrying", "哈哈哈他快哭了", "ha ha ha ta kuai ku le"],
  [
    "stopBullying",
    "你这样太过分了别再欺负他",
    "ni zhe yang tai guo fen le bie zai qi fu ta",
  ],
  [
    "carefulHeard",
    "老师来了小心被听到",
    "lao shi lai le xiao xin bei ting dao",
  ],
  ["stillResisting", "笑死我了还想反抗", "xiao si wo le hai xiang fan kang"],
  [
    "goCheck",
    "刚才有人说你东西被拿了要不要去看看",
    "gang cai you ren shuo ni dong xi bei na le yao bu yao qu kan kan",
  ],
  [
    "wishfulThinking",
    "作弊的骗子还想加入想得美",
    "zuo bi de pian zi hai xiang jia ru xiang de mei",
  ],
  [
    "tooMuch",
    "为什么不让她加入太过分了",
    "wei shen me bu rang ta jia ru tai guo fen le",
  ],
  [
    "ostracizing",
    "大家快看他们在搞孤立",
    "da jia kuai kan ta men zai gao gu li",
  ],
  [
    "whatsHappening",
    "那边好像出事了一起去看看",
    "na bian hao xiang chu shi le yi qi qu kan kan",
  ],
];
const labels = new Map(mappings.map(([key, label]) => [key, label]));
export const mandarinCommands = [...labels.values()];
const pinyin = new Map(mappings.map(([, label, sound]) => [sound, label]));
// VoiceMappings.getVoiceByKey preserves custom phrases.
const phrase = (key: string) => labels.get(key) ?? key;

export function registerVoice(
  point: Point,
  data: Record<string, unknown>,
  report: (message: string) => void
) {
  const text = typeof data.phrase === "string" ? data.phrase.trim() : "";
  const command =
    text || phrase(String(data.action ?? data.voice ?? "").trim());
  const uuid = String(data.uuid ?? "");
  if (!command.trim() || !uuid.trim()) {
    report("组件 voice 缺少口令或事件编号");
    return;
  }
  point.voices ??= new Map();
  if (typeof data.pinyin === "string" && data.pinyin.trim()) {
    point.pronunciations ??= new Map();
    point.pronunciations.set(
      data.pinyin.trim().toLowerCase().replace(/\s+/gu, " "),
      command
    );
  }
  // VoiceEffect replaces duplicate bindings on the same object.
  point.voices.set(command, {
    index: point.index,
    uuid,
    parameter: "",
    parameterKind: "StringParameter",
  });
}

function active(object: Object3D) {
  for (let node: Object3D | null = object; node; node = node.parent) {
    if (!node.visible) return false;
  }
  return true;
}

type Post = (action: Action) => void;

export function createVoiceCommands(world: World) {
  const listeners = new Map<string, { object: Object3D; action: Action }[]>();
  const aliases = new Map(pinyin);
  for (const { object, voices, pronunciations } of world.targets.values()) {
    pronunciations?.forEach((name, sound) => aliases.set(sound, name));
    if (!voices) continue;
    for (const [command, action] of voices) {
      const group = listeners.get(command);
      if (group) group.push({ object, action });
      else listeners.set(command, [{ object, action }]);
    }
  }

  const disabled = new Map<string, Set<string>>();
  const enabled = ({ action }: { action: Action }) =>
    !disabled.get(action.index)?.has(action.uuid);
  function dispatch(command: string, post: Post) {
    // VoiceEffect subscribes on enable and unsubscribes on disable. A C#
    // multicast event snapshots the active listeners before its first callback.
    const receivers = listeners
      .get(command)
      ?.filter((item) => enabled(item) && active(item.object));
    if (!receivers) return 0;
    for (const { action } of receivers) post(action);
    return receivers.length;
  }

  return {
    commands: [...listeners.keys()],
    setEnabled(index: string, uuid: string, on: boolean) {
      if (!disabled.has(index)) disabled.set(index, new Set());
      const blocked = disabled.get(index)!;
      if (on) blocked.delete(uuid);
      else blocked.add(uuid);
      return [...listeners.keys()].filter((text) =>
        listeners.get(text)!.some(enabled)
      );
    },
    send(text: string, post: Post) {
      return dispatch(listeners.has(text) ? text : phrase(text.trim()), post);
    },
    sendTranscript(text: string, post: Post) {
      // Custom phrases (including punctuation) take priority. Only account for
      // ASR word boundaries and sentence marks, never a substring or scene key.
      const raw = text.trim();
      if (listeners.has(raw)) return dispatch(raw, post);
      const sentence = raw.replace(/[。！？.!?，,、\s]+$/u, "");
      if (listeners.has(sentence)) return dispatch(sentence, post);
      const joined = sentence.replace(
        /(\p{Script=Han})[\s，,、]+(?=\p{Script=Han})/gu,
        "$1"
      );
      const sound = joined.toLowerCase().replace(/\s+/gu, " ");
      return dispatch(aliases.get(sound) ?? joined, post);
    },
  };
}

interface Recognition {
  lang: string;
  processLocally: boolean;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  abort(): void;
  onresult:
    | ((event: {
        resultIndex: number;
        results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
      }) => void)
    | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}
interface RecognitionConstructor {
  new (): Recognition;
  available?(options: {
    langs: string[];
    processLocally: true;
  }): Promise<string>;
}
// In continuous mode, non-empty finals are commands. An empty string marks
// end of capture; denial, timeout and device loss never trigger a command.
export type Listen = (
  done: (text: string) => void,
  continuous?: boolean
) => () => void;
const language = "zh-CN";

// Never install language packs or use a recognizer that may fall back to a service.
export async function localVoice(): Promise<Listen | undefined> {
  // Chromium's headless shell exposes the API but has no speech service.
  // Calling available() can terminate the renderer before a promise rejects.
  if (!window.isSecureContext || /\bHeadlessChrome\//.test(navigator.userAgent))
    return;
  const api = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  const Engine = api.SpeechRecognition ?? api.webkitSpeechRecognition;
  if (!Engine?.available || !("processLocally" in Engine.prototype)) return;
  try {
    if (
      (await Engine.available({ langs: [language], processLocally: true })) !==
      "available"
    )
      return;
  } catch {
    return;
  }
  // Only called by the microphone button. Never auto-restart after an end.
  return (done, continuous = false) => {
    const speech = new Engine();
    speech.lang = language;
    speech.continuous = continuous;
    speech.interimResults = false;
    speech.processLocally = true;
    if (speech.processLocally !== true) throw Error("本机识别不可用");
    let active = true;
    const detach = () => {
      active = false;
      speech.onresult = speech.onerror = speech.onend = null;
    };
    const finish = (text: string) => {
      if (!active) return;
      detach();
      done(text);
    };
    let next = 0;
    speech.onresult = (event) => {
      for (
        let i = Math.max(next, event.resultIndex);
        active && i < event.results.length;
        i++
      ) {
        const result = event.results[i];
        if (!result?.isFinal) break;
        next = i + 1;
        const text = result[0]?.transcript.trim();
        if (!text) continue;
        if (!continuous) return finish(text);
        done(text);
      }
    };
    speech.onerror = speech.onend = () => finish("");
    speech.start();
    return () => {
      if (!active) return;
      detach();
      speech.abort();
    };
  };
}
