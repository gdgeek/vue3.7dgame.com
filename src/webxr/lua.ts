import { lua, lauxlib, lualib, to_luastring as bytes } from "fengari";
import host from "./host.lua?raw";
import type { EffectOperation } from "./effects";

export interface Script {
  index: string;
  source: string;
  events: unknown;
  receiver?: "star" | "candy";
}
export interface Action {
  index: string;
  uuid: string;
  parameter?: string;
  parameterKind?: "StringParameter" | "NullParameter";
  name?: string;
  voice?: boolean;
}
export type RuntimeInput =
  | {
      type: "load";
      scripts: Script[];
      voiceBindings?: Pick<Action, "index" | "uuid">[];
    }
  | { type: "post"; action: Action }
  | { type: "complete"; id: number; value?: unknown }
  | { type: "dispose" }
  | { type: "ping" };
export type RuntimeOutput =
  | { type: "log" | "error" | "fatal"; message: string }
  | { type: "command"; command: EffectOperation }
  | { type: "task"; task: EffectOperation; id: number }
  | { type: "voice"; index: string; uuid: string; enabled: boolean }
  | { type: "cancel"; id: number }
  | { type: "ready" | "pong" | "disposed" };

type State = ReturnType<typeof lauxlib.luaL_newstate>;

// Only data crosses the host boundary. No Lua-to-JS object interop.
function push(l: State, value: unknown, depth = 0): void {
  if (depth > 24) throw Error("Lua input nesting limit");
  if (typeof value === "number") return lua.lua_pushnumber(l, value);
  if (typeof value === "boolean") return lua.lua_pushboolean(l, value);
  if (typeof value === "string") {
    lua.lua_pushstring(l, bytes(value));
    return;
  }
  if (!value || typeof value !== "object") return lua.lua_pushnil(l);
  lua.lua_createtable(l, 0, 0);
  if (Array.isArray(value)) {
    value.forEach((v, i) => {
      push(l, v, depth + 1);
      lua.lua_rawseti(l, -2, i + 1);
    });
  } else {
    for (const [k, v] of Object.entries(value)) {
      push(l, v, depth + 1);
      lua.lua_setfield(l, -2, bytes(k));
    }
  }
}

function read(
  l: State,
  index: number,
  budget = { left: 4096 },
  depth = 0
): unknown {
  if (depth > 16 || --budget.left < 0) throw Error("Lua output limit");
  const i = lua.lua_absindex(l, index);
  switch (lua.lua_type(l, i)) {
    case lua.LUA_TBOOLEAN:
      return lua.lua_toboolean(l, i);
    case lua.LUA_TNUMBER:
      return lua.lua_tonumber(l, i);
    case lua.LUA_TSTRING:
      return lua.lua_tojsstring(l, i);
    case lua.LUA_TUSERDATA:
      return lua.lua_touserdata(l, i)?.value ?? null;
    case lua.LUA_TTABLE: {
      const fields: Record<string, unknown> = Object.create(null);
      const items: unknown[] = [];
      let object = false;
      lua.lua_pushnil(l);
      while (lua.lua_next(l, i)) {
        const v = read(l, -1, budget, depth + 1);
        if (lua.lua_type(l, -2) === lua.LUA_TNUMBER) {
          const key = lua.lua_tonumber(l, -2);
          if (!Number.isInteger(key) || key < 1 || key > 4096)
            throw Error("Invalid Lua array index");
          items[key - 1] = v;
        } else if (lua.lua_type(l, -2) === lua.LUA_TSTRING) {
          object = true;
          fields[lua.lua_tojsstring(l, -2)!] = v;
        }
        lua.lua_pop(l, 1);
      }
      return object ? fields : items;
    }
    default:
      return null;
  }
}

/** One isolated state per preview. Only the trusted adapter can see load/debug. */
export function createLuaRuntime(send: (message: RuntimeOutput) => void) {
  const l = lauxlib.luaL_newstate();
  const check = (status: number) => {
    if (status !== lua.LUA_OK) {
      const detail = lua.lua_tojsstring(l, -1);
      lua.lua_settop(l, 0);
      throw Error(detail || "Lua VM error");
    }
  };
  const call = (name: string, ...args: unknown[]) => {
    lua.lua_getglobal(l, bytes(name));
    args.forEach((v) => push(l, v));
    check(lua.lua_pcall(l, args.length, 0, 0));
  };
  for (const lib of [
    "base",
    "table",
    "string",
    "math",
    "utf8",
    "coroutine",
    "debug",
  ]) {
    lauxlib.luaL_requiref(
      l,
      bytes(lib === "base" ? "_G" : lib),
      lualib["luaopen_" + lib],
      true
    );
    lua.lua_pop(l, 1);
  }
  // Only host.lua can allocate event parameters. Store a scalar for effects
  // that forward it back to the renderer, never a reference to a host object.
  lua.lua_pushjsfunction(l, (state) => {
    const value = lua.lua_tojsstring(state, 1);
    lua.lua_newuserdata(state, 0).value = value;
    return 1;
  });
  lua.lua_setglobal(l, bytes("new_event_parameter"));
  // EventManager.ReadPreviewActionData also handles forwarded ActionData.
  lua.lua_pushjsfunction(l, (state) => {
    const raw = lua.lua_tojsstring(state, 1);
    if (!raw) return 0;
    try {
      const name = JSON.parse(raw)?.action;
      if (typeof name === "string") {
        push(state, name);
        return 1;
      }
    } catch {
      /* Plain string parameter */
    }
    return 0;
  });
  lua.lua_setglobal(l, bytes("preview_action_name"));
  let emitted = 0;
  lua.lua_pushjsfunction(l, (state) => {
    if (++emitted > 4096) throw Error("Lua event limit");
    const kind = lua.lua_tojsstring(state, 1);
    const data = read(state, 2) as Record<string, unknown>;
    if (kind === "command")
      send({ type: "command", command: data as unknown as EffectOperation });
    else if (kind === "task")
      send({
        type: "task",
        id: Number(data.id),
        task: data.task as EffectOperation,
      });
    else if (kind === "voice")
      send({
        type: "voice",
        index: String(data.index),
        uuid: String(data.uuid),
        enabled: data.enabled === true,
      });
    else if (kind === "cancel") send({ type: "cancel", id: Number(data.id) });
    else if (kind === "error" || kind === "log")
      send({ type: kind, message: String(data.message).slice(0, 1000) });
    return 0;
  });
  lua.lua_setglobal(l, bytes("emit"));
  check(lauxlib.luaL_loadstring(l, bytes(host)));
  check(lua.lua_pcall(l, 0, 0, 0));
  let closed = false;
  function dispose() {
    if (closed) return;
    closed = true;
    emitted = 0;
    try {
      call("shutdown");
    } finally {
      lua.lua_close(l);
    }
  }
  return {
    accept(message: RuntimeInput) {
      if (closed) return;
      emitted = 0;
      switch (message.type) {
        case "load":
          for (const { index, source, events, receiver } of message.scripts) {
            call("setup", index, source, events, receiver);
          }
          call("start");
          if (message.voiceBindings?.length)
            call("check_voice", message.voiceBindings);
          send({ type: "ready" });
          break;
        case "post": {
          const { index, uuid, parameter, name, parameterKind } =
            message.action;
          call(
            "post",
            index,
            uuid,
            parameter,
            name,
            parameterKind,
            message.action.voice
          );
          call("refresh_voice");
          break;
        }
        case "complete":
          call("complete", message.id, message.value);
          call("refresh_voice");
          break;
        case "dispose":
          dispose();
          send({ type: "disposed" });
          break;
        case "ping":
          send({ type: "pong" });
          break;
      }
    },
    dispose,
  };
}
