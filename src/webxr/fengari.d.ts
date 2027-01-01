declare module "fengari" {
  type State = object;
  type Bytes = Uint8Array;
  export function to_luastring(s: string): Bytes;
  export const lua: {
    LUA_OK: number;
    LUA_TBOOLEAN: number;
    LUA_TNUMBER: number;
    LUA_TSTRING: number;
    LUA_TTABLE: number;
    LUA_TUSERDATA: number;
    lua_newuserdata(l: State, size: number): Record<string, unknown>;
    lua_touserdata(l: State, i: number): Record<string, unknown> | null;
    lua_pop(l: State, n: number): void;
    lua_settop(l: State, n: number): void;
    lua_absindex(l: State, i: number): number;
    lua_type(l: State, i: number): number;
    lua_toboolean(l: State, i: number): boolean;
    lua_tonumber(l: State, i: number): number;
    lua_tojsstring(l: State, i: number): string | null;
    lua_next(l: State, i: number): number;
    lua_pushnil(l: State): void;
    lua_pushstring(l: State, s: Bytes): void;
    lua_pushnumber(l: State, n: number): void;
    lua_pushboolean(l: State, b: boolean): void;
    lua_pushjsfunction(l: State, f: (l: State) => number): void;
    lua_setglobal(l: State, k: Bytes): void;
    lua_getglobal(l: State, k: Bytes): void;
    lua_createtable(l: State, array: number, map: number): void;
    lua_setfield(l: State, i: number, key: Bytes): void;
    lua_rawseti(l: State, i: number, key: number): void;
    lua_pcall(l: State, n: number, r: number, e: number): number;
    lua_close(l: State): void;
  };
  export const lauxlib: {
    luaL_newstate(): State;
    luaL_loadstring(l: State, source: Bytes): number;
    luaL_requiref(l: State, name: Bytes, open: unknown, global: boolean): void;
  };
  export const lualib: Record<string, unknown>;
}
