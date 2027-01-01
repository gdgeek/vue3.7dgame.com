# 场景编辑器的 WebXR 单机测试

## 版本范围

前端 develop 镜像在构建时启用 `VITE_WEBXR_PREVIEW=true`，本地 Vite 开发模式也启用 WebXR。场景编辑器、独立脚本页和场景运行工具共用这一选择。生产构建默认沿用 Unity，且不生成 `webxr.html`。开发镜像保留原有 Unity 静态资源兼容性检查，运行时不回退到 Unity。

在前端目录运行 `VITE_WEBXR_PREVIEW=true corepack pnpm run build` 后，运行 `node scripts/webxr/window-smoke.mjs` 验证页内模态窗、连续重跑、窗口缩放、运行器重载、脚本交互和关闭后的编辑状态。

## 试用

保存场景和 Blockly 脚本，关闭脚本抽屉，在场景工具栏点击 **运行 WebXR**。当前页会弹出模态窗，运行当前账号可查看的已保存场景。预览期间后台编辑器暂停交互。点击右上角的关闭按钮或按 Esc 返回编辑器，加载期间也可以取消。点击空白处拖动可以转动视角，滚轮可以缩放。点击对象触发动作，**运行日志** 显示脚本输出和未支持的功能。**复位视角** 保留当前状态，**重新运行** 销毁播放器并重新载入打开测试时的快照。编辑后请保存并重新打开测试。

如果模态窗里的运行器单独重载，编辑器会给新页面发送本次预览已校验的场景快照。旧页面的关闭消息和状态更新会被忽略。关闭模态窗时，编辑器会释放这份快照。

浏览器报告支持沉浸模式时才显示 **进入 VR** 和 **进入 AR**。请求会话需要主动点击。桌面与 XR 使用同一个脚本实例。进入时场景整体移到视野前方，AR 隐藏网格和背景，退出后恢复桌面视角。切换场景或账号会关闭当前测试。

独立演示无需登录。使用 Node 24 和 pnpm 9.15.0，在主前端目录运行下列命令。

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm exec vite --host 127.0.0.1 --port 43181
```

打开 [测试场景](http://127.0.0.1:43181/test/fixtures/webxr/index.html)，点击蓝色的 **Tap**。文字先变为 **Running**，等待第二个实体执行完任务后显示 **Done**。测试页面只供本地 Vite 使用。正常用户从编辑器进入。

打开 [拖动测试场景](http://127.0.0.1:43181/test/fixtures/webxr/index.html?motion)，等约半秒后操作右侧蓝块。拖动时先缓慢移动，让指针离开点击区时仍在蓝块上。

1. 向左拖约蓝块宽度的四分之一后松手。蓝块回到起点并显示 **Snap 1**。
2. 向左拖约一个蓝块宽度，接近绿色目标。绿块显示 **Hit 1**。在触发区内继续拖动不会重复计数，松手后蓝块留在新位置。
3. 将蓝块拖回起点附近松手，再靠近绿块。两块依次显示 **Snap 2**、**Hit 2**。打开 **运行日志** 查看事件，点击 **重新运行** 清零。

## 用本地导出包测试真实场景

解压平台导出的场景 ZIP。用 Node 24.15 和 pnpm 在前端工作树运行以下命令，两个参数分别指向存放场景 JSON 的目录和原始素材目录。

```sh
corepack pnpm run webxr:local "/path/to/scenes" "/path/to/assets"
# 可选的第三个参数指向 Unity 扫描模型目录
corepack pnpm run webxr:local "/path/to/scenes" "/path/to/assets" "/path/to/Resources/Particle/School"
# 若还要加载粒子贴图、网格和糖果模型，改为指定 Resources 根目录
corepack pnpm run webxr:local "/path/to/scenes" "/path/to/assets" --unity-resources "/path/to/Resources"
```

打开 [本地场景测试](http://127.0.0.1:43182/test/fixtures/webxr/local.html)。点击一行进入，关闭预览即可切换。可用 `?scene=1` 直接进入当前列表中第一个场景，序号随文件列表变化。浏览器限制自动播放时，请从列表点击进入。测试完用 Ctrl+C 停止服务。

- [启动器](../scripts/webxr/local.mjs) 在场景目录顶层找 `scene.json` 和 `*_scene_pretty.json`，按文件名的自然顺序排列。场景需要含 `verse`、`metas`、`resources`，脚本读取 `verse.verseCode.lua` 和 `metas[].metaCode.lua`。支持只有实体脚本的场景。若 Lua 缺失，会尝试从对应的 `blockly` 字段恢复临时脚本。
- 启动器在素材目录内递归匹配 `resources[].file.md5`，支持自包含 GLB、图片、音视频、VOX。原始文件名不必相同。启动时把匹配的文件保存在内存中，修改后需重启。建议只指定相关素材目录。缺少音频时有提示并跳过，缺少其他素材则列出相应资源编号并停止。
- 服务只监听 `127.0.0.1:43182`，不使用账号、API 代理或在线素材回退。场景 JSON 不会被写回，场景和素材无需复制进仓库。浏览器通过本地 Blob 加载已匹配素材，正式预览沿用原有的 HTTPS 来源限制。
- 素材计数仅表示找到的文件数。请同时查看运行日志、检查画面和实际操作按钮。原始导出可能还依赖语音、专用管理器、预制体或其他未接入的功能。

## 离线语音测试

点击 **语音口令** 可以输入或点选口令。点击 **说出口令** 只识别一句。点击 **持续识别** 可在进入 VR / AR 后继续收听，前提是浏览器允许页面保持焦点和音频输入。停止识别、关闭口令面板、失焦、切换到后台、退出沉浸或重启时释放麦克风。用户必须再次点击才能恢复。预览不上传录音，不会自动安装浏览器语言包。

优先尝试浏览器已安装的本机普通话识别。没有本机引擎时，可以给两种本地启动命令添加 `--voice-model`，提供 [Vosk 官方的 vosk-model-small-cn-0.22](https://alphacephei.com/vosk/models) 模型。放在仓库外并保留目录结构。以下示例在 macOS 上将下载的 ZIP 转为 [vosk-browser](https://github.com/ccoreilly/vosk-browser) 读取的 tar.gz 文件。

```sh
work=$(mktemp -d)
(
  set -e
  cd "$work"
  curl -fSL https://alphacephei.com/vosk/models/vosk-model-small-cn-0.22.zip -o cn.zip
  echo '3af8b0e7e0f835ae9d414ce5df580237a3cfb08d586c9fbbb0f7ff29ad5b14ba  cn.zip' | shasum -a 256 -c -
  unzip -q cn.zip
  COPYFILE_DISABLE=1 tar -czf cn.tar.gz vosk-model-small-cn-0.22
) && corepack pnpm run webxr:local "/path/to/scenes" "/path/to/assets" --voice-model "$work/cn.tar.gz"
```

页面第一次准备离线识别时才载入模型，浏览器会在 IndexedDB 中缓存模型。麦克风需安全上下文、AudioWorklet 和浏览器权限。对中文短语使用平台词表和场景口令。旧中文模型缺少单字“麓”，因此“展示麓南校区”用同音的“路南”解码，有同音自定义短语时保留自定义绑定。手动输入不做此替换。其他设备或自定义人名仍需单独测试。

生产构建默认不附带中文模型。如需启用本机引擎之外的识别，构建前设置 `VITE_WEBXR_OFFLINE_ZH=true` 并在同源 `/webxr-voice/vosk-model-small-cn-0.22.tar.gz` 提供上述模型。场景不能指定任意模型地址。

## 批量检查本地开发库

在前端工作树使用 Node 24.15、pnpm 9.15.0、Playwright Chromium 和本地 MySQL 8。下面以 Compose 容器 `driver-db-1` 为例。[只读查询](../scripts/webxr/audit.sql) 在同一事务下读取已保存的场景、实体、预制体的 `info` 模板、Lua、缺 Lua 时的 Blockly 工作区、关联表和素材元数据。快照包含项目内容，留在私有目录。报告含场景编号和名称，均不要提交到 Git。

```sh
umask 077
work=$(mktemp -d)
docker exec -i driver-db-1 sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysql --default-character-set=utf8mb4 -N -r -B -u"$MYSQL_USER" "$MYSQL_DATABASE"' < scripts/webxr/audit.sql > "$work/scenes.ndjson"
corepack pnpm run webxr:audit --input "$work/scenes.ndjson" --assets "/path/to/md5-cache" --unity-resources "/path/to/Resources" --out "$work/before"
# 修改播放器后沿用同一份快照和素材目录
corepack pnpm run webxr:audit --input "$work/scenes.ndjson" --assets "/path/to/md5-cache" --unity-resources "/path/to/Resources" --out "$work/after" --baseline "$work/before/report.json" --events
# 本地手动复测，编号用英文逗号分隔，快照中须有相应场景
corepack pnpm run webxr:local --snapshot "$work/scenes.ndjson" "/path/to/md5-cache" 304,413,626,628,643 --unity-resources "/path/to/Resources"
```

- 快照模式另开[本地复测页](http://127.0.0.1:43183/test/fixtures/webxr/local.html)，只提供选定场景及其引用的已校验文件。用 `?scene=304` 按原编号打开。预检不通过的场景无法加入复测列表。服务启动时会把这些素材载入内存，建议分批选择。快照或素材变更后重启服务。
- `--unity-resources` 只读取所选场景引用的[内置文件](../scripts/webxr/schools.mjs)。允许读取六份校区 GLB、五份粒子贴图、一份柱体网格、四对糖果模型和贴图、两段音效。未指定目录时使用可用的简化效果并显示提示。平台编辑器不会访问本机 Unity 工程，构建也不复制这些资源。
- 原来的 School 目录位置参数和批量检查的 `--schools` 仍可用，只允许读取该目录的六份 GLB。两个参数并用时，优先从 School 目录读取校区模型。服务忽略未引用的文件和符号链接。
- [批量检查](../scripts/webxr/audit.mjs) 的素材目录按文件内容的小写 MD5 命名，不带扩展名，不使用符号链接。可用已有本地原件准备缓存，例如在 macOS 上运行 `cp "$file" "$cache/$(md5 -q "$file")"`。MD5 仅用于与平台存储记录核对。检查器逐文件验证，不主动下载，也不向网络发送快照。
- 直接打开 `report.html` 可以按状态、场景编号、实跑结果和问题筛选，点击列表项查看原因或导出筛选后的 CSV。`report.json` 用于自动化和同一快照的回归比较。问题数量按受影响场景去重，一个场景可有多个问题。
- [浏览器检查](../scripts/webxr/browser-check.mjs) 使用隔离的桌面 Chromium 上下文，禁用外部请求。只有播放器就绪后再经过 600 毫秒和两帧且无已知问题才记为可运行。有提示的成功启动记为部分兼容。无法运行包括空草稿、缺少定义或必要原件、没有可呈现的内容和实跑失败。体积达到 64 MiB 的场景串行运行，单场超时 90 秒。
- [旧格式转换](../src/webxr/legacy.ts) 识别 `children.metas`、早期 `chieldren.metas` 和 `modules` 内的旧 `Meta`。有 `meta_id` 时优先保留，显式空 `modules` 不会重新带回已删的实例。编辑器只向现有 API 补取已保存的旧记录指向的普通实体，校验场景和实体权限、编号、结构及素材来源。恢复只作用于预览副本。离线结果无法代替实际账号的权限校验。
- 旧资源地址只按精确路径迁移。MRPP 成都旧桶中以文件指纹命名的 GLB 和 JPG 升级到同主机 HTTPS。南京旧 4mr-store 的 `/polygen/<md5>.glb` 只有文件名与记录指纹一致时才转到平台 CDN，下载后再次校验内容。保留现有运行时域名限制，不修改签名链接。
- 和平台 [ScenePlayer](../src/components/ScenePlayer/composables/useResourceLoaders.ts) 一样，`Voxel` 节点与引用 `voxel` 资源的 `Polygen` 节点均使用 [VOXLoader 和 VOXMesh](../src/assets/js/voxel/VOXLoader.js) 构造带顶点色和法线的网格。旧版 `parameters.polygen` 只用来查资源编号，不能据此认定文件是 GLB。单元测试以真实 VOX 字节验证面数和颜色。
- [预制体](../src/webxr/modelPrefab.ts) 优先使用实例类型。历史实例未填写类型时，要求关联实体的模板中 `type.value` 与 `type.default` 一致。无模板的旧 ZIP 不能仅靠标题推断类型。Star 保留事件接收和父子句柄，跳过占位网格。旧版模型 Candy 参考 Foundation `d5c73d09`，使用独立的触碰、隐藏与两秒后重生逻辑。点选和 Lua 触发均可用，不处理联机同步。
- [Phototype](../src/webxr/prefab.ts) 支持校区模型扫描、波纹、两种辉光及糖果。即便读取原件，粒子随机分布、材质、音效和时间曲线仍需实机对比。当前工程 `Common.unity` 的 `normal` 引用缺少对应资源，与 Unity 一样跳过该特效、保留节点和子树，并在报告中标记源预制体缺失。
- 其他触发器指向某个空目标节点时，该节点可以只提供碰撞体。预检在确认它没有绑定回调时保留碰撞体并单独计数。目标丢失、找不到碰撞体或存在潜在脚本绑定时仍提示，播放器不猜测目标。对明确无需销毁的空工具栏及仅有旧 `action` 名称、无参数绑定和脚本的按钮，记录信息并保留原数据。其余未适配的附加组件仍提示。

可选的 `--events` 在播放器启动检查完成后另开脚本 Worker。按节点顺序投递每个去重后的动作、非空目标触发器、磁吸和语音入口，包含初始隐藏节点。初始化和每次投递最多推进 96 条任务回执。达到上限会记录在明细中，尚未结束的任务不会再收到回执。该检查不驱动场景里的媒体、动画或实际碰撞。脚本入口出现错误时标为部分兼容。

## 两端如何对照

- 对照源码为 iOS 工程 `4b791a9`、7DGame Foundation `5b52edb2`。重点核对 `WebPreviewBootstrap.cs`、`Script.cs`、`EventManager.cs`、`PointReader.cs`、`Lua/Resources` 与 `MLua`。实际运行基准为 [前端锁文件](../scripts/unity/artifact-lock.json) 中的 Unity WebGL 构建 `sha256:f87c87f9a33799d61dda6dac165aff09887914699d952947b00efeb5c660c689`。校验四个文件的大小和 SHA-256 后才会启动基准。
- 编辑器中的 Unity 和 WebXR 入口共用 `buildUnityPreviewPayload` 和 `prepareScenePreviewPayload`。Blockly 工作区仍由原编辑器保存。WebXR 优先使用已生成的场景及实体 Lua，忽略载荷中的 JavaScript。编辑器预览只读已保存版本。独立的本地测试页读取解压后的场景包，两者都不反向生成 Blockly。
- [积木转 Lua](../src/webxr/blockly.ts) 只在缺少 Lua 时运行，支持初始化、交互、跨实例信号、变量、分支、循环、无参过程、对象变换、声音和任务组合等部分积木。旧补间的时间字段和新版数字插槽均可读取。只执行完整转换的工作区，遇到不支持的积木或无效结构时保留原脚本并提示。缺失的节点引用会标注。转换结果不会写回数据库。
- [语音口令](../src/webxr/voice.ts) 按 Foundation 的 39 组中文和拼音映射、完整的自定义短语匹配。手动输入可用内部键名。来自识别器的结果仅消除中文断词和句末标点，不能靠包含某个词触发。每次派发前记录有效接收节点，父节点隐藏时不发送。同一对象同一口令以后写入的绑定为准，参数为空字符串的 `StringParameter`。运行日志会提示初始化时未找到脚本回调的口令数，事件投递不保证执行成功。
- [场景加载](../src/webxr/scene.ts) 按场景实例 UUID 和节点 UUID 两级寻址。同一实体的多份实例独立保存变量、层级、变换和可见性。资源沿用 Unity 预览的来源限制。模型、图片、音视频等还需要浏览器能够读取相应资源。
- [脚本适配](../src/webxr/host.lua) 在专用 Worker 的 Fengari 中运行。每个脚本有独立的全局表。用户脚本没有 JS 对象桥、文件、联网、调试或动态加载接口。每次恢复设有指令限制。收到 Worker 的就绪消息后才开始绘制。可见页面每两秒探测一次，连续六次没有响应才触发保护，避免重场景首帧阻塞主线程造成误报。关闭测试时终止整个 Worker。
- 实体脚本顶层的 `index` 初始为空，加载完脚本再绑定实例并执行初始化。效果优先按实例和节点 UUID 寻址。未找到非空 UUID 时沿用 WebGL 预览的跨实例查找，优先启用中的匹配对象。空目标的动画、声音和补间直接跳过并告警。旧版 `set_tooltips_visual(bool)` 包含未启用节点上的说明卡。
- 针对旧生成器遗漏时长的补间，只有 Lua 编译器明确报告缺少参数、该行完整符合两个字面 UUID 和 LINEAR 模板、重新编译成功时，才在预览中填入 `nil` 并采用 Unity 默认时长 1 秒。原稿保留且报告列出此项。其他语法错误原样提示。
- [输入](../src/webxr/input.ts) 把点击、控制器选择、拖动吸附和进入碰撞区转成事件。点击传入序列化的 ActionData。保留 Unity WebGL 的事件名回退规则。当原始点击参数被原样转发，接收方又只有一个输入处理器时，输入映射和名称回退可能各触发一次。
- [效果与任务](../src/webxr/effects.ts) 驱动显示、文字、提示、旋转、移动、高亮、动画、音视频与补间。等待按帧推进。`LIST` 按序执行，`SET` 等待所有子任务，`circle` 重复执行。每个等待都有独立完成编号。事件调用方按接收实例的 `is_playing` 等待。未设置该标记时，调用方可以在接收脚本的等待任务结束前返回。

## 可重复的验证

```sh
node --test scripts/webxr/*.test.mjs
corepack pnpm run webxr:test
corepack pnpm run webxr:smoke
corepack pnpm run build
node scripts/webxr/smoke.mjs --built-worker
UNITY_WEBGL_BUILD=/path/to/Build corepack pnpm run webxr:parity
```

浏览器测试使用 Playwright Chromium。`UNITY_WEBGL_BUILD` 指向四个 Unity 构建文件所在的本机目录。已按 [Unity 构建说明](../scripts/unity/README.md) 准备过的环境可使用 `.unity-artifacts/Build`。测试不向外部站点请求资源，不需要线上账号或多人服务。

[Unity 脚本](../scripts/unity/webxr-parity.mjs) 与 [WebXR 脚本](../scripts/webxr/smoke.mjs) 加载同一份 [双实体场景](../test/fixtures/webxr/signals.json)，实际点击中央文字并逐项断言 [13 个 Lua 输出](../test/fixtures/webxr/trace.json)。Unity 自身的 running 日志单独等待。WebXR 另检查画面更新、重启、关闭及模拟 VR 和 AR 的控制器选择与退出。`--built-worker` 使用生产打包的脚本线程，外层仍为 Vite 测试页。

| 检查阶段 | 按执行先后排列的 Lua 输出 |
| --- | --- |
| 两个实体初始化、场景等待 | META_INIT → RECEIVER_INIT → XR_BEGIN → XR_END |
| 点击、场景接收输出、第二个实体接收输入 | META_CLICK → VERSE_OUTPUT → RECEIVER_INPUT |
| 并行等待、串行等待、实体执行完成 | SET_END → LIST_END → RECEIVER_END |
| 调用返回、发送完成信号 | VERSE_RETURN → META_RETURN → VERSE_DONE |

## 拖动、磁吸和碰撞

[交互场景](../test/fixtures/webxr/motion.json) 用父节点 Point 挂 Moved，子节点 Text 显示蓝块。另一个 Text 挂 Trigger，目标 UUID 指向父节点。实体脚本等待 0.4 秒后调用 `polygen.set_moveable`。两端共享 [四次拖动](../scripts/webxr/motion.mjs) 和 [预期事件](../test/fixtures/webxr/motion-trace.json)。运行 `webxr:parity` 会依次执行原有用例和交互用例。只复测 Unity 交互可运行 `UNITY_WEBGL_BUILD=/path/to/Build node scripts/unity/webxr-parity.mjs --motion`。

画布为 640 × 360，鼠标 Y 为 180。表中距离来自 Unity 磁吸日志。两端分别检查 Lua 接收的参数、输出顺序，以及蓝色区域中心与预期横坐标的偏差小于 2 像素。控制器模拟只检查参数及事件顺序。

| 鼠标 X | 松手时距初始位置（米） | Lua 回调 | 蓝块中心相对画布中心的 X（像素，约） |
| --- | ---: | --- | ---: |
| 376 → 363 | 0.152 | SNAP | +56 |
| 369 → 318 | 0.597 | ENTER | +5 |
| 318 → 369 | 0 | SNAP | +56 |
| 369 → 315 | 0.632 | ENTER | +2 |

- [拖动](../src/webxr/input.ts) 对照 `WebPreviewBootstrap.cs` 和 `WebPreviewPlanarPicking.cs`。以渲染画布像素计，松手时位移小于 6 才点击，达到 10 且仍命中同一可拖节点才开始拖动。拖动平面朝向相机，经过节点原点，并保留抓取偏移。局部轴限制参考 `AxisRestrictedDraggable.cs`，相对初始局部位置计算。
- 双控制器同时抓住同一可拖动物体时，使用两手的中点和方向更新姿态。`Moved.scalable` 为 `true` 时还按手间距离比例缩放。松开一只手后另一只继续抓取，最后一只手正常松开才尝试吸附。取消、断连或脚本禁用移动会终止抓取。
- [磁吸](../src/webxr/magnet.ts) 对照 `MovedEffect.cs` 和 `Magnetic.cs`。只有松手时世界距离严格小于 0.2 米才向原位吸附。用 0.03 秒插值恢复位置、旋转和缩放，完成后发送一次配置的事件。吸附到初始姿态与进入绿块的触发区相互独立。拖动时的半透明提示只复制节点自身的可视资源，不包含子节点。
- [触发](../src/webxr/collision.ts) 对照 `TriggerEffect.cs` 和 [Unity 触发器说明](https://docs.unity3d.com/6000.4/Documentation/Manual/collider-interactions-ontrigger.html)。按工程 0.0167 秒固定步长采样，先检查轴对齐包围盒，再用分离轴检测旋转后的盒体。按实例区分目标，只有从外到内的变化触发事件。文字的鼠标命中区域和用于碰撞的单位盒尺寸不同，文字边缘接触之前就可能触发。只有 Action 碰撞盒的子节点归最近的刚体，不能触发同一刚体内的碰撞。父级能接收子碰撞盒与外部触发盒的接触。每个碰撞对按回调首次注册顺序派发，不承诺不同碰撞对之间的全局顺序。
- [Lua 事件参数](../src/webxr/host.lua) 对应 `StringParameter` 和 `NullParameter`。本例在回调内断言 `type(parameter) == "userdata"`、`uid == 0` 和 `:ToString()` 返回值。只有字符串参数提供小写 `:toString()`。`tostring(parameter)` 的末尾编号只在本次运行中有意义。

## 已知边界

- 对照用例验证了上述顺序。帧率、资源就绪时间及浏览器媒体播放限制都会影响实际时长。测试没有证明所有场景逐帧等价。音视频单元测试使用模拟播放器。
- 模拟 XR 会话覆盖会话生命周期、射线选择与单手位移。单元测试还覆盖双手旋转、缩放、交接和取消。单手抓取保留相对位置和旋转，暂以 5 毫米或 3 度过滤抖动。还需要在真实头显和手机上验证权限、追踪、视野、控制器及带资源场景。AR 使用本地参考空间，未实现真实平面识别或持久锚点。
- 当前只验证盒体进入事件，未实现完整的物理求解、刚体反弹或连续检测。高速穿过两个采样点之间的触发区可能漏报。仍有 Unity 专用预制体、SALSA 表情与口型等功能未实现。语音识别验证使用合成普通话与虚拟麦克风，未测真人发音、噪声和头显麦克风。锁定的 Unity WebGL 包缺少 Native 工厂，WebXR 可显示基础几何体，因此对照样例选用两端均可点击的 Text。
- 锁定的 Unity WebGL 构建会报告 `DefaultTransformSmoothingLogic` 缺少默认构造函数，对照脚本在 `warnings` 中保留该异常。上述父子结构仍通过全部手势断言。直接把 Moved 挂在 Text 上的另一种结构未在该构建中复现吸附回调。
- WebXR 只适配上述两种事件参数的常用成员。依赖其他 C# 对象、复杂重入的逐帧顺序或专有宿主接口的脚本仍需单独对照。此版本不接入多人联机。
