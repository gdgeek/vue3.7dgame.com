-- WebXR preview semantics from 7DGame's Script.cs, verse/model.lua and EventManager.cs.
-- Only the trusted adapter sees the VM, the coroutine library and the JS bridge.
local instances, order, pending = {}, {}, {}
local serial = 0
local signal
local disposed = false
local workers = setmetatable({}, {__mode = "k"})
local cancelled = {}
local function cancel(token)
    token.stopped = true
    for id in pairs(token.tasks) do
        pending[id] = nil
        emit("cancel", {id = id})
    end
    token.tasks = {}
end
-- String methods also resolve through the VM's string metatable.
string.dump = nil

local function report(message)
    emit("error", {message = tostring(message)})
end

-- A script resumes only on completion of its own leaf task or of all SET children.
-- Start branches eagerly so commands preceding the first wait are synchronous.
local function spawn(body, done, token)
    token = token or workers[coroutine.running()]
    local thread = coroutine.create(body)
    workers[thread] = token
    local function resume(value)
        if token and token.stopped then return end
        debug.sethook(thread, function() error("Lua instruction limit", 0) end, "", 200000)
        local ok, wait = coroutine.resume(thread, value)
        if not ok then
            if wait ~= cancelled then report(wait) end
        elseif coroutine.status(thread) ~= "dead" then
            wait(resume)
            return
        end
        if done then done() end
    end
    resume()
end

local function parallel(items, execute)
    local remaining, wake = 0, nil
    local function finished()
        remaining = remaining - 1
        if remaining == 0 and wake then wake() end
    end
    for _, item in ipairs(items) do
        remaining = remaining + 1
        spawn(function() execute(item) end, finished)
    end
    if remaining > 0 then
        coroutine.yield(function(resume) wake = resume end)
    end
end

-- Script.post polls logic.isOver() on the receiving instance. A coroutine
-- can keep running after the sender returns. Reentrant calls share this flag.
local function settle()
    local changed
    repeat
        changed = false
        for _, script in ipairs(order) do
            if script.waiters and not script.env.is_playing then
                local waiting = script.waiters
                script.waiters = nil
                for _, resume in ipairs(waiting) do resume() end
                changed = true
            end
        end
    until not changed
end

function complete(id, value)
    local resume = pending[id]
    if resume then
        pending[id] = nil
        resume(value)
        settle()
    end
end

local function leaf(op)
    return function(...) return {op = op, args = {...}} end
end

local function command(op)
    return function(...) emit("command", {op = op, args = {...}}) end
end

local function execute(task)
    if not task then return end
    if task.op == "SET" then
        parallel(task.items, execute)
    elseif task.op == "LIST" then
        for _, child in ipairs(task.items) do execute(child) end
    elseif task.op == "circle" then
        local i = 0
        while task.times <= 0 or i < task.times do
            local before = serial
            for _, child in ipairs(task.items) do execute(child) end
            i = i + 1
            if task.times <= 0 and serial == before then execute({op="sleep", args={0}}) end
        end
    elseif task.op == "system" then
        if task.key == "system:log" then
            emit("log", {message = tostring(task.argument)})
        end
    elseif task.op == "event" then
        signal(task.input.index, task.input.uuid, task.argument)
    else
        if disposed then return end
        local token = workers[coroutine.running()]
        return coroutine.yield(function(resume)
            serial = serial + 1
            local id = serial
            if token then
                token.yields = token.yields + 1
                token.tasks[id] = true
            end
            pending[id] = function(value)
                if token then token.tasks[id] = nil end
                resume(value)
            end
            emit("task", {id = id, task = task})
        end)
    end
end

local function initialize(script)
    if script.initialized then return end
    script.initialized = true
    local env = script.env
    if script.scene and env.verse["#init"] then
        spawn(env.verse["#init"])
        env.is_playing = false
    end
    if env.meta["@init"] then
        spawn(env.meta["@init"])
        env.is_playing = false
    end
end

local function invoke(route)
    if route.candy then
        -- Candy.post("touch") runs concurrently with any bound scripts.
        command("candy.touch")(route.candy)
        execute(leaf("sleep")(2))
        return
    end
    local script, key = route.script, route.key
    initialize(script)
    local function call(fn)
        if not fn then return end
        local ok, err = pcall(fn, route.parameter)
        if ok then return end
        -- The Unity preview retries a post once for a missing numeric global.
        local name = tostring(err):match("nil value %(global '([^']+)'%)")
        if not name then error(err, 0) end
        script.env[name] = 0
        fn(route.parameter)
    end
    local function dispatch(fn)
        if fn then spawn(function() call(fn) end) end
    end
    if script.scene then dispatch(script.env.verse[key]) end
    dispatch(script.env.meta[key])
    if script.env.is_playing then
        coroutine.yield(function(resume)
            script.waiters = script.waiters or {}
            table.insert(script.waiters, resume)
        end)
    end
end

local function resolve(script, key, name)
    if not script then return end
    local env = script.env
    local function has(k)
        return k ~= "@init" and k ~= "#init" and k ~= "@destroy" and not tostring(k):match("^allow:") and (env.meta[k] or (script.scene and env.verse[k]))
    end
    if has(key) then return key end
    if not name or name == "" then return end
    local trimmed = name:match("^%s*(.-)%s*$")
    local bare = trimmed:gsub("^[@#]", "")
    for _, candidate in ipairs({trimmed, "@" .. bare, "#" .. bare}) do
        if has(candidate) then return candidate end
    end
    local only
    for _, handlers in ipairs({env.meta, env.verse}) do
        for k, fn in pairs(handlers) do
            if has(k) and type(fn) == "function" then
                if only and only ~= k then return end
                only = k
            end
        end
    end
    return only
end

local function trigger(index, uuid, parameter)
    local scene = instances[""]
    if scene then invoke({script = scene, key = "#" .. index .. ":" .. uuid, parameter = parameter}) end
end

signal = function(index, uuid, parameter, name, picked)
    if not name and type(parameter) == "string" and parameter:match("^%s*{") then
        name = preview_action_name(parameter)
    end
    local model, scene = instances[index], instances[""]
    local routes = {}
    local function add(script, key)
        if key then
            routes[#routes + 1] = {script = script, key = key, parameter = parameter}
        end
    end
    if model and index ~= "" then
        if model.receiver == "candy" and uuid == "touch" and not picked then
            routes[#routes + 1] = {candy = index}
        end
        local action, input = "@" .. uuid, "#" .. uuid
        local resolved = resolve(model, action, name)
        if action ~= "@destroy" and action ~= "@init" then add(model, action) end
        -- EventsHandler forwards mapped prefab inputs to the prefab receiver, which
        -- completes immediately. The @ handler and scene routes still run.
        if model.inputs[uuid] and not model.receiver then add(model, input) end
        if resolved then
            if resolved ~= action then add(model, resolved) end
        else
            local fallback = resolve(model, input, name)
            if fallback ~= input or not model.inputs[uuid] then add(model, fallback) end
        end
    end
    add(scene, resolve(scene, "#" .. index .. ":" .. uuid, name)
        or resolve(scene, "#" .. uuid, name) or resolve(scene, "@" .. uuid, name))
    parallel(routes, invoke)
end

local function signals(rows)
    parallel(rows or {}, function(row)
        if row[1] and row[1] ~= "" and row[2] and row[2] ~= "" then signal(row[1], row[2]) end
    end)
end

local function handler(index, uuid)
    return {index = index, uuid = uuid}
end

local function copy(source)
    local t = {}
    for k, v in pairs(source) do t[k] = v end
    return t
end

local function identity(value) return value end

local function log(...)
    local parts = {}
    for i = 1, select("#", ...) do parts[i] = tostring(select(i, ...)) end
    emit("log", {message = table.concat(parts, "\t")})
end

local function environment()
    local task = {
        sleep = leaf("sleep"),
        execute = execute,
        array = function(kind, items)
            if kind ~= "SET" and kind ~= "LIST" then return {op = "LIST", items = {}} end
            return {op = kind, items = items or {}}
        end,
        circle = function(times, items) return {op = "circle", times = times, items = items or {}} end,
        event = function(input, argument)
            return {op = "event", input = input, argument = argument}
        end,
    }
    local env = {
        index = "", is_playing = false, meta = {}, verse = {},
        assert = assert, error = error, ipairs = ipairs, pairs = pairs, next = next,
        select = select, tonumber = tonumber, tostring = tostring, type = type, print = log,
        math = copy(math), table = copy(table), string = copy(string), utf8 = copy(utf8),
        -- Blockly emits these constructor names for tween_to_data. Keep the
        -- values in platform coordinates, with no access to host types.
        CS = {
            UnityEngine = {
                Vector3 = function(x, y, z) return {x = x or 0, y = y or 0, z = z or 0} end,
            },
            MLua = {
                Point = {ToTransformData = function(entity)
                    return execute(leaf("point.transform")(entity))
                end},
                Transform = function(position, rotate, scale)
                    return {position = position, rotate = rotate, scale = scale}
                end,
            },
        },
        event = {trigger = trigger, signal = signal, signal_array = signals},
        -- Single-player preview retains player selection data for local scripts.
        -- Score updates never cross the worker boundary with a native parameter.
        managers = {
            game_add_score = function(score) command("game.score")(score) end,
            game_countdown = function(seconds) command("game.countdown")(seconds) end,
            game_reset = function() command("game.reset")() end,
        },
        argument = {
            index_player = function(index) return {index=index, uid=0} end,
            id_player = function(id) return {uid=id} end,
            random_player = function() return {uid=0} end,
            server_player = function() return {uid=0} end,
            number = identity, boolean = identity, string = identity, point = identity,
            anchor = identity, range = function(anchor, radius) return {anchor = anchor, radius = radius} end},
        task = task,
        log = {post = log, resetUuid = function() log("log.resetUuid") end},
        system = {
            task = function(key, argument)
                return {op = "system", key = tostring(key):lower(), argument = argument}
            end,
            parameter = function(key)
                if tostring(key):lower() == "hero:count" then return 0 end
            end,
        },
        helper = {
            handler = handler, input_event = handler, output_event = handler, parameters = identity,
            argument_number = identity, argument_string = identity, argument_anchor = identity,
            task = task.event, task_array = task.array, task_execute = execute, task_sleep = task.sleep,
            sync_sleep = function(seconds) execute(task.sleep(seconds)) end,
        },
        point = {}, polygen = {}, sound = {}, video = {}, text = {}, tween = {},
    }
    env._G = env
    local loops = {}
    env.stop_parallel_loop = function(name)
        local token = loops[name]
        if not token then return end
        loops[name] = nil
        cancel(token)
        if workers[coroutine.running()] == token then error(cancelled, 0) end
    end
    env.start_parallel_loop = function(name, delay, body)
        if disposed or not name or name == "" or loops[name] then return end
        local token = {tasks = {}, yields = 0}
        loops[name] = token
        spawn(function()
            if delay and delay > 0 then execute(task.sleep(delay)) end
            while not disposed and not token.stopped do
                local before = token.yields
                body()
                -- Even synchronous bodies yield to the next rendered frame.
                if token.yields == before then execute(task.sleep(0)) end
            end
        end, function()
            if loops[name] == token then loops[name] = nil end
        end, token)
    end
    for group, names in pairs({
        point = {"set_visual", "set_tooltip_visual", "set_rotatable", "play_particle", "set_float", "set_flow_glow", "set_palm_model", "clear_palm_model"},
        polygen = {"play_animation", "set_moveable", "set_movable", "set_highlight", "set_emote", "set_viseme_clip"},
        text = {"set_text"}, sound = {"play", "pause", "stop", "auto_play", "show_subtitle", "hide_subtitle", "subtitle_mode"},
        video = {"play", "pause", "stop", "auto_play"},
    }) do
        for _, name in ipairs(names) do env[group][name] = command(group .. "." .. name) end
    end
    env.point.set_tooltips_visual = function(entities, visible)
        -- Older point.lua accepted one boolean for every tooltip in the scene.
        if type(entities) == "boolean" and visible == nil then
            return command("point.set_tooltips_visual")(entities)
        end
        for _, entity in ipairs(entities) do env.point.set_tooltip_visual(entity, visible) end
    end
    env.polygen.set_all_movable = function(entities, movable)
        for _, entity in ipairs(entities) do env.polygen.set_moveable(entity, movable) end
    end
    env.polygen.set_all_moveable = env.polygen.set_all_movable
    env.polygen.set_rotatable = env.point.set_rotatable
    env.point.set_moveable = env.polygen.set_moveable
    env.point.set_all_movable = env.polygen.set_all_movable
    env.point.set_highlight = env.polygen.set_highlight
    env.polygen.play_animation_task = leaf("polygen.play_animation_task")
    -- Earlier Blockly versions emitted animation.play_task for this operation.
    env.animation = {play_task = env.polygen.play_animation_task}
    env.sound.play_task = leaf("sound.play_task")
    env.video.play_task = leaf("video.play_task")
    env.video.sync_play = function(entity) execute(env.video.play_task(entity)) end
    for _, name in ipairs({"to_data", "to_object"}) do
        local create = leaf("tween." .. name)
        env.tween[name] = function(from, to, time, ease) return create(from, to, time or 1, ease or "LINEAR") end
    end
    task.tween = env.tween.to_object
    env.point.sync_tween = function(entity, time, data)
        execute(env.tween.to_data(entity, data, time))
    end
    env.point.tween = function(entity, time, data)
        spawn(function() env.point.sync_tween(entity, time, data) end)
    end
    return env
end

-- Older Blockly exports may declare local aliases which hide the host's index
-- and handler tables. Match the guards stripped by Script.NormalizeUserScript.
local function normalize(source)
    source = source:gsub("endlocal", "end\nlocal")
    for _, name in ipairs({"meta", "verse"}) do
        local prefix = "local%s+" .. name .. "%s*=%s*"
        source = source:gsub(prefix .. "_G%." .. name .. "%s+or%s*{}","")
            :gsub(prefix .. "_G%." .. name, "")
            :gsub(prefix .. name .. "%s+or%s*{}", "")
            :gsub(prefix .. "{}", "")
    end
    return (source:gsub("local%s+index%s*=%s*['\"][^'\"]*['\"]", ""))
end

-- Script.BuildScalarVariableDefaults runs before the script. Assignments
-- inside an init handler take precedence even when init starts with a wait.
local function scalarDefaults(env, source)
    local inInit, defaults = false, {}
    for line in source:gmatch("[^\r\n;]+") do
        local tableName, key = line:match("^%s*(%a+)%s*%[%s*['\"]([^'\"]+)['\"]%s*%]%s*=%s*function")
        if tableName == "meta" or tableName == "verse" then
            inInit = key == "@init" or key == "#init"
        end
        local name, literal = line:match("^%s*(_E[%x_]+)%s*=%s*([%w.-]+)")
        if name then
            local value = tonumber(literal)
            if literal == "true" or literal == "false" then value = literal == "true" end
            if value ~= nil and defaults[name] == nil then
                if inInit then defaults[name] = value
                elseif env[name] == nil then env[name] = value end
            end
        end
    end
    for name, value in pairs(defaults) do env[name] = value end
end

-- One old task-tween generator serialized an unplugged Time as ", ,".
-- Only the parser's failing line is eligible. The whole line must be the
-- generated instruction with two literal UUIDs, so it cannot start/end a
-- long comment or string. Keep Lua's newline count exact (LF or CRLF only).
local function recoverTweenTime(source, err)
    local line = tonumber(err:match(":(%d+): unexpected symbol near ','$"))
    if not line or source:find("\r[^\n]") then return end
    local start = 1
    for i = 2, line do
        local newline = source:find("\n", start, true)
        if not newline then return end
        start = newline + 1
    end
    local last = (source:find("\n", start, true) or #source + 1) - 1
    local hex = string.rep("%x", 4)
    local uuid = hex .. hex .. "%-" .. hex .. "%-" .. hex .. "%-" .. hex .. "%-" .. hex:rep(3)
    local entity = "%(_G%.helper%.handler%(index, '" .. uuid .. "'%)%)"
    local pattern = "^[ \t]*_G%.task%.execute%(_G%.tween%.to_object%(" ..
        entity .. ", " .. entity .. ", (), \"LINEAR\"%)%)[ \t]*\r?$"
    local offset = source:sub(start, last):match(pattern)
    if not offset then return end
    local pos = start + offset - 1
    -- models/tween.lua applies 'time or 1'. Never edit the persisted script.
    return source:sub(1, pos - 1) .. "nil" .. source:sub(pos), line
end

function setup(index, source, events, receiver)
    local env = environment()
    local script = {env = env, scene = index == "", inputs = {}, receiver = receiver}
    if type(events) == "table" and type(events.inputs) == "table" then
        for _, input in ipairs(events.inputs) do
            if type(input) == "table" and input.uuid then script.inputs[input.uuid] = true end
        end
    end
    source = normalize(source)
    scalarDefaults(env, source)
    local name = index == "" and "verse" or index
    local chunk, err = load(source, "@" .. name, "t", env)
    if not chunk then
        local repaired, line = recoverTweenTime(source, err)
        if repaired then chunk = load(repaired, "@" .. name, "t", env) end
        if not chunk then report(err) return end
        report("已恢复旧版补间时长，" .. name .. " 第 " .. line .. " 行仅在预览中采用 Unity 默认值 1 秒")
    end
    instances[index] = script
    order[#order + 1] = script
    -- Script.BuildModelScript runs the user chunk with an empty index.
    -- model.lua / verse.lua reset is_playing and bind the instance in setup.
    spawn(chunk)
    env.index, env.is_playing = index, false
end

function start()
    for _, script in ipairs(order) do initialize(script) end
    settle()
end

-- Match the same exact keys as signal() after initialization. Reading the
-- actual environments also covers computed keys without firing user events.
-- Conditions may change synchronously on an event, or later when a task
-- resumes. Send only changes, and recheck the guard on delivery of queued ASR.
local guarded = {}
local function allowed(index, uuid)
    local model = instances[index]
    local guard = model and model.env.meta["allow:" .. uuid]
    if type(guard) ~= "function" then return true end
    local thread = coroutine.create(guard)
    debug.sethook(thread, function() error("Lua instruction limit", 0) end, "", 200000)
    local ok, value = coroutine.resume(thread)
    if not ok then report(value) end
    return ok and coroutine.status(thread) == "dead" and not not value
end
function refresh_voice()
    for _, binding in ipairs(guarded) do
        local enabled = allowed(binding.index, binding.uuid)
        if enabled ~= binding.enabled then
            binding.enabled = enabled
            emit("voice", binding)
        end
    end
end

function check_voice(bindings)
    local scene, missing = instances[""], 0
    for _, binding in ipairs(bindings) do
        local index, uuid = binding.index, binding.uuid
        local model = instances[index]
        if model and type(model.env.meta) == "table"
            and type(rawget(model.env.meta, "allow:" .. uuid)) == "function" then
            binding.enabled = true
            guarded[#guarded + 1] = binding
        end
        local function bound(script, key)
            if not script then return false end
            local env = script.env
            return (type(env.meta) == "table" and type(rawget(env.meta, key)) == "function")
                or (script.scene and type(env.verse) == "table" and type(rawget(env.verse, key)) == "function")
        end
        if not (bound(model, "@" .. uuid) or bound(model, "#" .. uuid)
            or bound(scene, "#" .. index .. ":" .. uuid)
            or bound(scene, "#" .. uuid) or bound(scene, "@" .. uuid)) then
            missing = missing + 1
        end
    end
    refresh_voice()
    if missing > 0 then report("语音口令初始化时未绑定脚本回调 " .. missing .. "/" .. #bindings) end
end

-- MovedEffect passes StringParameter, TriggerEffect passes NullParameter.
-- Both are truthy userdata even when there is no string payload. XLua's
-- tostring suffix identifies a single object and is local to the runtime.
local parameterId = 0
local function motionParameter(kind, value)
    parameterId = parameterId + 1
    local id = parameterId
    local function text() return value or "Null" end
    local methods = {uid = 0, ToString = text}
    if kind == "StringParameter" then methods.toString = text end
    return debug.setmetatable(new_event_parameter(value), {
        __index = methods,
        __metatable = false,
        __tostring = function() return text() .. ": " .. id end,
    })
end

function shutdown()
    if disposed then return end
    disposed, pending = true, {}
    for _, script in ipairs(order) do
        local destroy = script.env.meta["@destroy"]
        if script.initialized and destroy then spawn(destroy) end
    end
end

function post(index, uuid, parameter, name, kind, voice)
    if disposed then return end
    if voice and not allowed(index, uuid) then return end
    if kind then parameter = motionParameter(kind, parameter) end
    -- The picker has already started the local effect before issuing this post.
    spawn(function() signal(index, uuid, parameter, name, true) end)
    settle()
end
