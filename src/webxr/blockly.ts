import {
  isRecord,
  normalizeUnityPreviewData,
} from "@/utils/unityPreviewPayload";
import {
  normalizeUnityPreviewMetaLua,
  normalizeUnityPreviewVerseLua,
} from "@/utils/unityPreviewLua";

type Row = Record<string, unknown>;
type Scope = "meta" | "verse";
const invalid = (): never => {
  throw Error("无法完整恢复 Blockly 脚本");
};
const row = (value: unknown): Row => (isRecord(value) ? value : invalid());
const optional = (v: unknown) => (v == null ? {} : row(v));
const name = (v: unknown): string =>
  typeof v === "string" && v.length > 0 ? v : invalid();
const numeric = (v: unknown): string =>
  typeof v === "number" && Number.isFinite(v) ? String(v) : invalid();
const count = (v: unknown): number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 256
    ? v
    : invalid();
// A workspace may contain quotes, backslashes, Unicode and line breaks.
// Use decimal escapes for control characters, never interpolate identifiers.
function quote(v: unknown) {
  if (typeof v !== "string") return invalid();
  return (
    '"' +
    v.replace(
      /["\\\x00-\x1f\x7f]/g,
      (c) => "\\" + c.charCodeAt(0).toString().padStart(3, "0")
    ) +
    '"'
  );
}
const binary = new Map(
  Object.entries({
    logic_compare: {
      EQ: "==",
      NEQ: "~=",
      LT: "<",
      LTE: "<=",
      GT: ">",
      GTE: ">=",
    },
    logic_operation: { AND: "and", OR: "or" },
    math_arithmetic: {
      ADD: "+",
      MINUS: "-",
      MULTIPLY: "*",
      DIVIDE: "/",
      POWER: "^",
    },
  }).map(([type, ops]) => [type, new Map(Object.entries(ops))])
);

// Legacy saves use the platform's Blockly serialization. Compile only the
// complete, supported graph. No workspace JS or user-defined generator runs.
export function compileWorkspace(raw: unknown, scope: Scope) {
  const state = row(normalizeUnityPreviewData(raw));
  const roots = row(state.blocks).blocks;
  if (!Array.isArray(roots) || !roots.length || roots.length > 4096)
    return invalid();
  const variables = new Map<string, string>(),
    functions = new Map<string, string>();
  const references = new Set<string>();
  for (const varRow of Array.isArray(state.variables) ? state.variables : []) {
    const id = name(row(varRow).id);
    if (variables.has(id) || variables.size >= 4096) invalid();
    variables.set(id, "var_" + variables.size);
  }
  for (const entry of roots) {
    const def = row(entry);
    if (def.type !== "procedures_defnoreturn") continue;
    const key = name(row(def.fields).NAME);
    if (functions.has(key) || def.extraState != null) invalid();
    functions.set(key, "proc_" + functions.size);
  }
  let remaining = 4096;
  function visit(b: Row, depth: number, expression: boolean): string {
    if (
      --remaining < 0 ||
      depth > 96 ||
      b.enabled === false ||
      b.disabled ||
      b.disabledReasons != null
    )
      invalid();
    const type = name(b.type),
      f = optional(b.fields),
      ports = optional(b.inputs),
      extra = optional(b.extraState);
    const used = new Set<string>();
    function input(key: string, expr = true, fallback?: string): string {
      used.add(key);
      const slot = optional(ports[key]),
        child = slot.block ?? slot.shadow;
      if (child == null) return fallback ?? invalid();
      return expr
        ? visit(row(child), depth + 1, true)
        : stack(child, depth + 1);
    }
    const body = (key: string) => input(key, false, "");
    const variable = () => variables.get(name(row(f.VAR).id)) ?? invalid();
    const subtitle =
      f.SUBTITLE === "show" || f.SUBTITLE === "hide"
        ? "," + quote(f.SUBTITLE)
        : "";
    const fieldNumber = (key: string, fallback: number, max: number) =>
      numeric(Math.max(0, Math.min(max, Number(f[key] ?? fallback))));
    function value() {
      if (b.next != null) invalid();
      const binaryOps = binary.get(type);
      if (binaryOps) {
        const op = binaryOps.get(name(f.OP)) ?? invalid();
        return "(" + input("A") + " " + op + " " + input("B") + ")";
      }
      switch (type) {
        case "math_number": {
          // Lua raises to a power before applying unary minus.
          const n = numeric(f.NUM);
          return n.startsWith("-") ? "(" + n + ")" : n;
        }
        case "text":
          return quote(f.TEXT);
        case "logic_boolean":
          return f.BOOL === "TRUE"
            ? "true"
            : f.BOOL === "FALSE"
              ? "false"
              : invalid();
        case "variables_get":
          return variable();
        case "module_to_transform_data":
          return "CS.MLua.Point.ToTransformData(" + input("entity") + ")";
        case "play_sound_task":
        case "play_video_task": {
          const kind = type === "play_sound_task" ? "sound" : "video";
          return "_G." + kind + ".play_task(" + input(kind) + subtitle + ")";
        }
        case "entity":
        case "video_entity":
        case "text_entity":
        case "picture_entity":
        case "sound_entity":
        case "polygen_entity": {
          const field = type.split("_")[0]!;
          const id = f[field.charAt(0).toUpperCase() + field.slice(1)];
          if (typeof id !== "string") return invalid();
          references.add(id);
          return "_G.helper.handler(index," + quote(id) + ")";
        }
        case "text_isEmpty":
          return "(#(" + input("VALUE") + ")==0)";
        case "text_indexOf":
          if (f.END !== "FIRST") invalid();
          return (
            "(string.find(" +
            input("VALUE") +
            "," +
            input("FIND") +
            ",1,true) or 0)"
          );
        case "vector3_data":
          return (
            "CS.UnityEngine.Vector3(" +
            ["X", "Y", "Z"].map((k) => input(k)).join(",") +
            ")"
          );
        case "transform_data":
          return (
            "CS.MLua.Transform(" +
            ["position", "rotate", "scale"].map((k) => input(k)).join(",") +
            ")"
          );
        case "task-tween":
        case "task-tween-to-data": {
          const data = type === "task-tween-to-data";
          const time = ports.Time ? input("Time") : numeric(f.Time);
          return (
            "_G.tween." +
            (data ? "to_data" : "to_object") +
            "(" +
            input("From") +
            "," +
            input(data ? "Transform" : "To") +
            "," +
            time +
            "," +
            quote(f.Easy) +
            ")"
          );
        }
        case "sleep_task":
          return "_G.task.sleep(" + input("Time") + ")";
        case "lists_create_with":
          return (
            "{" +
            Array.from({ length: count(extra.itemCount) }, (_, i) =>
              input("ADD" + i)
            ).join(",") +
            "}"
          );
        case "task_array":
          if (!["LIST", "SET"].includes(String(f.ArrayType))) invalid();
          return (
            "_G.task.array(" +
            quote(f.ArrayType) +
            "," +
            input("TaskArray") +
            ")"
          );
        case "task_circle":
          return (
            "_G.task.circle(" +
            numeric(f.Times) +
            "," +
            input("TaskArray") +
            ")"
          );
        default:
          return invalid();
      }
    }
    function statement(): string {
      switch (type) {
        case "game_reset":
          return "_G.managers.game_reset(parameter)";
        case "game_add_score":
          return (
            "_G.managers.game_add_score(" + numeric(f.Score) + ",parameter)"
          );
        case "game_countdown":
          return (
            "_G.managers.game_countdown(" + numeric(f.Seconds) + ",parameter)"
          );
        case "set_emote":
          return (
            "_G.polygen.set_emote(" +
            input("polygen") +
            "," +
            quote(f.emote) +
            ")"
          );
        case "variables_set":
          return variable() + " = " + input("VALUE");
        case "text_append":
          return (
            variable() +
            " = tostring(" +
            variable() +
            ") .. tostring(" +
            input("TEXT") +
            ")"
          );
        case "controls_repeat_ext":
          return (
            "for loop_i=1," + input("TIMES") + " do\n" + body("DO") + "end"
          );
        case "controls_if": {
          let code = "";
          for (let i = 0; i <= count(extra.elseIfCount ?? 0); i++)
            code +=
              (i ? "elseif " : "if ") +
              input("IF" + i) +
              " then\n" +
              body("DO" + i);
          if (extra.hasElse || ports.ELSE) code += "else\n" + body("ELSE");
          return code + "end";
        }
        case "procedures_defnoreturn":
          if (depth || b.next) invalid();
          return (
            "function " +
            (functions.get(name(f.NAME)) ?? invalid()) +
            "()\n" +
            body("STACK") +
            "end"
          );
        case "procedures_callnoreturn":
          if (extra.params != null) invalid();
          return (functions.get(name(extra.name)) ?? invalid()) + "()";
        case "run_task":
          return "_G.task.execute(" + input("content") + ")";
        case "play_sound":
        case "play_video":
        case "stop_video":
        case "stop_sound":
        case "pause_video":
        case "pause_sound":
        case "autoplay_video":
        case "autoplay_sound": {
          const kind = type.endsWith("sound") ? "sound" : "video";
          const op = type.startsWith("autoplay")
            ? "auto_play"
            : type.split("_")[0];
          const args = input(kind) + (op === "play" ? subtitle : "");
          if (op === "play" && f.sync === "TRUE")
            return "_G.task.execute(_G." + kind + ".play_task(" + args + "))";
          return "_G." + kind + "." + op + "(" + args + ")";
        }
        case "show_subtitle":
          return (
            "_G.sound.show_subtitle(" +
            input("TEXT") +
            "," +
            input("SECONDS", true, "0") +
            ")"
          );
        case "hide_subtitle":
          return "_G.sound.hide_subtitle()";
        case "subtitle_display_mode":
          return "_G.sound.subtitle_mode(" + (f.MODE === "stack") + ")";
        case "set_palm_model":
          return (
            "_G.point.set_palm_model(" +
            input("polygen") +
            "," +
            quote(f.HAND === "left" ? "left" : "right") +
            ")"
          );
        case "clear_palm_model":
          return (
            "_G.point.clear_palm_model(" +
            quote(f.HAND === "left" ? "left" : "right") +
            ")"
          );
        case "node_motion":
          return (
            "_G.point.set_float(" +
            input("entity") +
            "," +
            (f.MOTION === "stopFloat"
              ? "0,0"
              : fieldNumber("AMPLITUDE", 1, 1e6) +
                "," +
                fieldNumber("PERIOD", 3, 1e6)) +
            ")"
          );
        case "video_black_key":
        case "play_particle":
        case "exhibit_hologram": {
          const target = input("entity");
          let key =
            type === "video_black_key"
              ? f.KEY === "on"
                ? "videoKeyOn"
                : "videoKeyOff"
              : type === "exhibit_hologram"
                ? name(f.ACTION)
                : name(f.PRESET);
          if (key === "flowOn" || key === "flowOff")
            return (
              "_G.point.set_flow_glow(" +
              target +
              "," +
              (key === "flowOn") +
              "," +
              quote(f.FLOW_COLOR ?? "#ffb65f") +
              "," +
              fieldNumber("FLOW_BRIGHTNESS", 100, 100) +
              ")"
            );
          const presets = new Map([
            ["hologramOn", "on"],
            ["hologramOff", "off"],
            ["tubeRimsOn", "rims"],
            ["tubeRimsOff", "clear"],
            ["exhibitFade", "fade"],
            ["exhibitReset", "reset"],
          ]);
          const exhibit = type === "exhibit_hologram" ? key : presets.get(key);
          if (exhibit)
            key =
              "exhibit:" +
              exhibit +
              ":" +
              (exhibit === "reset" ? 0 : fieldNumber("AT", 0, 3600)) +
              ":" +
              (exhibit === "clear" || exhibit === "reset"
                ? 0
                : fieldNumber("DURATION", 0, 60));
          return "_G.point.play_particle(" + target + "," + quote(key) + ")";
        }
        case "start_parallel_loop":
          return (
            "start_parallel_loop(" +
            quote(name(f.NAME).trim()) +
            "," +
            input("DELAY", true, "0") +
            ",function()\n" +
            body("BODY") +
            "end)"
          );
        case "stop_parallel_loop":
          return "stop_parallel_loop(" + quote(name(f.NAME).trim()) + ")";
        case "play_animation":
          return (
            "_G.polygen.play_animation(" +
            input("polygen") +
            "," +
            quote(f.animation) +
            ")"
          );
        case "visual_execute": {
          const effect = f.EFFECT;
          let extraArgs = "";
          if (effect === "scale" || effect === "fade")
            extraArgs =
              "," + fieldNumber("DURATION", 0.5, 12.7) + "," + quote(effect);
          if (effect === "dissolve") {
            const direction = Number(f.DISSOLVE_DIRECTION ?? 0);
            const reverse = [4, 3, 5, 1, 0, 2][direction];
            if (reverse === undefined) return invalid();
            extraArgs =
              "," +
              fieldNumber("DISSOLVE_DURATION", 1.5, 12.7) +
              ',"dissolve",' +
              numeric(direction) +
              "," +
              reverse;
          }
          return (
            "_G.point.set_visual(" +
            input("entity") +
            "," +
            input("bool") +
            extraArgs +
            ")"
          );
        }
        case "output_event":
          return (
            "_G.event.trigger(index," + quote(name(f.Output)) + ",parameter)"
          );
        case "output_signal": {
          const dest = row(JSON.parse(name(f.Output)));
          return (
            "_G.event.signal(" +
            quote(name(dest.index)) +
            "," +
            quote(name(dest.uuid)) +
            ")"
          );
        }
        case "destroy_trigger":
        case "voice_trigger":
        case "conditional_voice_trigger":
        case "video_ended":
        case "sound_ended": {
          if (depth || scope !== "meta" || b.next) return invalid();
          const id =
            type === "destroy_trigger"
              ? "destroy"
              : type === "video_ended"
                ? "video-ended:" + name(f.Video)
                : type === "sound_ended"
                  ? "sound-ended:" + name(f.Sound)
                  : name(f.Voice);
          const guard = "meta[" + quote("allow:" + id) + "]";
          const conditional = type === "conditional_voice_trigger";
          return (
            (conditional
              ? guard +
                "=function() return " +
                input("WHEN", true, "true") +
                " end\n"
              : "") +
            "meta[" +
            quote("@" + id) +
            "]=function(parameter)\n" +
            (conditional ? "if not " + guard + "() then return end\n" : "") +
            "is_playing=true\n" +
            body("content") +
            "is_playing=false\nend"
          );
        }
        case "init_trigger":
          if (depth || scope !== "meta" || b.next) invalid();
          return (
            'meta["@init"] = function()\nprint("@init")\n' +
            body("content") +
            "end"
          );
        case "action_trigger":
        case "meta_action":
        case "input_signal": {
          const signal = type === "input_signal";
          if (depth || b.next || signal !== (scope === "verse")) invalid();
          const id = name(signal ? f.Event : f.Action);
          return (
            scope +
            "[" +
            quote((signal ? "#" : "@") + id) +
            "] = function(parameter)\nis_playing = true\nprint(" +
            quote(id) +
            ")\n" +
            body("content") +
            "is_playing = false\nend"
          );
        }
        default:
          return invalid();
      }
    }
    const result = expression ? value() : statement();
    if (Object.keys(ports).some((key) => !used.has(key))) invalid();
    return result;
  }
  function stack(start: unknown, depth: number) {
    const parts: string[] = [];
    for (let cursor = start; cursor != null; ) {
      const block = row(cursor);
      parts.push(visit(block, depth, false));
      cursor =
        block.next == null ? undefined : (row(block.next).block ?? invalid());
    }
    return parts.join("\n") + "\n";
  }
  const definitions = roots.filter((b) => b.type === "procedures_defnoreturn");
  const program = roots.filter((b) => b.type !== "procedures_defnoreturn");
  const source = [...definitions, ...program].map((b) => stack(b, 0)).join("");
  if (source.length > 512000) invalid();
  return { source, references };
}

export function previewSource(
  scope: Scope,
  saved: string,
  raw: unknown,
  report: (m: string) => void,
  hasNode?: (id: string) => boolean
) {
  const normalize =
    scope === "meta"
      ? normalizeUnityPreviewMetaLua
      : normalizeUnityPreviewVerseLua;
  if (!raw || (saved.trim() && saved.trim() !== normalize("").trim()))
    return saved;
  try {
    const workspace = normalizeUnityPreviewData(raw);
    if (
      isRecord(workspace) &&
      (!workspace.blocks ||
        (isRecord(workspace.blocks) &&
          (workspace.blocks.blocks === undefined ||
            (Array.isArray(workspace.blocks.blocks) &&
              !workspace.blocks.blocks.length))))
    )
      return saved;
    const { source, references } = compileWorkspace(workspace, scope);
    if (references.has("")) report("积木引用的节点标识为空，无法定位目标");
    if (hasNode && [...references].some((id) => id && !hasNode(id)))
      report("积木引用了不存在的实体节点");
    return normalize(source);
  } catch {
    report("未能从 Blockly 完整恢复 Lua，已保留原脚本");
    return saved;
  }
}
