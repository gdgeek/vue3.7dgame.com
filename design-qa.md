# 场景与实体脚本抽屉验收

## 当前验收：2026-09-12 实体脚本抽屉

- 本次复用场景脚本抽屉，实体页的顶部按钮和编辑器内「脚本 → 脚本编辑」菜单都打开右侧抽屉。共享标题栏保存／版本历史按钮组，以及逻辑编辑／代码查看标签页。
- 本地 Chrome 验收地址：`http://127.0.0.1:3001/meta/scene?id=3642&lang=zh-CN&theme=modern-blue`，实体「鸡蛋花」，modern-blue 主题。此本地服务连接正式 API，实体编号与用户提供的开发环境 809 不混用。
- 截图证据：本任务 CUA 内联截图「检查实体脚本抽屉样式与加载」。截图包含浏览器外框，1245 × 768 px；未导出独立图片，也未做不同像素密度下的精确对照。
- 实测通过：两个入口均打开抽屉；完整 Blockly 工作区正常显示；Lua 和 JavaScript 标签均显示已有代码；标题栏版本历史能打开并关闭；关闭主抽屉后原实体编辑器仍可见，页面 URL 与实体 iframe 地址保持一致；再次打开正常加载。
- 自动化回归覆盖未保存快照、未保存新增资源补齐与已删除引用剔除、关闭取消、保存回执的实体 ID／版本匹配、旧请求失效及实体／脚本工具切换。独立检出中完整回归 403 个文件、5400 项通过、3 项跳过，覆盖率 83.4%；完整生产构建通过。
- 未在浏览器中执行保存、版本恢复或发布；真实保存回执、手动修改后的相机状态、窄屏与暗色主题仍未实测。WebMCP 生命周期本轮以自动化测试验证，未声称完成真实浏览器工具调用验收。
- 当前改动在本地，开发站是否可见以推送和部署结果为准。

本轮结果：上述浏览器只读流程通过，持久化操作未实测。

## 此前验收：2026-09-12 抽屉工具栏精简

本次范围：仅调整嵌入式脚本抽屉。保存与版本历史移入标题栏，删除正文的场景编辑、运行场景、实体跳转入口；正文改为逻辑编辑／代码查看标签。独立脚本页保留现有布局与行为。

- source visual truth path: `/Users/dirui/Desktop/截屏2026-09-12 17.29.17.png`（456 × 142 px，图二按钮组）；`/Users/dirui/Desktop/截屏2026-09-12 17.53.31.png`（改造前的抽屉局部）。用户文字明确覆盖图一中的布局与入口，不把图一当作最终布局。
- Implementation URL: `http://127.0.0.1:3001/verse/scene?id=2307&lang=zh-CN&theme=modern-blue`。
- implementation screenshot path: CUA 当前任务内联截图「最终视觉对照与正文溢出检查」及「检查抽屉代码页状态」「检查版本历史弹窗」。CUA 返回截图字节并内联显示，本次未导出实施截图文件。
- Viewport / pixels: 847 × 803 CSS px；实施截图 847 × 803 px（1:1）。图二按钮组从 x=225、y=27 裁切 166 × 80 px，归一为 83 × 40 px，用于与现有 82 × 40 CSS px 按钮组对照。原图完整视口未知，2:1 为依据现有组件高度推定的密度，不据此宣称整页像素复刻。
- State: 已登录，场景「鲸须」，modern-blue 主题；分别查看逻辑、Lua、JavaScript、版本历史和关闭后的场景。
- Full-view comparison evidence: 最终 CUA 调用同时显示归一后的图二按钮组与完整实施截图；标题、操作、标签、工作区层级符合用户要求，原场景在遮罩下保留。
- Focused region comparison evidence: 同一输入中的 83 × 40 参考组与右上角 82 × 40 实施组，均为浅蓝主操作段、白色历史段、细分隔线与 10px 圆角。播放图标按用户要求替换为保存图标，1px 宽度差源于参考裁切外缘，不是新增布局差异。

### Findings 与修复记录

- [P2，已修复] 首轮实际截图中主标签出现在 Blockly 下方。Element Plus 的 DOM 顺序为 content 在 header 前；为嵌入模式的直接 header 设置 `order: -1`。后续同视口截图确认标签位于工作区上方。
- 当前未发现本次范围内待修复的 P0/P1/P2。正文高度与 scrollHeight 均为 712，宽度与 scrollWidth 均为 777，没有多余外层滚动或底部裁切。

### 五项视觉检查

- Fonts/typography: 沿用产品字体和主题；标题 20px、标签沿用 Element Plus 样式，标题截断不挤压右侧操作。
- Spacing/layout rhythm: 标题栏 16px / 24px 内边距；操作组 82 × 40、圆角 10；正文只有两项主标签，工作区铺满剩余高度。
- Colors/tokens: 保存使用 primary-light / primary-dark，历史使用 text-secondary；实测启用时 opacity=1，保存前景 rgb(0,119,170)，历史 rgb(100,116,139)。
- Image quality/assets: 复用 Font Awesome 的保存、历史图标，未创建位图或仿制图标；Blockly 原界面保持清晰。
- Copy/content: 仅保留用户要求的逻辑编辑／代码查看；图标带「保存」「版本历史」的可访问名称和提示。Lua / JavaScript 内部语言标签均可见。

### 功能与技术检查

- 顶部版本历史打开原有版本管理弹窗；Lua / JavaScript 切换正常，空工作区的 JavaScript 为空属于现有数据。
- 切回逻辑编辑后 Blockly iframe 的会话 URL 保持一致。关闭抽屉后脚本 iframe 移除，原场景 iframe 的 URL 保持一致；随后重新打开抽屉供用户查看。
- 保存使用原 persistScript。单元测试验证动作转发，以及加载、只读、保存中状态；本次未提交线上业务保存或版本恢复。
- `VerseScriptDrawer.spec.ts` 4 项、`useScriptEditorBase.spec.ts` 79 项，共 83 项通过；TypeScript、相关文件 ESLint、Stylelint、Prettier、diff 检查通过。
- 控制台检查：存在此前热更新时记录的无展开详情 `Proxy(Object)` 错误和代码高亮重复提示；本次标签、版本、关闭交互未观察到对应功能失败，不宣称全站控制台无错误。

### 剩余验证边界

- 小于 767px 视口、暗色主题与长标题仅有布局／代码审查，未本轮实测。
- 未验证线上真实保存、发布、恢复版本与失败回执；未修改持久化流程。

final result: passed

## 以下为此前验收历史（不代表当前状态）

- source visual truth path: `/Users/dirui/Desktop/截屏2026-09-12 17.01.21.png`
- Source image: 1220 × 1596 px，浏览器截图含顶部 chrome，原 CSS 尺寸与设备密度未知。
- Reference behavior: 右侧模态抽屉，遮罩下保留原场景，上方标题与关闭按钮。
- Implementation: `http://127.0.0.1:3001/verse/scene?id=2329&lang=zh-CN&theme=modern-blue`
- implementation screenshot path: unavailable — 内置浏览器的线上 iframe 停在 about:blank；Chrome 最小嵌入测试成功，等待 Chrome 本地登录。
- Browser viewport used: 713 × 803 CSS px，尚未做与参考图密度归一化后的比较。
- State: 本地登录框；线上参考场景已只读查看并截屏，但线上尚无本次代码。

## Findings

视觉和真实编辑交互验收阻塞：缺少本地登录状态，无法截取改造后的实际抽屉。没有伪造并排比较，也未将类型检查或测试通过视为视觉验收通过。

- Fonts/typography: 使用现有主题字体；未完成截图验收。
- Spacing/layout rhythm: 右侧大抽屉、固定标题、小屏全宽；未完成实际窄屏与溢出验收。
- Colors/tokens: 复用现有主题变量；未完成明暗主题截图验收。
- Image quality: 本次不引入位图或替换图标资产；需检查实际 Blockly 呈现。
- Copy/content: 新增中英泰版本历史与运行预览文案；需检查实际加载内容。

## Evidence and checks

- 已查看线上原始场景界面及本地登录界面，本地公开页未观察到 console error。
- full-view comparison evidence: blocked，尚无经过登录的本地抽屉截图。
- focused region comparison evidence: blocked，同上。
- Comparison history: 尚未进行第一次有效的源图/实现比较。
- 自动测试覆盖抽屉生命周期、关闭决策、嵌入式路由守卫以及保存失败处理；不代表真实服务器保存/发布验收。

## Remaining checklist

1. 本地登录并打开一个可编辑场景。
2. 验证场景未保存状态、相机和 URL 在抽屉开关前后保持。
3. 验证 Blockly、代码查看、版本、保存/失败、运行预览。
4. 截取桌面与窄屏抽屉；与参考图一起比较标题、遮罩、边距、圆角和内容溢出。

historical result: blocked

## Plugin connection verification

Online proxy business endpoint: HTTP 200. Development runtime plugin URLs now defer to the selected Vite mode. The actual scene iframe src is https://editor.plugins.xrugc.com/three.js/editor/verse-editor.html. A minimal static iframe stayed about:blank in Codex in-app browser but displayed the complete editor toolbar in Chrome. The temporary fixture has been removed. Chrome authentication is pending before the full drawer visual comparison.

## 2026-09-12 upstream restoration

- Updated `web/develop` from `502be901` to `d23e8932`, matching the observed `origin/develop`. Restored the pre-existing local changes from retained stashes; 25 files outside the upstream overlap and intentional environment alignment match the independent backup byte-for-byte.
- Toolbar, mode tag, Unity dialog, bridge, runner source and artifact tooling match upstream without local modifications. The grouped Run / Version buttons are visible in the local scene screenshot at 1280 × 720. No new toolbar or Unity implementation was introduced.
- Ran the existing `unity:acquire` and `unity:verify`; verified release `c2816fc3523ab85d07097cac`. Removed the obsolete local Unity plugin proxy configuration in favour of the upstream same-origin runtime.
- Existing `/tests/manual/unity-runtime.html` was exercised in the in-app browser. It reached `stage: running`, `failure: null`, with `unity-scene-started-callback`; the Unity viewport rendered. Closing the existing dialog reached `stage: closed`, `cleanup: disposed`, with no remaining frame.
- Type checking and production build passed. The 58 existing Unity artifact/protocol tests and 175 targeted Unity/header/editor tests passed before the final save-feedback commit. Tests for that final commit produced 150 passes and 19 failures: the preserved PrefabDialog import reaches TagsSelect → tags API → request, while the existing scene test mocks i18n without a global locale. No code or test changes were made for these failures, per user instruction.
- Real scene 2307 still has a blank online editor iframe in the in-app browser. The standalone runtime result does not establish successful loading or behavior of that business scene. Full drawer visual and save/publish acceptance remain blocked.

## 2026-09-12 script toolbar button acceptance

- The user subsequently confirmed that the scene editor opened; the in-app browser now displays the editor for scene 2307. No code change was made to resolve the earlier blank frame, so no specific cause is asserted.
- Added the explicitly requested third toolbar action using the existing grouped button styles and existing `openScriptDrawer` callback. At the observed 847 × 803 viewport, the group shows run, history and code icons; the code action has the accessible name and tooltip “脚本编辑”.
- Clicking the new button opened “脚本编辑 · 鲸须” in the right drawer with the online Blockly UI. Code view displayed the generated Lua/JavaScript sections; version history opened the existing version dialog.
- On closing the drawer and completing its animation, the script iframe count was zero and the original scene iframe count was one. The URL remained `/verse/scene?id=2307&lang=zh-CN&theme=modern-blue`, the scene iframe src stayed unchanged, and its original entity remained listed. The scene WebMCP tools returned after closing.
- Type checking, ESLint, diff validation and 16 existing header tests passed. This acceptance did not save, restore or publish business data. Unsaved-edit camera preservation, pixel-normalized reference comparison, and real save/publish behavior have not been verified.

## 2026-09-12 WebMCP workspace refactor verification

- Added three stable scene workspace tools for context, opening the script drawer and closing it. Scene/script editing tools switch with the drawer lifecycle; the workflow guides now require rediscovery even when the URL stays unchanged.
- Related automated checks passed: 35 test files / 302 tests, TypeScript checking and production build. Coverage includes cancelled and concurrent closes, unmount/navigation invalidation, KeepAlive sessions, owner ID changes, and workspace tool registration across editor switches.
- In the local scene 2307 browser tab, all three new tools were discovered. Context accurately reported `scene.ready: false` and `script.open: false`; opening rejected with “场景编辑器尚未加载完成”. Closing an already closed drawer returned `closed` without changing business data.
- This round's full live scene → script drawer → scene tool flow remains unverified: the online scene iframe is again blank and not ready in the in-app browser. The earlier successful visual acceptance above is historical evidence, not a new end-to-end result for this refactor. No business save, restore or publish was performed.


# Scene Property modal — 2026-10-17

Source visual truth: the user's explicit screenshot `/Users/dirui/Desktop/截屏2026-10-17 08.15.47.png`, matching `/Users/dirui/.codex/generated_images/01a1472a-0628-73f1-b691-46d0e58e6955/exec-8926977a-004f-4a01-b405-0253c5dda4bf.png` (vertical property table with the add section below). Earlier ordinal-to-design mapping used generation completion order and was incorrect; the explicit screenshot supersedes it. The initial two-column implementation and its screenshots are historical, not the accepted result.

Implementation: `http://localhost:3001/verse/index?lang=zh-CN&theme=modern-blue`. Comparison viewport: 1365 × 1154 CSS px, density 1; source image is 1365 × 1154 pixels. The actual root modal and source were loaded together in a single comparison input. Existing application chrome, live scene names and descriptions are intentionally retained. The user subsequently requested separate global deletion and role-specific controls; those deliberate additions take precedence over the original image's single Remove action.

## Comparison history and fixes

1. Corrected the selected design to the vertical list after the user's explicit screenshot. Replaced the two-column region with Property / Description / Actions columns and a lower add section. Preserved the source's white centered modal, blue segmented choice, search field, key pills, public scope note and footer.
2. Fixed the existing theme's blue-on-blue secondary link by using native text actions. Tuned title, row, description and control spacing; tested mobile key wrapping and the searchable dropdown.
3. Fixed late catalog responses overwriting newly created properties. Global deletion now also tombstones deleted IDs so a delayed catalog response cannot resurrect them. Scope/role changes and cancellation invalidate late responses.
4. Added the user's global deletion action separately from scene unlink. The confirmation shows the current number of linked scenes, a specific public/private warning and a required acknowledgement. Phone body scroll keeps confirmation actions reachable and the footer visible.
5. Split roles: admin/root can associate/unlink existing properties; only root sees create/global-delete controls. Removed both legacy public write controls and client API functions. The backend rejects the removed public write paths.
6. Added latest-request protection to the list composable so a stale refresh cannot restore public visibility after a newer unlink/delete.

## Fidelity surfaces

- Fonts/typography: existing CJK sans-serif, 32px desktop modal title, 22px section headings, monospace key pills; mobile title 22px and row text 14px. Global deletion has a smaller semantic danger text action beside the original blue removal action.
- Spacing/layout: centered 860px modal with table above add controls, single-column phone layout, internal body scrolling, fixed header/footer and no horizontal overflow at 390 × 844.
- Colors: existing blue primary and neutral surface tokens; global deletion uses danger tokens and a pale confirmation region. Disabled destructive submit stays unavailable until acknowledgement.
- Image quality: no raster assets inside this modal. Search uses the existing Element Plus icon system. Screenshots are actual live UI, not generated application chrome.
- Copy/content: actual database data; scene unlink explicitly retains the global dictionary; global deletion explicitly affects every scene. Admin has only existing-property controls. Public is managed in the same Property window.

## Evidence and behavior checks

Desktop: `../docs/releases/2026-10-17-scene-properties/property-root-desktop-final.png`, `property-admin-desktop-final.png`, `global-delete-confirm-desktop.png`. Phone: `property-root-global-mobile.png`, `property-root-global-mobile-controls.png`, `property-admin-mobile-final.png`, plus prior `selected-vertical-mobile-dropdown.png`.

Actual normal root/admin login flows were used against local Docker MySQL. Root deleted an owned property linked to two scenes (preview count 2), then an owned library-only property (count 0); independent DB reads verified no property/links remained and both scenes survived. Public global deletion was previewed and cancelled in the browser; destructive public semantics were verified in an outer MySQL transaction and rolled back. Admin removed interactive from only its own scene, removed public (scene private), re-associated public (scene public), and restored interactive. The admin UI contains no create tab or global delete controls. A temporary admin fixture needed the existing ordinary user role for old list/view route grants; no global role definition or real account was changed.

Property tests 68/68; list composable 25/25; legacy API/composable 44/44; targeted backend permission tests 132 tests / 438 assertions; real MySQL permission HTTP 202/202. Type-check, build, targeted ESLint, Prettier and Stylelint passed. The existing full backend suite lacks `common/config/test.php`; targeted and real database validation are the stated scope.

## Additional requested global scene filter

Implemented root-only, clearable global property selection with an explicit scope label. Root selected interactive and saw two authors' scenes, including a private scene, then opened the property-scoped private detail and its management modal. Ordinary My scenes and original detail boundaries remain intact. Deleting that selected owned property removed both links, cleared the selection, closed the detail/modal and returned to My scenes; independent DB evidence confirms all three fixture scenes survived. Low roles cannot read property details even through nested legacy serializer expands; only derived public visibility remains available for ordinary scene browsing.

The final global desktop list is `property-global-scenes-desktop.png`; private management is `property-global-private-management.png`. Mobile `property-global-scenes-mobile.png` shows education filtering after the interactive deletion. Local mobile controls now wrap within 390px document width; read-only card and detail slots suppress fallback edit/export actions. These P2 findings were fixed and verified with live UI and regressions.

Final source/reference modal images were compared together at the same 1365 × 1154 size. No unresolved P1/P2 visual issues. The final accepted implementation retains the vertical modal design; global deletion and role-aware controls are user-requested extensions.

Final validation: 158/158 frontend tests in 8 files; 169 backend tests / 510 assertions; real MySQL roles, global query, privacy and concurrency HTTP verification passed. Production build and targeted lint/format checks passed. Earlier temporary admin fixture list/view requests generated expected existing-route 403 logs before assigning its ordinary user baseline; no new errors occurred in the final root/global workflows. Temporary-account cleanup is recorded separately in the local release evidence.

final result: passed


## 2026-10-24 public examples responsive layout

Reference: the user's screenshot `/Users/dirui/Desktop/截屏2026-10-24 10.33.57.png`, showing four narrow columns, vertical author names and clipped date metadata on `/verse/public?lang=zh-CN&theme=modern-blue`. The supplied image is a cropped reference; its exact CSS viewport and device scale are unknown.

Changes applied in the existing Vue application:

- The public gallery uses a CSS grid based on available container width, with a 208px minimum card width that also accommodates smaller single-column containers. Other resource pages retain their existing masonry layout.
- Cards stretch within each gallery row. Titles reserve two lines; descriptions remain limited to two lines. Existing images, theme tokens, type icons and long-press navigation remain in place.
- Shared card metadata has shrinkable text with an ellipsis and full-text title attributes. Metadata stacks below a 260px card width through a container query; icons no longer shrink alongside text.
- The public search/filter toolbar switches to a vertical arrangement below 640px. Its category label truncates within the available space. The compact list places author and date below the name at that breakpoint.

Verification completed: Vue/TypeScript type-check and 61 targeted component/view tests passed. Existing tests cover public grid/list taps, one-second long press, click suppression, read-only details, entity asynchronous loading and scene property filtering. Code checks do not establish rendered layout correctness.

Visual verification blocker: browser observation of this local app was rejected by browser security policy earlier in this conversation. No alternate browser surface, raw CDP, Playwright, or indirect browser access was used to bypass that restriction. No new implementation screenshots were captured. Therefore the supplied reference and revised implementation have not been compared at matching viewport/state, and overflow, spacing and theme appearance at 375px, 640px, 1024px and desktop widths remain visually unverified. Existing earlier QA passes above describe other changes and do not establish a pass for this redesign.

final result: blocked


## 2026-10-24 responsive layout shared across resources, entities/components and scenes

Extended the preceding public-gallery layout to the existing model, picture, audio, video, voxel, particle, entity, prefab, phototype and own-scene list pages. Together with the public gallery, all eleven ViewContainer consumers now select the uniform responsive grid explicitly. Existing image/video aspect-ratio calculation remains unchanged; legacy voxel/particle card actions also remain intact.

Shared implementation:

- Uniform-card sizing, two-line titles and metadata spacing live in ViewContainer, alongside the shared StandardCard metadata truncation and per-card container query from the preceding change.
- Below a 640px collection width, list rows put the name, checkbox and actions in the first row, with author/date/size/resource-count information underneath. Action menus remain visible on compact rows. The old duplicated public-page list rules were removed.
- PageActionBar wraps controls based on its own available width. Search, scope filters, sort/view controls and batch actions retain their handlers. Resource scope selects can wrap individually. Pagination wraps within the parent width.
- Deleted obsolete dense-breakpoint props/imports from the upgraded pages and the old dense card-content padding overrides from entity/scene lists.

Verification: full frontend type-check passed. The targeted ten-file regression run passed 182 tests, covering shared cards, compact radius tokens, public grid/list tap and one-second hold behavior, scene property filtering, entity asynchronous loading, model deep-link details, four resource types' asynchronous updates, prefab/phototype preservation, and resource scope filters. Targeted ESLint, Stylelint and formatting checks passed. These checks establish compilation and the stated behavior coverage, not visual correctness at specific widths.

The browser security restriction described above still prevents automatic rendered comparison. No bypass or alternate browser surface was used. The eleven revised pages require visual review in the local app at representative narrow, medium and wide collection widths, including selected/batch mode, long category labels and portrait image/video thumbnails.

final result: blocked


## 2026-10-24 user correction: natural-height masonry restored

This correction supersedes the two preceding uniform-grid entries. At the user's request, removed the uniform-grid branch, gridLayout prop/type and all eleven page opt-ins. Every grid page uses the existing Waterfall component again. Shared toolbar/scope/pagination wrapping, compact list rows, safe metadata truncation and the existing one-second long-press behavior remain.

Cards no longer share row heights or reserve a two-line title area. Titles and descriptions wrap naturally. Public example thumbnails now use loaded image proportions, matching StandardCard's existing automatic sizing; explicit resource aspect-ratio calculations remain intact. Waterfall columns are derived from collection width, gutter and a 208px minimum target card width, capped at six columns. Native thumbnail load events trigger the Waterfall renderer so changed image heights are incorporated into positioning.

Verification: full frontend type-check and targeted ESLint/Stylelint/formatting passed. The ten-file regression scope contains 183 tests; the nine unchanged suites and six existing public-page tests passed, and the added native-image/masonry regression passed after advancing the test clock past Vue's listener-attachment timestamp. That regression checks natural thumbnail proportions and renderer notification after a non-bubbling load event. The existing short-click, one-second long press and permission/filter tests remain passing.

Rendered layout comparison remains unavailable under the browser security restriction already recorded. No matching post-change screenshots were captured, so visual acceptance of the masonry layout is still pending local review.

final result: blocked

## 2026-12-29 主前端六套主题与白牌首页验收

本节只涵盖 1 至 6 号主题，沿用原名称、编号、域名设置和跳转。7 号「标准」仅核查回归。前面的验收记录保持原状。

### 画面依据与复现入口

- 原始依据包括用户的「截屏2026-12-29 20.56.33.png」局部图、改版前的浏览器截图，以及 [bujiaban.com 站点配置](public/config/domains/bujiaban.com.json)。历史提交 `f596446a` 的中文标题为「不加班AR创作平台」。开发白牌 [dev.xrugc.com](public/config/domains/dev.xrugc.com.json) 另有名称和图标。
- [日间模式](http://localhost:3001/web/index?lang=zh-CN&theme=modern-blue) · [夜间模式](http://localhost:3001/web/index?lang=zh-CN&theme=deep-space) · [赛博科技](http://localhost:3001/web/index?lang=zh-CN&theme=cyber-tech) · [暖阳橙韵](http://localhost:3001/web/index?lang=zh-CN&theme=edu-friendly) · [新粗犷主义](http://localhost:3001/web/index?lang=zh-CN&theme=neo-brutalism) · [极简纯净](http://localhost:3001/web/index?lang=zh-CN&theme=minimal-pure)
- 源图与实施图在本次会话的浏览器截图「同屏对比改版前后的开发白牌首页」「对照工作区首页的流程卡片、间距和快捷操作」「对比图片库改版前后的工具栏和缩略图容器」中成对显示。桌面视口 1280 × 720 CSS px，首页两张 JPEG 均为 1272 × 716 px，工作区及图片库对照均为 1280 × 720 px。每组按同一尺寸直接比较。用户截图仅用于辨认站名。
- 最终画面见会话内「验收主前端当前白牌、六张预览图和真实媒体并收起临时页」。本机主站视口 992 × 898 CSS px，设备像素比为 2，浏览器返回的 JPEG 为 984 × 891 px。布局读数以 CSS 像素为准。截图保存在会话里，未向代码库写入用户界面截图。
- 工作区采用真实 Vue 页面和本地样例数据，检查首页、侧栏、网格、列表、详情以及弹窗。另用不含账号信息的样例检查二维码和进度图。首页与独立控件预览的控制台均未报告错误。

### 问题与复测记录

| 级别及位置 | 观察到的问题 | 修正及复测 |
| --- | --- | --- |
| P1 · 本机白牌 | 开发环境默认回退到开发白牌，预览名称与不加班站点不符 | 只覆盖本机被忽略的开发环境变量。标签页、导航、首屏、图标均符合历史配置。另用开发白牌逐一切换，仍保留其独立名称 |
| P2 · 首页首屏和授权页 | 原彩色卡片浮在实拍图上，产品标签会盖住图片 | 六套主图各有缩略图并置于独立切换栏，实拍图作为演示入口。设备照片按原比例居中，标识放在浅色底板内，标签在图下 |
| P2 · 手机和平板 | 收起的侧栏留下阴影，窄屏按钮分行，静物主图偏右且贴近切换栏 | 收起时隐藏侧栏并消除投影。320 × 568 下站名完整、两个按钮同排。390 × 844、768 × 1024 及 844 × 390 复查主图、切换栏和抽屉 |
| P2 · 长站名 | 390 宽英文和 1120 宽日文站名出现省略 | 可均衡换为两行，长导航提前收起。英文复测宽度 185/185，日文 255/255，分别为可见宽度与内容宽度。另核查简中、繁中及泰文 |
| P2 · 深色页面 | 通用深色值盖过夜间和赛博主题的色板，原色图表与页面边界不清 | 已选主题使用各自色板。工作区创作流程、平台示意图、素材信息、进度条和色板各自有主题容器。紧凑和宽屏菜单均保留七项，前六项显示对应小图 |
| P1 · 深色扫码区 | 微信组件在深色模式绘制透明底白码，直接加白底可能丢失对比 | 只反转微信深色码的画布，图标独立保留。局部截图「查看深色主题下的扫码图案、彩色进度条和主题选择器」与「对照日间扫码留白与主题色面板、存储空间进度图」均显示清晰的黑码白底 |

### 视觉与操作核查

- 正文使用系统字体，中文回退苹方或微软雅黑。首页大标题按风格使用 400 至 900 字重，行高约 1.08，字距按字体调整。极简主题使用衬线标题。正文与控件保持常规字距，实测中小字号、抗锯齿及中英混排可读。
- 桌面首屏给文字和主图各自留出空间。工作区 1280 宽时四步并排，窄内容区用两列。核查 1440 宽菜单的选中标记、键盘焦点、原登录入口、图片库列表和网格切换、移动端抽屉及授权入口。
- 七套预设各检查 13 对文字及背景色，最低对比度约 4.99∶1。此结果仅针对预设纯色组合。彩色预设的选中标记会根据底色切换深浅，上传阶段保留原色含义。
- [主题图片](public/media/themes/)包含六幅独立背景、六幅对应小图和一张原演示图缩略图。照片、品牌图标和 Blockly 标识均沿用原资源，未见明显压缩块或透明边缘异常。域名提供站名和介绍，保留产品名、演示视频编号和原跳转地址。
- 「标准」四份专属 SCSS、解析后的主题配置和编译出的 185 条专属样式规则与改版前一致。1280 宽时原悬浮卡会压到不加班较长的介绍，依照范围保留旧版布局。未使用真实账号执行扫码、上传或发布，未验收外部插件页面。
- 本地使用 Node.js 24.15 和 pnpm 9.15.0 完成类型检查、生产构建、486 个文件中的 6,734 项测试，以及本次涉及文件的 ESLint、Stylelint 和 Prettier 检查。已逐一比对构建包内的 13 张 WebP 和两套域名配置，临时样例页已清理。

final result: passed
