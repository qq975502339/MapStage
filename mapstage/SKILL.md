---
name: mapstage
description: Use when the user requests MapStage or narrative map videos, previews, or revisions. 适用于「/mapstage」「历史地理视频」「地图镜头」「路线移动」「全国定位图」「古卷底图」「纯 2D」「2D 转 3D 纸艺全景」及相关配音、Vidu 数字人、审片返修、HyperFrames、Remotion 和 Playwright 工程。
---

# MapStage · 历史视频的地图舞台

给历史 / 地理 / 战役视频做**可逐帧复现**的地图镜头。三层，各一份规范：

| 层 | 文件 | 规范 |
|---|---|---|
| Look 底图 | `preset.json` v3（调参台导出） | [references/look.md](references/look.md) |
| Story 叙事 | `story.json` v1（地点 / 路线 / 地名节拍 / 镜头 / 字卡） | [references/story-spec.md](references/story-spec.md)、[references/camera.md](references/camera.md) |
| Stage 舞台 | `window.__mapstageSeek(t)` | [references/hosts.md](references/hosts.md) |

官网（文档即本目录 `references/`）：https://hopechen067.github.io/MapStage/

## 何时用

- 路线行进、会师、包围、地名点亮、全国 / 区域定位等地图段。
- 需要过国内视频平台审核的中国地图画面。
- 需要按时间逐帧截取、可断点续拍的地图镜头。

不用于：交互式 Web 地图产品、导航测绘、与地图无关的视频特效。

## 视频制作工作流与人工确认

**默认连续执行。** 先读用户要求、当前工程、已有素材和上次确认记录，从第一个未完成的步骤开始。下文标为“自动”的步骤由 agent 负责执行、检查、修复和复测，完成后直接进入下一步。报告进度不用等回复。只有下表中需要用户确认的适用节点或确实需要用户决定的阻碍才暂停。只做地图、分镜、预览或局部返修时，按用户指定的范围交付，不扩展成整片。

### 哪些地方需要人

| 节点 | 何时停 | 给用户看什么，确认后做什么 |
|---|---|---|
| A · 制作需求 | **有关键缺口才问**。用户的原始委托就算第一次参与，信息够用立即开工 | 只合并询问无法从上下文确定、会改变成片的选项，附建议。回复后直接制作 |
| B · 文案定稿 | **代写或实质改写时**。已有定稿且未改原意、只作字幕断句或用户已明确委托 agent 自主定稿时跳过 | 给完整口播稿、预计时长和关键存疑点。定稿后自动做分镜和预览 |
| C · 预览审片 | **出终版前**。先自行修好能发现的技术问题，再交当前版本供审片 | **严禁把静态 50 帧接触表当作审片交付物给用户看节奏**（静帧拼图根本看不出节奏与动感）。长片（≥90 秒）在渲染整片之前，**必须先渲染并交付一段 45–60 秒的核心示范段带配音实片 MP4**（含开场钩子 + 核心动态地图演绎 + 实拍/底部 `dock` 高潮切换，默认免费 Edge TTS 原速配音），让用户直接看真实动态节奏与声画同步；用户确认示范段节奏满意后再渲染整片 |
| D · Vidu 授权 | **需要新生成且尚未获得本次授权时**，必须在上传人像、干音和提交计费任务之前停。无需数字人、只占位或已有可用视频则跳过 | 说明使用的人像、声音、时长、分段、分辨率、积分估算或费用不确定性，确认素材使用权、对外上传和扣费范围。可与 C 一次询问，分别确认 |
| E · 成片验收 | **交付终版时**请用户验收，给出文件后结束本轮，无需再等一句话才交付 | 交付 MP4、字幕和验收摘要，注明实际主持人素材、未解决限制及返修入口。收到修改要求从第 10 步继续。发布、外发另需明确授权 |

已有定稿时通常由用户提出需求、审预览、验成片。代写增加一次审稿，新生成数字人可能增加一次授权。**这是参与节点，不是每期必须问满的次数。** 已明确给出的决定不重复问。用户要求额外审核某一步时按要求停。只问当前需要的决定，用户在某一步说“可以”只适用于当时展示的内容和授权范围。沉默、催进度、已有密钥或“继续”不能代替未取得的批准。

### 13 步执行顺序

1. **接收需求（A）。** 明确题材、起止与经停点（如适用）、时长或口播、画幅、模式、主持人安排、工程及用途。沿用同工程的已定配置。用户只给选题并委托策划时，主动提出叙事范围、路线、音色与版式，随稿一起确认。不要让用户选技术宿主、填坐标或写 JSON。
2. **自动查证和备稿（需要时到 B）。** 查核年代、地点、数字、路线及来源。优先工程坐标表，外部地名检索结果交叉核实，使用 WGS84 `[lng, lat]`。示意位置用 `confidence: "C"` 和 `approx: true` 标明。存疑处列明依据和选项，随审稿或审片核对。歧义会改变叙事主线且无法自行查明时才提前询问。无稿代写或润色初稿时，先按 [写稿与机制拆解规范](references/scriptwriting.md) 定出核心矛盾问题、单一隐藏变量、3–5 步因果链与结尾升维句，再按目标时长和字幕句长出稿。
3. **自动拆分镜（导演分镜 + 节奏表）。** 按句列出起止时间、口播、地点、动作及结果、景别、镜头运动、字卡、音效，并标出素材（地图 / 全景 / 实拍片段 / 档案照 / 原文截图）与主持形态（split / pip / window），同时写明这一句的节奏作用（钩子 / 证据 / 过渡 / 结论）。必须按导演视角排节奏：地图为主体，主持人与实拍按段落轮换穿插；不能整片从头到尾一个版式不动（纯地图或明确无主持的片子除外）。规则见 [presenter.md](references/presenter.md) 和 [sourcing.md](references/sourcing.md)。已有口播按实测时间切分，合成语音后再校准。普通分镜不单独报批。
4. **自动制作地图。** 编写 `story.json` 的 `sites`、`regions`、`eras`、`routes`、`markers`、`beats`、`shots`。用 `fit` 和安全区取景，校验古今地名、疆域状态、路线方向及显隐。按 [叙事规范](references/story-spec.md) 和 [底图规范](references/look.md) 自查。
5. **自动按模式分流。** `story.mode: "2d"` 适合政经、外交、数据对比，默认暖纸底图和地形 1.0（夸张 ≤ 2.0），跳过全景。`"2d-3d"` 适合工程、险关、战役，使用 `look.basemap: "paper"`、`look.terrain: false` 和共用 `look.paperPalette`，按下文 Papercraft 流程逐场制作并接入 `panoramas`。旧 2D 工程可沿用并添加全景。
6. **自动包装。** 编写 `pack.json` 的字幕、章节、金句、图表和信息卡。两种模式共用包装。9:16 竖屏主持人版用 `layout: "split"`，默认 **上 62% 地图（`1080×1190`）+ 下 38% 紧凑口播区**（可通过 `splitRatio` 覆盖，3:4 旧片自动兼容 64/36），`pip: { "enabled": true, "label": "主讲人" }`。无素材时保持静态占位，禁止模拟口型、眨眼、音量条或自行用角色气泡顶替主持人。有现成授权视频时设 `pip.src`。满屏可用 `full` 加悬浮窗，明确无主持人则用 `full` 并关闭 pip、移除主持人气泡。
   - **实拍/档案素材**：用 `pack.media[]`（`clip` 帧序列 / `photo` 静态图 / `doc` 报刊档案截图，`layout: frame / full / backdrop / pip`，支持 `transition: "cut"` 零闪动连续快切、`masthead` 报头与 `highlights[]` 荧光笔划重点），每条必须带 `label`、`credit`、`license`；单条建议 1.5–6 秒（2–3 镜快切组单镜可 1.0–2.5 秒、整组 ≤3 镜且 ≤8 秒）、不紧挨重复；全片占比历史/地理类 ≤35%，时事类可设 `"genre": "current"` 放宽到 50%。取素材、抽帧、出处见 [sourcing.md](references/sourcing.md)。`runtime/make-credits.mjs` 生成 `CREDITS.md`。
   - **高张力版式组件与 `hero: true`**：`pack.overlays[]` 共 18 种（原 6 种 `note / bar-chart / compare / fact / quote / treaty` + 新增 12 种精选解读组件：**`versus`**、**`chain`**、**`verdict`**、**`newspile`**、**`share`**、**`rank`**、**`line`+`bands`**、**`ask`**、**`voices`**、**`graph`**、**`wall`**、**`tree`**），另配 **`media[kind="doc"]`+`highlights[].spot`**（报刊档案卡 + 荧光笔聚光划重点，合计 19 套版式能力）；全片建议在唯一最重高潮金句或 `verdict` 卡标 `"hero": true`（触发金光闪帧、`1.12→1.0` 沉稳落位与 `impact` 重音）。
   - **数字人形态**：一条片可按段落混用 `split`（地图 64% + 底部口播区）与 `pip / window`（满屏地图 + 圆窗/竖窗），默认开启 `pip.morph: true`（0.4s 确定性平滑变形）；不做主持人全屏（`mode: "full"` 会被 lint 拒绝）。每段至少停 3 秒、30 秒内不超过 4–5 次、切换点对齐字幕句界；平台底部留白用 `safeArea.bottomPct`（如 0.18）。规则见 [presenter.md](references/presenter.md)。
7. **自动制作声音并校时。** 有录音时复用原声，无口播需求时跳过配音。需要合成语音时沿用已授权的服务和音色。可用 `runtime/build-audio.py` 生成旁白、音效（自动含形态切换 `whoosh`、档案划重点 `tick`、高潮 `impact` 并校验每分钟 SFX 密度）、自动闪避的 BGM 和 `--srt` 字幕，需要数字人时另存 `--voice-only` 干音。使用 `--auto-align --write-pack <新文件>` 后还须主动同步故事时长、镜头、全景、章节、卡片及音效。检查逐句截断、错读、音量与首尾同步，修好再预览。
8. **自动预检硬门禁与内部自查（不可跳过，但不把拼图甩给用户审节奏）。** 复用本地服务或从技能目录启动 `node site/serve.mjs`，通过 HTTP 加载。起渲 MP4 之前**必须**先跑 `python mapstage/runtime/precheck-video.py --story <story.json> --pack <pack.json> --out-dir <dir>`（内部技术排查，不作为交付物）：
   - **静态硬门禁**：自动执行 `check-rhythm.mjs --allow-warnings`（拦截未知顶层字段、`editorial` 默认禁 `layout="frame"` 与禁缺 `biomes[]`、`biomes[]` 禁 3/4 轴测建筑侧转超 `±25°`、`≥180s` 长片硬下限、近现代真素材占比 `≥ 40%`、连续裸图空档 `≤ 6.5s`）+ `check-sync.mjs`（0 漏点、0 抢跑、0 孤立脉冲）。`render-video.py` 起渲前也会自动复跑这两道门禁，不通过直接拒绝起渲。
   - **内部技术抽帧自检**：仅由 agent 内部自查裁字、漏图、白板与错位并修净；**严禁拿静态 50 帧接触表让用户审片看节奏**。
9. **1 分钟核心示范段带配音实片审片（C · 长片必经，先看动态节奏再渲整片）。** 凡长片（≥90 秒），在渲染整片前**必须先用 `render-video.py`（配免费 Edge TTS 原速配音）渲染并交付一段 45–70 秒的核心示范段实片 MP4**（要求：**主持人全片仅 2 次大块稳态切换、实拍大段落成块、100% 旁白有什么画面才出什么、零多余无关元素**），直接交可播放 MP4 让用户亲眼听配音、看动效与切镜节奏；收到用户认可示范段节奏后，再一次性渲染完整长片进入第 11/12 步。短片（<90 秒）可直接交付全片预览 MP4。**强制交付前 1 FPS 全片观影自检（严禁只看 8 帧拼图就交片）**：任何示范段或成片 MP4 渲染完成后、交付用户前，agent **必须用 `read_file` 的视频帧模式按 `FPS: 1` 逐秒通看整段 MP4**，把所有切镜闪帧、圆窗压标题、角标压章节条、动画迟到、死屏空档与跑题素材全部修净复看通过后，才允许交给用户。
10. **自动返修。** 根据自然语言、时间点或审片标注修改。时长不变且改动局限时用 `runtime/patch-video.py --ranges` 或 `--review`，检查拼接点。时间轴、全局样式或跨段依赖改变时重建受影响的时间轴、音轨与画面。新版预览标出改动区间，返回 C。只调字幕显示时间且原声未变时复用原配音和数字人，复查同步即可。改口播文字、语速或人声时才重做相应配音并核对数字人口型。仅重试同版本技术故障不重复审片。
11. **接入口播（需要时到 D）。** 仅在用户需要新数字人、预览通过且本次授权齐备后，用 `runtime/build-avatar.py --image … --audio … --out … --write-pack …` 以定稿干音驱动 Vidu。长音频分段生成、轮询、下载、拼接，将结果写入该工程的 `pack.pip.src`。有 `pack.pip.shots[]` 时改用 `--pack <pack.json>` 逐段生成（先 `--dry-run` 看段清单与动作时间轴，再正式跑；`--redo` 才重做），按输入哈希复用缓存、按 `task.json` 续查未完成任务，生成后回写各段 `src`。检查口型、接缝、裁切与首尾。复用已确认混音，避免重复配音或再用 `--avatar-image` 重复下单。静态占位与无主持人版直接进入第 12 步。
12. **自动输出终版。** 预缓存机位，按确认的画幅、分辨率、帧率和音轨逐帧导出。核对实际文件归属、全片解码、时长、帧数、音视频轨、字幕、首中尾、各转场和返修点。审片台存在时检查它加载的是本次文件。发现问题自行修复复测。
13. **人工验收（E）。** 交付检查过的文件和必要说明，保留可继续返修的工程与版本。

### 确认、异常与续做

- **预览分两种路径。** 无包装的标准横屏走 `runtime/render.mjs preview`（960×540@10），用户确认对应版本后由 agent 执行 `approve` 再 `final`（1920×1080@30）。有包装或自定义画幅走 `runtime/render-video.py`，显式传入尺寸、帧率与所需的 `--pack`、`--audio`。这条路径由 agent 执行相同的审片规则。竖屏保持原比例，不能套用横屏尺寸。预览与终版分开存放。
- **确认跟随版本。** 在工程工作目录记下已定需求、文案、预览版本和路径、用户确认范围、Vidu 任务 ID 与分段结果、下一步。已确认事项注明对应回复或版本，不能凭文件存在推断用户已确认。不要记录密钥。变更只重新确认受影响的部分。已约定的占位换真视频、提高分辨率不要求重复审片。改变已审叙事、路线或节奏需更新预览。更换人像、干音或增加未授权费用需重新确认相应授权。
- **中断后先查进度。** 对照对话、工程和产物核实状态，复用有效结果。已提交 Vidu 任务按原 ID 查状态并取回结果，不能因超时、断线或新会话直接重发。缺少 ID 时先查生成日志、已有分段和可访问的任务记录。仍无法确定是否已扣费时，说明重复计费风险，暂停重提并请用户决定。密钥放在本地 `.env.local`。缺授权、必需素材或关键判断时先完成独立工作，再一次性说明缺什么、影响哪一步、可选方案。不得把例行检查、可重试的故障或内部工具选择转交给用户。
- **示例。** 用户提供定稿，指定 9:16 竖屏、`2d-3d`、底部静态占位和已有配音。直接做完第 2–8 步并交预览。用户通过后跳过 Vidu，自动输出并交付终版。若只要求预览，就在交付预览后结束。

起步模板：`site/examples/route-march.html`（路线行进）、`seek-contract.html`（时间契约）、`camera-fit.html`（自动取景）。工具函数在 `site/assets/stage-kit.js`（`MapStageKit`，Story 运行时原型）。

## 硬规则

**合规**（默认开启，见 [compliance.md](references/compliance.md)）
- 不画省界、国界；不加雾化、暗角（`vignetteStrength` 录制按 0）。
- 全图时台湾、海南、南海诸岛、海岸线完整，不用裁切躲开。
- 封面和片头 3 秒不放陷人、溺水、倒地、尸体。

**镜头**（见 [camera.md](references/camera.md)）
- 一句口播最多一次有目的移动，到位停稳，只缓推 6–7% + 俯仰 3°。
- 机位由地点集合按安全区 `[0.06, 0.22, 0.94, 0.78]` 反算；全线总览单独放宽上限。
- 「地图平淡」靠画面变化解决，不靠加大地形夸张。

**叙事**（见 [story-spec.md](references/story-spec.md)）
- 地名出场后不卸载，只切 normal / active / dim；变暗用颜色不用透明度。
- 颜色表示谁的行动：红军 `#c0272d`、敌方 `#5f7182`、西路军 `#7a1430`；箭头与牌子同色。
- 同屏 primary 路线 ≤ 1、reaction ≤ 2、部队名牌 ≤ 2、弹窗 1 个 ≤ 3 行。超了报错，不静默裁。

**录制**（见 [hosts.md](references/hosts.md)）
- 只用 `jumpTo` + 等 idle；录制路径禁止 `easeTo` / `flyTo`。
- 录制前预缓存所有机位（冷缓存第一遍与之后的帧不一致）。
- `pixelRatio: 1`、`raster-fade-duration: 0`；无头 Chrome 加 `--disable-gpu-rasterization`。
- 调参台 `/studio/`（`tuner/`）只调参，**永远不做终版渲染宿主**。
- 出片走 `runtime/render.mjs`（标准横屏纯地图）或 `runtime/render-video.py` + `runtime/build-audio.py`（带包装或自定义画幅成品 + Edge/豆包语音 TTS + SFX + 自动闪避 BGM，长片加 `--fast`）；局部返修走 `site/review.html` 标注 + `runtime/patch-video.py` 局部重渲拼接；非实时数字人口播走 `runtime/build-avatar.py`（Vidu S3，密钥放 gitignored `.env.local`）。
- HyperFrames 不要直接跑活地图（实测黑底），把烘好的视频当 `<video>` 合成；Remotion 用 `templates/remotion/MapStageScene.tsx`。

## 2D 转 3D 默认流程（Papercraft）

0. **按旁白和主题定场景身份（先写身份卡，再布景）。** 每段全景服务的是那几句旁白和那个历史时刻，不是一套通用模板。动工前先写下这一场的身份卡，放在全景 `.mjs` 顶部注释里：**主题与年代 · 地点与地貌 · 季节与天气 · 时段与光线 · 3–4 个主色 · 建筑风格与屋顶/墙体材质 · 标志物与主角 · 镜头运动**。依据从旁白里找：旁白给出的季节、时段、天气、地点就照它做，没给的按该地该年代的史实与地理合理补全。跨场**至少 5 项必须明显不同**（季节、主色、地貌重心、建筑与屋顶、水面占比、光线时段、镜头角度、主角载具）；共用的只有纸艺材质语言（卡纸、纸切边、印刷纹理、投影、折纸层叠），**不是**配色、道具和机位。禁止把一套固定配色（暖白底 + 红瓦白墙小屋 + 橙红秋叶树 + 青绿水面 + 暖金侧光 + 推近停留拉远）当成默认模板套给每一场。
1. **先定画面、切卡与对位（必须走官方 `vendor/papercraft` 的 `imageCard` 立牌管线，严禁 JS 硬拼丑陋几何体）。** 动工前必读 [Papercraft 技能](vendor/papercraft/SKILL.md)、[image-gen §8](vendor/papercraft/references/image-gen.md) 与 `vendor/papercraft/assets/gallery/` 标杆图（`desert-oasis.jpg` / `canal-town.jpg` / `harbour-dusk.jpg`）。**所有 3D 全景里的山脉、建筑、灯塔、船只、列车、载具、吊机、树木、帐篷、动物等具象主体，严禁用 JS Canvas/Three.js 原始矩形/三角形/球体硬拼（画出来什么都不像且与 2D 图标割裂）**，一律走官方三步法：
   - **① 生成 2×2 图标画风立牌表**：用 `image-generator` 按与 2D 精绘图标 100% 统一的画风（**明快赛璐珞平涂 + 利落深墨勾线 `#1c2633` + 零透视正/侧立面 + 平直底边 + 零投影 + 100% 纯品红 `#FF00FF` 底色**，物体内部禁用品红）生成 2×2 立牌表；
   - **② 官方脚本精切透明 PNG**：跑 `python mapstage/vendor/papercraft/scripts/extract_cutouts.py <sheet.jpg> --out <cutouts_dir> --names <n1,n2,n3,n4> --sheet-preview` 自动去溢色切图，并核对 `_preview.png` 无错序、无残留品红边；
   - **③ 官方 `imageCard()` 挂载「图标画风纯正纸艺」3D**：将切好的透明 PNG 统一加 **4px 纯白模切立牌白边**（与 2D 地图图标白边 100% 一致）并微提饱和度/亮度；`await img.decode()` 后调用 `paperkit-3d.js` 的 `imageCard(img, { height, paper: H.paper, thickness: 0.08, cross, flipX, contact: 0, tooth: 0, edgeColor: '#ffffff', back: 'mirror', rim: 0 })`（`tooth: 0` + `contact: 0` 彻底去除复古棕色纸纹与底边脏影；灯光用纯白日光 `key: '#ffffff'` + 蓝灰清爽影 `leak: '#7d9db8'` + `stock: '#ffffff'` + `vignette: 0`，避免把干净图标滤成土黄做旧感；重复立牌按 `(src, height, cross, flipX)` 缓存并 `.clone()` 加速渲染）；树/帐篷/灯塔开 `cross: true` 十字插接立体化，山脉与沙丘用前后多层错落叠片（`flipX` 错开避免复制感），带文字的船身/标牌严禁 `flipX` 以免出现镜像反字，卡片朝向保持饱满 3/4 迎镜（绝不薄成一条刀片线）。3D 底纸与 2D 亮色地图 100% 衔接（暖珠白 `#fbf7ed` + 晴空蓝水域 `#49a6d4` + 纯白海岸切边，不画生硬黑水岸线）。沿平面地图推进到对位点。
   - **④ 严守官方 `vendor/papercraft/SKILL.md` §1 Law 8 & Law 12 密度与生命力硬指标**：绝不允许「空地上零星摆几个模型」！每场 3D 必须备齐 **~16–24 种不同立牌素材**（至少 2–3 种建筑、2–3 种山丘/沙丘/岩石、2–3 种植被、多款不同船只/车辆、货箱/灯柱/栈桥/吊机、人物/工人群/动物、飞鸟），全场布设 **100–250 件立体纸件（`__papercraft.cards()` ≥ 120 张卡片，焦内清晰带空地率 `barePct ≤ 55%`）**，按 **4–8 种不同道具紧簇成组**（同款建筑/山脉在画内尽量不超过 3 个完全一致的复制体），并在前景底角压入大号微距虚化纸件强化微缩景深，同时叠加 **3–5 种动态生命**（航船与尾流、盘旋飞鸟、公路车流、劳工/工程师人群、缕缕轻烟或彩旗微摆）！
2. **制作一张按真实 GeoJSON 海岸线/河道投影的共用底纸（唯一统一流程）。** 用 Papercraft 的 `assets/templates/popup-3d/harness.js` 起独立场景，在 `H.printGround()` 里必须用 `project([lng, lat])` 投影真实 GeoJSON 海岸线、河湖与运河轴线（陆地 `#fbf7ed`、水域 `#49a6d4`、白边岸线 `#ffffff` 与 2D `look.paperPalette` 100% 同色，山林/掘槽用径向渐变柔和融入陆地，严禁画出一块无视海岸线的死板方形贴纸）。`startBuiltPanorama(H, DUR, ground, project)` 导出 `groundPrint()` 后，宿主 `mapstage-story.js` 会**自动仅在该 3D 场次进出 ±2 秒窗口内**把这张底纸按近景缩放平滑铺回 2D 地图（非 3D 镜头自动隐藏，绝不漏贴方块）。
3. **西伯利亚同款 `bindMapCamera` 无痕 2D↔3D 对位交接。** 纸景首次就绪和回跳到本地时间 0 时，所有白边图标风立体纸件都已立起接地。所有 3D 场景统一调用 `startBuiltPanorama(H, DUR, ground, project)`（默认开启 [bindMapCamera](site/assets/panorama-camera.mjs)，绝不拆分成双模式），由 2D 地图在 `t0 - 1.8s` 先把 `shots` 平滑推近到 3D 中心经纬度、匹配俯角与朝向（`pitch ≈ 56°–58°` 对应 3D 俯角 `32°–34°`，`bearing = -startYaw`），让 `matchDistance` 精准落在 `bounds` 覆盖半径内（例：`scale=120` 配 `zoom=11.6`，`d≈51` 稳稳落在 `±88` 纸板内，0% 白板！）。叠化（`fade: 0.55–0.60s`）期间宿主自动淡出 2D 路线/标点并无缝切入 3D 图标风演绎，演完再自动拉回 2D 地图。
4. **按镜头构图充实场景。** 前景布置贴近镜头的岸石、植被或围栏，中景围绕主体布置有用途的配景（站台货场、桥隧、栈桥、码头、街巷等按地点选），远景用分层山体、林带或腹地建筑交代环境。植被、屋顶、墙体材质、岸边构件都要服从身份卡：地貌决定山形与水面占比，年代与地域决定建筑形制与材质，季节决定植被与天气；不要把上一场的房屋、树种、码头和动物原样搬过来。用最终画幅检查主体旁的空洞、重复成排的道具、遮挡和观众能看清的细节。可参考 `paper-dressing.mjs` 的做法，但只借做法，不照搬道具清单。**先算可见窗再布景。** 按最终画幅与机位（`target`、俯角、`dist`、`fov`）反算地面可见范围——竖屏推近机位通常只有约 40–45 世界单位宽、80–100 深——把主体与中景全部摆进窗内，再向边缘扩远景；写完必须截图确认没有大段内容落在画外。**每场自带色板与光照。** 不要整体展开 `railwayLight` / `railwayLens` 或 `railwayPalette`，否则多场必然同色同光；本地定义 `C`、`light`、`lens`（雾色/雾量、曝光、tint、暗角）。俯视机位下第一眼颜色由屋顶、甲板、上层建筑等朝上的面决定，不要只改侧面。强暖色主光会把蓝灰类冷色染成暖棕；需要冷暖对比时降低主光饱和度，并加大冷色补光与冷 tint 保住冷影。
5. **接入时间轴并验收。** 用 `story.panoramas[]` 的 `{id, src, t0, t1, fade}` 编排。全景页面提供同步的 `window.mapstagePanorama.seek(localSeconds, view)`，异步初始化完成后向同源宿主发送 `mapstage-panorama-ready`。在最终画幅检查 2D 近景、叠化、全景首帧、运镜中段及切回 2D 五个时点，再拖回首帧确认布景完整。叠化帧里 2D 与 3D 的岸线、路线、纸色和主体大小应对齐，且不残留 2D 路线、载具或文字双影。只共用色板、首帧仍在展开、或主体周围缺少环境层次，都需要返修。**多场时把所有全景首帧并排成一张接触表，遮住字幕应能一眼分出各是哪一场**；分不出就是配色、道具或机位同质化，返工。参照 [西伯利亚铁路示例](site/examples/story-siberian-rail-3d.json) 与其中全景页面的写法。

**逐句核验动作和结果。** 从口播提取主体、动作、对象和动作后的状态，逐句指定动作时间窗。施工过程要能看到进度，运输要能看到货物跟随载具，改道后的全局图应保留新路线并收掉过期路线。在实际出片版式下检查地名、疆域、字幕和包装卡片。用 `node runtime/verify-panoramas.mjs <站点根> <story路径> <pack路径>` 验证分层、反向拖动、分屏与满屏。动态拼出的资源须在镜头 `dependencies` 里列全，防止续拍复用旧帧。

**成片检查。** 口播素材未就绪时保留静态人物占位符，不能添加模拟口型、眨眼或音量动画。等 Vidu 数字人视频生成后再通过 `pack.pip.src` 接入。没有主持人时用满屏且关闭 pip 和人物气泡。时间轴修改后重新配音，检查语句未被截断。审片文件优先使用 `out/<工程名>.mp4`，打开对应工程核对片长、画面与音轨，切到实时预览核对同一时间点。

**全景制作实操要点（通用，与主题无关）**
- **焦点决定景深与雾。** 每帧用 `setFocus` 把焦点设在主体上，别停在默认原点或远景；景深按视图深度比值算（`focusBand` / `ramp` / `nearGain` / `farGain` / `maxBlur`），近景 `nearGain` 保持 1.0–1.1，过高会让前景道具糊成块；雾 `haze` 以**焦点世界坐标**为原点、按地面距离衰减，不是相机距离，`hazeStart` / `hazeEnd` / `hazeAmount` 按主体到背景的纵深调，雾量过大会整体发白发平。
- **机位先反算再调（严禁高空拉远露大白板）。** 竖屏 `dist` 与 `zoom` 必须用 `matchDistance(frame, zoom, lat, scale)` 提前反算，使 2D 进场/退场 `shots` 的 `zoom` 让 `d` 严格落在 `bounds` 覆盖半径内（如低纬度 `scale=120` 配 `zoom=11.6` 得 `d≈51`，高纬度 `scale=255` 配 `zoom=11.4` 得 `d≈52`），配合真实海岸线底纸实现 100% 无白板、无方块、无跳变的西伯利亚同款 2D↔3D 丝滑钻入钻出；`story.panoramas[].fade` 保持 `0.50–0.60s`（硬上限 `0.70s`），起止点完整包住对应旁白句。
- **朝向与位移按相机方位取。** 纸件默认 `yaw` 面向相机；相机在 +z 或 −z 侧不同，固定朝向的纸件（山脊、补丁、岸线）与 `yaw` 要按相机方位加 π 或重算，否则出现斜刺或背面；前景道具沿深度方向移动时符号按相机所在侧取，别推出画外。
- **摆位用几何自检。** 水面/陆地/轨道/岸线/街巷用多边形内外与点到折线距离判定（如 `inBay`、`shoreDist`、`railDist`、`pathDistance`）加主体退让区，别凭目测坐标；写完后用 node 抽样验证关键点位（船在水里、房在岸上、道具不压轨）。
- **打印成本与共享。** 树、山脊、石头等重复件用 `H.printed` 印一次、`popup` / `stack` 多处复用（每种变体 3 个左右，用缩放与 `yaw` 打散）；远景与会被虚化的件降 `res`（`stack` 用 0.56–0.7）或 `effects: 0`；build 超过十几秒先看 `__papercraft.printStats()` 找最慢的印刷。
- **动态主体在两端收住。** 列车、船、烟、雾、雪等 `onStep` 动画用 `smooth(0.3, duration - 0.3, t)` 包住启停，开场从静止对齐 2D、片尾回到静止；`startBuiltPanorama` 就绪/重播会把 hinge 放平，自定义的风摆 `swayAmp` 等状态在 `H.onRestart` 里恢复。
- **填充成簇不成点。** 用固定 seed 的确定性随机 + 避让区 + 只填 `inFrame` 可见区，按林带、河岸、坡面成簇成带地摆，别全图均匀撒点（像盖印章）；同种道具控制在少量变体。
- **印刷水色先校准。** 纸纹与暖光会让印刷色偏暖或发灰，水色等大面积色用 `P2.mix` 向邻近环境色靠 0.3–0.4 再印，避免纯饱和色发塑料感；水面 `markColor` 密度 0.5–0.9 即可，过高会成噪点。

## 地图与素材规范

**精绘透明 PNG 地图图标库、2.5D 水彩手绘融合图集、角色气泡与图表**（见 `schemas/story.schema.json` · `schemas/pack.schema.json`）
- **2.5D 水彩地图默认视觉与通用常驻图集（新片默认首选）**：新叙事地图片默认采用 `look.basemap: "editorial"`（暖羊皮纸 + 柔顺山影 `terrain: 0.9` + 四层浅海光晕 + `pitch: 24°–36°`），结合 **`biomes[]`** 地表贴层（绘制在 MapLibre 水系图层之下，自动被真实海岸线裁切、无贴纸感）、**`actors[]`**（`glide / race / queue / brake` 动态演戏 + 尾迹）、**`geoNotes[]`**（磨砂玻璃管实时液位计 / 海面大字引出线）、**`regions[].extrude`** 2.5D 台座拔起与 **`flows[]`** 资金/航流。
  - 通用基础 2.5D 水彩库已常驻 `mapstage/tuner/assets/sprites-25d/`（`index.json` + 18 个透明 PNG：山脉、热带林、棕榈、针叶林、船闸、货轮、1914 蒸汽轮、罗盘、红叉、港口 + 统一样式锚点 `style-ref.jpg`），**所有新选题零成本（¥0）直接复用**。
  - **按选题用 `doubao-seedream-5-5-261028` 增补专属物件**：遇到通用库没有的历史/地域特有物件（如丝路驼队、长城、战船、蒸汽机车、油田、城墙），调用 `python mapstage/runtime/sourcing/seedream_atlas.py --ref mapstage/tuner/assets/sprites-25d/style-ref.jpg` 一次生成 `3×3` 九宫格同色暖羊皮纸底图集并自动软边缘扣图（保留水彩脚影、彻底告别白边贴纸）。**两条硬红线由脚本自动拦截**：① 单张分辨率严格 **`≤ 2,610,000` 像素（261 万像素，默认 `1536×1536 = 2,359,296`）**；② **每条视频生图总预算严格 `≤ ¥1.00`**（记账在 `seedream_budget.json`，1–2 张九宫格仅 ¥0.18–¥0.36）；密钥放 gitignored `.env.local`（`ARK_API_KEY`），绝不入库。
  - **语义贴合、核心地标 2×2 大格与禁侧转硬规范（必须符合旁白语义、必须画得像）**：画出来或摆上地图的每一个物件必须严格匹配当前旁白语义、年代与地貌（讲 1914 蒸汽航运就用双烟囱蒸汽轮、讲沙漠戈壁不能摆热带棕榈、讲古代商队不能出现现代货轮）；生图后**必须先高分辨率目检整张原图**，确认造型准确、画得像、无畸变错年代后再切片入图，不合格就在 ¥1.00 预算内重写提示词重出。**三条通用建筑/线性工程铁律**：① **核心地标（三级船闸、大坝、大桥、关隘、深切峡谷）严禁挤进 3×3 小格**，一律用 `seedream_atlas.py --rows 2 --cols 2` 出 `2×2` 大格高精图（同享 `≤ 261 万像素` / ¥0.18）；② **3/4 轴测建筑严禁大角度侧转（`lintStory` 代码硬拦截 `|rot| > 25°`）**，出图时直接按地图真实走廊走向（南北 / 东西 / 西北-东南）生成并以 `rot: 0` 或 `flipX` 贴图；③ **运河/河道/峡谷等线性工程严禁用细线压树**，必须用 `biomes[].kind: "canal"` 在陆地开挖段画带切岸土堤与水光的真实河道（开放湖面由真湖水直接承接），并将两岸树林退让到河岸两侧。
  - **移动物件朝向硬规范（一切会动的内容头部必须朝向移动方向，可适度倾斜）**：任何沿路径/坐标移动的物件（`actors[]` 与沿 `route` 移动的 `markers[]`：轮船、列车、马队、车队、机群、箭头等）一律按屏幕空间实际运动向量 `(dx, dy)` 驱动 `actorHeadingTransform` 对齐朝向——2.5D 立面/轴测物件（如水彩轮船/列车，默认 `naturalAngle: -28`）开 **`isoFlip: true`**，向左行进自动水平镜像并随航向适度倾斜（头部始终指向移动方向、船身/车身保持直立绝不倒扣）；纯俯视物件开 `isoFlip: false` 做 360° 精准对齐。
  - **四档零遮挡与「空角优先留主持」排版红线（`mediaPolicy.noFrameOverMap: true`）**：严禁再用居中黑框 `layout: "frame"` 糊住地图路线和图标！**绝不要一见实拍素材就无脑扔进底部 `dock` 把主持人挤成圆窗**，每条素材/卡片按三步硬判定：① 仅开篇钩子或重磅全屏情绪冲击（≥6s）用 `layout: "full"` + 右上圆窗；② 其余一律由引擎自动扫描上 62% 地图的无遮挡空区（`MapStagePack.computeInsetRect`）——**避开该时间段内所有正在变化/活跃的元素（运动演员、正在绘制的路线、水位计/标注及其引出线、活跃地名/红叉、顶栏金句），自动算出地图上最大的安全空闲区域并用 `layout: "inset"` 把实拍镜头自适应撑满该区域（空区多大就放多大，不写死固定尺寸，支持 `pos` 指定偏好边/角或默认 `auto` 全局最大空区），底部 38% 稳稳留给主持人零切窗**（`check-sync.mjs` 同源核查并提示）；③ 只有地图四角全被活跃元素占满、或宽幅多栏对比/终局大卡放小角字会糊时，才落入底部 38% 槽位（`layout: "dock"` / `slot: "dock"`，并注明 `dockReason`），地图锁定 62%、主持人切右上金框圆窗、年号牌自动左移避让。
- **传统赛璐珞透明 PNG 图标库、角色气泡与图表**：`mapstage/tuner/assets/icons/` 另内置 12 枚 384px 赛璐珞透明 PNG 图标（`train/ship/factory/town/bridge/tunnel/cannon/fort/cavalry/tank/plane/wheat`）与 9 种矢量图标；`mapstage-pack.js` 内置 10 种角色原型与 19 套版式能力（18 种 `overlays` + `media[kind="doc"]` 档案荧光笔卡）。

**地形与瓦片**（见 [look.md](references/look.md)）
- raster-dem 源必须 `encoding: "terrarium"`（默认 Mapterhorn，备选 AWS Terrarium）。MapLibre ≥ 5 山影与地形共用一个 source id；`terrain.dualSource: true` 恢复两源。
- `style.terrain` + `style.sky` 在 `new Map()` 时写入（`enableStyleTerrain`）。网格起伏要 zoom ≈ 10–12、pitch ≈ 70 才看得出。
- 样式更新里不要无条件 `setTerrain`，只用 `setTerrainEx` / `terrainRise`；调参滑杆 `setTerrainEx(…, { budget: false })`。
- 瓦片不打包，运行时只从配置的 URL 取；只用有权使用的源。私人源写 `tuner/map-tiles.config.local.js`（gitignored，不外传）。
- 城池 custom layer 只在镜头移动或首次地形贴合时 `triggerRepaint`，优先 fill-extrusion。

**区域拆出**（平面投影，见 [region-isolate.md](references/region-isolate.md)）
- 拆出开启时把地形网格裁到轮廓（补丁版 MapLibre `tuner/vendor/`）：**一张网格**——内圈顶点 XY 吸附到裁剪 0.5 等值线；外圈顶点吸附到略短于 0.5 处并在 Z 上下沉（含拼接裙边），让混合三角形成为细竖墙；斜海岸轴向梯度为零时退到第一个 8 邻接交点；完全在外的底面丢弃。
- 不丢弃瓦片边缘的混合裙边面；不加第二道等值线墙；保留 `setTerrainEx`；此模式下**不要** `setData` 瓦片化羊皮纸遮罩（会冻住调参台）；不因拆出开启就 `flattenTerrain` / `setTerrain(null)`。
- 地球投影的拆出仍用「世界减多边形」羊皮纸遮罩。默认关闭；开启后用 `reliefCameraForFeature` 取景。演示中国轮廓取自 Natural Earth 10m 中国视角（含藏南、钓鱼岛、南海诸岛、十段线），是叙事轮廓，不是官方边界。

**数据**
- 水系 / 道路：OpenFreeMap 矢量瓦片（`vl-water*` / `vl-waterway*` / `vl-highway` 等），仓库不带水系数据文件，见 [water-overlay.md](references/water-overlay.md)。旧预设里的高亮水系 / 河湖名 / 湖描边键（`highlightRiver`、`showHighlight`、`showRiverLabels`、`lakeOutline`、`qilian*`）读入时丢弃。

## 参考

- 入门：[overview](references/overview.md) · [quickstart](references/quickstart.md) · [install](references/install.md)
- 规范：[look](references/look.md) · [story-spec](references/story-spec.md) · [camera](references/camera.md) · [compliance](references/compliance.md) · [hosts](references/hosts.md) · [scriptwriting](references/scriptwriting.md) · [sourcing](references/sourcing.md) · [presenter](references/presenter.md)
- API：[api.md](references/api.md)（`AntiqueMapFx` / `AntiqueVectorPaint` / `REGION_ISOLATE` / `MapStageKit`）
- 参数与配置：[参数列表说明](references/参数列表说明.md) · [tested-config](references/tested-config.md) · [runtime-perf](references/runtime-perf.md) · [city-tier-schema](references/city-tier-schema.md) · [water-overlay](references/water-overlay.md) · [tuner-workflow](references/tuner-workflow.md)
- 背景：[lessons-long-march](references/lessons-long-march.md)（规则从哪来）· [roadmap](references/roadmap.md)
- Schema：[map-preset](schemas/map-preset.schema.json) · [sample-sites](schemas/sample-sites.schema.json)
- 调参台源码：`tuner/index.html`（拆出 / 水系 / 城池 / 卫星）、`tuner/assets/tuner-vector.js`（配色：皮肤 / 海拔设色 / 等高线 / 图层颜色，已并入调参台；`vector-layers.html` 仅作 6.6 实验页保留）；样式 `tuner/assets/tuner.css`（token 与官网 `site.css` 一致），顶栏 / 分区导航 / 明暗 `tuner/assets/tuner-shell.js`，状态 `tuner/assets/tuner-app.js`，纯函数 `tuner-util.js` / `tuner-params.js`（`tuner-modules.test.mjs`）。

**问题修复沉淀与硬规范（持续更新 · 每次修复必回写本节）**
- **全景质量排查顺序**：与参考差得远通常不是分辨率问题，而是焦点/景深、雾与曝光、机位与可见宽度、布景密度与印刷层次、动态生命五项没到位；按这五项逐条对照截图调，别只堆模型和贴图。
- **全景场景按旁白/主题差异化**：多场全景若共用同一套底色、房屋、树种、水面、侧光与机位，成片会像同一个纸镇换了水面形状。每场先按旁白写身份卡（主题/季节/时段/主色/地貌/建筑/主角/镜头），跨场至少 5 项明显不同；验收时首帧并排、遮住字幕能一眼分辨。
- **竖屏可见窗与布景密度**：按 `target` / 俯角 / `dist` / `fov` 反算地面可见范围（竖屏推近通常约 40–45 宽 × 80–100 深世界单位）；大半布景撒在窗外会让画面中段发空、镜头边缘挤满半截道具。主体与中景先落进窗内，远景再往窗边扩，写完截图确认。
- **3D 底纸印刷的岸线与路线**：手写岸线折线必须单调不自交（自交多边形会填出假半岛、假水汊和回声线）；不要把 2D 的整条长路线/铁路原样印进 3D 底纸（会变成贯穿画面的细杂线），只印主体附近一小段。
- **俯视看顶面、暖光吃冷色**：俯视机位下载具与建筑的第一眼颜色由屋顶、甲板、上层建筑等朝上的面决定，改观感要先改这些面；强暖色主光会把蓝灰等冷色材质整体染成暖棕，需降低主光饱和度、提高冷色补光与冷 tint 才能保住冷暖对比。
- **明亮高对比地图审美 + 1080×1920（9:16）全高清原生渲染 + 3–5 秒演进节拍（对标 wallstreet-explainer）**：
  - **明亮通透色板**：纸艺 2D 默认采用晴空明蓝水域（`#49a6d4`）、清透暖白陆地（`#fbf7ed`）、鲜红纯白铁路（`#ff2e24`）与鲜亮珊瑚/阳光金国家填充，禁止发灰发闷的暗褐底色或「浅米黄牌压在浅米黄底图上」；主角/首都地名用鲜亮朱红金边大牌（`16px`），常规城市用深墨褐高对比牌，非主角自动退暗让路；国名/区域大字用无模糊实心白描边（`-webkit-text-stroke` + `paint-order: stroke fill`），严禁加模糊黑影导致发虚；路线宽度放大 1.45× 并配纯白描边与投影。
  - **全高清原生光栅化（默认小红书 + 抖音双端同步发布，固定 9:16 + 通用 62/38 分屏）**：默认目标平台固定为**小红书 + 抖音同步发**，所有新片一律默认 **`9:16` 竖屏 `1080×1920`**（`render-video.py` 默认 `--width 720 --height 1280 --dpr 1.5` 经 CDP `clip.scale` 原生光栅化 + JPEG 96 品质；`pack.html` + `mapstage-pack.js` 在 9:16 下默认 **62/38 黄金分屏**：上 62% `1080×1190` 地图主舞台 + 下 38% `1080×730` 紧凑主持人区，既不让底部黑区过大抢戏又留足主持人与抖音底部避让空间，遇到 3D 全景/全屏实拍/满屏大图表自动展开 100% 全屏 + 右上角圆窗；`check-sync.mjs` 默认 `720×794` 地图安全区；`review.html` 默认 `9/16` 并自适应视频比例）。
  - **9:16 竖屏「远 / 中 / 近」三景别导演语法（绝不顾此失彼，禁止全局远景发平或切圆窗突兀放大）**：配合上 62% 地图舞台（`1080×1190`），每期视频必须按旁白呼吸感在三档景别间自然交替，不能全片死盯远景、也不能长时间停在无地标的纯白近景：
    - **① 远景（Establishing）**：开篇破题、跨洲路线全貌与终局升华，刚好比主体国家/大区边界略大一圈（外留 12–18% 呼吸边，彻底裁掉非洲/大洋等无关废海；如全俄约 `eff 1.75–2.15`）；
    - **② 中景（Medium）**：讲具体区域走廊、铁路网或宏观战线推进时推进到区域满格（如外蒙+贝加尔、东北对比、工厂东迁反攻，约 `eff 2.60–3.35`），既看清区域边界山河又看清城际路线动画；
    - **③ 近景（Close-up）**：讲具体城市崛起、险关咽喉或前线兵临城下（如哈尔滨崛起、旅顺不冻港、新西伯利亚跨河建桥、1941 德军逼近莫斯科）时果断推近（约 `eff 3.55–4.20`），近景必须带清晰河网/海岸/地标与动态图标，单次 5–12 秒讲完即平滑拉回中景或远景；仅在进 3D 全景前最后 2 秒俯冲区（`z 6.5→8.5`）才收近对位。
    - `pack.html` 在竖屏下对 `split` 与 `full`（圆窗）统一沿用同一 `splitZoomDelta`（默认 `-0.45`），切圆窗时绝不触发 `+0.45` 突兀放大；新 9:16 工程一律在 `story.json` 顶部开启 `"spotlightActive": true` 并给次要城市设 `minZoom: 3.2`（远/中景只留主骨架与当前高亮地名，推近景自然浮现沿线城镇细节），再用 `check-sync.mjs` 复核零偏差。
  - **高密度内容演进节拍（拒绝死停与廉价晃动）**：参考 `wallstreet-explainer` 的节奏铁律，每 **3–5 秒** 必须卡着口播关键词发生一次有意义的画面状态推进（点亮主角城市并压暗其余、推进一段新路线、登场精绘 PNG 图标、拍出对比/数据/档案卡、或切入实拍/3D），严禁连续 10–30 秒无任何地图事件变化；元素落定后干净停稳，绝不靠无意义的抖动或装饰粒子凑动感；交付前跑 `node mapstage/runtime/check-rhythm.mjs <pack.json> --story <story.json>` 核查连续静态死屏（>5.5s 告警）。
- **全景渲染顺序**：单场 `node --check` → 竖屏截图（初/中/晚）→ `node verify.mjs` → 故事页截图查叠化与回 2D → 多场并排接触表 → 由 agent 完成抽帧自检后自动渲染完整预览，审片通过后才渲染高清终版。`render-video.py` 默认开启 `--hw auto`（自动启用本机 D3D11/GPU WebGL + NVENC/QSV/AMF 硬编 + 解除 VSync 限帧）与 `--shards 0`（≥30 秒自动 4 路、≥90 秒自动 6 路多进程分段并行渲染 + `ffmpeg -c:v copy` 无损拼接），长片提速 3.5–4.5 倍且帧数精确零误差。
- **全景镜头校验**：截取交接前的 2D、叠化、全景首帧、运镜中段和退回 2D 五帧。比较地点、路线方向与纸色。全景首帧和回跳的首帧都应是完整立起的布景。检查纸件接地、火车过弯和镜头边缘。逐帧录制时使用全景本地时间，地图推镜瓦片仍由 `render-video.py` 按 0.45 秒间隔预热。
- **配音与数字人实测沉淀（先免费 Edge 预览，定稿确认后再上付费豆包与数字人）**：**所有新片初稿与反复调优阶段一律默认使用免费 Edge TTS（`--provider edge` / `--tts-provider edge`）出配音与对齐时间轴，严禁在用户未确认定稿前擅自调用付费豆包语音或付费 Vidu S3 数字人**；待用户审片拍板决定使用豆包配音后，再显式传 `--provider doubao` 调用官方 Seed-TTS 3.0 端点 `POST https://voice.cn-beijing.volces.com/api/v3/text-to-speech/{voice_id}/streaming`（`X-Api-Key`、`model_id: "doubao-seed-tts-3.0"`、不传 `language_code`）；**严禁对不同句子做差异化 `atempo` 倍速压缩**（会导致相邻句一会快一会慢像开倍速），一律使用 `build-audio.py --auto-align --write-pack ... --write-story ... --cache-dir ... --workers 4` 以纯 `1.00x` 原生语音起止点分段线性反向驱动 `pack + story` 全部时间轴（支持 `--no-bgm --no-sfx` 纯干音输出）；Vidu S3 非实时数字人放 `pack.pip.src`；密钥一律放 gitignored `.env.local`。
- **主持人形态动态切换规则（大段落稳态：平稳底部 ↔ 剧变圆窗，按画面自适应占比）**：不写死全片固定比例，由每条视频实际画面决定——常规地图叙事、路线推进、轻微推拉镜头、角落小卡片（`bl/br/tl/tr`）时主持人**稳放底部 `split` 口播区**，绝不因小缩放或小卡上下乱跳；**仅**在全屏实拍/历史照、3D 全景俯冲、以及满幅大信息墙/大折线/大树图/战报或全片 `hero`（`wall` 如冬季硬冻·夏季泥汤、`line`、`tree`、`newspile`、`hero: true`）等真正占据大面积画面的重头戏时，才平滑切为**右上角圆窗 `circle`**。`MapStagePack.planPresenterShots(pack, story)` 与 `pip.autoMode: "dynamic"` 默认要求连续平稳 **≥ 15 秒**才落回底部（短空档自动合并在同一圆窗段），大幅减少无意义上下切窗，同时保持句界吸附与 3D 自动圆窗避让（`autoCircleInPanorama: true`）。
- **声画对齐与实拍节奏沉淀（严格双向对齐：旁白没提就不上地图，疆域必合史实）**：每条 `media[]` / `overlays[]` / `markers[]` / `sites[]` 落地前必须跑“逐字旁白 × 画面对照核验”+ 双向自动化地理对位检查 **`node mapstage/runtime/check-sync.mjs <pack.json> --story <story.json>`**，确保：① **正向对齐**：旁白提到的每一个地名在对应时刻真实落在取景安全区内并已被 `beats.active` 点亮；② **反向零多余（`story.narrationOnlySites: true`）**：新工程一律开启 `"narrationOnlySites": true`，除当前旁白点亮的 `beats.active` 主角与 `beats.context` 显式参照锚点外，**严禁在地图上提前或推近景时冒出旁白未提及的城市/地名/图标**，`check-sync.mjs` 自动拦截「地图亮了但旁白没提」的多余项；③ **历史疆域严格考据**：不同年代必须使用对应年代的完整无截断历史疆域多边形（如 1895 沙皇俄国须含中亚、乌克兰、白俄罗斯、波罗的海、高加索、芬兰、波兰东部及完整远东，严禁用现代俄罗斯联邦轮廓冒充沙俄或用经线一刀竖切远东）；④ 3D 全景必须在旁白转入下一地理话题前及时退出回地图；⑤ **全屏实拍/历史照宁缺毋滥**：常规 `layout: "full"` 必须给足 **≥ 5.5–8 秒**完整连续语义段并严格锁死整句停顿（严禁 3–4 秒短闪切，严禁在 `split` 模式下插入短于 6 秒的全屏实拍导致来回两次 `split ↔ circle` 版式跳变）；非硬切全屏素材引擎默认采用**实体胶片画框推展铺满 → 缩回收拢**空间转场（`0.14s` 快速去鬼影 + `0.38s` 金边暗影 `scale 0.80→1.0`），彻底告别半透明 PPT 鬼影叠化；单句过短或地图正在画核心路线时，宁可不插全屏素材让地图说话。
- **地理线路与边界精度红线**：所有 `story.routes[]` 与内联地理区域 `regions[].coords` 必须严格遵循真实地理拓扑——**海路航线（如黑海→苏伊士→红海→印度洋→马六甲→东海→海参崴）必须逐段经过真实海峡与纯海域航点（≥15–24 点），严禁 4–6 点拉直线横穿陆地**；铁路与国界线必须按真实枢纽与大河弯道加密采样（如贝加尔湖南岸绕湖、黑龙江北岸阿穆尔铁路不切入中国境内、中苏边界紧贴额尔古纳河—黑龙江—乌苏里江弯道）；冻土带/沼泽/走廊等自然区划必须用贴合陆地轮廓的自然多边形，严禁画 4 角方块伸进海洋。
- **2D ↔ 3D 宁缺毋滥、官方 `imageCard` 图标风纯正纸艺与真物理动态**：绝不为凑数量硬塞 3D 全景！只有当旁白在 **7–14 秒内聚焦单一具体地理现场**（如乌拉尔山谷筑路、苏伊士 1869 掘河通水、2021 长赐号横卡堵船）且无需宏观大地图展示跨洲路线时才切 3D；旁白讲宏观地缘格局时**严禁切 3D**。制作与进入 3D 必须满足 5 条铁律：(a) **必须复用官方 `vendor/papercraft` 的 `imageCard` + `extract_cutouts.py` 图标立牌管线**：严禁自己用 JS 三角形/方块/圆球硬画山、树、船、房、挖掘机或骆驼！所有主体必须先按 2D 图标同款「明快赛璐珞 + 深墨勾线 `#1c2633` + 纯品红 `#FF00FF` 底 + 平底零透视」出 2×2 立牌图 → 官方 `extract_cutouts.py` 切透明 PNG → `imageCard(..., { paper: H.paper, cross, thickness, contact, tooth, back: 'mirror', rim: 0 })` 挂进纸艺 3D（树/帐篷/灯塔 `cross: true`，山脉多层叠片，带字船体禁用 `flipX`，静态立牌全列进 `dependencies`）；(b) **零刹停连续俯冲**：进 3D 前先撤掉覆盖目标海湾/地块的半透明斜线区域遮罩；让 2D 俯冲尾段与 3D 淡入、以及 2D 拉远首段与 3D 淡出**直接重叠衔接**（`bindMapCamera` 实时追踪运动机位），绝不先刹死停住再淡入；(c) **微距微缩低机位**：落地后压低并推近到 **`pitch 26°–32°` / `dist ~36–44`**（竖屏下每件精绘立牌饱满清晰，拒绝 `pitch 55°+` 高空看蚂蚁）；(d) **对标 `harbour-dusk.jpg` / `canal-town.jpg` / `desert-oasis.jpg` 的满帧密度与色彩统一**：远景叠片纸山、中景灯塔/港房/吊机/棕榈/帐篷/驼队成簇布满，底纸色板与 2D 地图 `#fbf5e6` / `#49a6d4` / 纯白切边自然融为一体；(e) **紧贴旁白的三幕真实演进**：载具/舰船/水势/救援机械在无碰撞开放通道内按旁白起承转合持续演进（如挖泥→破堤灌水→帆船通航，偏航→横卡拖轮顶推→迷你挖掘机刨沙），带动态尾流与克制晃动，严禁静态死摆拍。

## 校验

在 `tuner/` 下 `node verify.mjs`，末尾应为 `verify ok`（必需文件、单测、UTF-8 / 内联脚本解析）。官网单测：`node site/assets/md.test.mjs`、`node site/assets/stage-kit.test.mjs`。浏览器冒烟：起 `site/serve.mjs` 后 `node runtime/site-thumbs.mjs http://127.0.0.1:8770`。全景验收截图：用无头 Chromium（`runtime/lib/pw.mjs`）以最终竖屏画幅（默认 `720×1280`）打开全景页，等 `window.mapstagePanorama.seek` 可用后按本地时间 seek 截图（初/中/晚各一张）；故事页用 `720×1280` 截叠化、中段与回 2D，别用实时播放逐帧抓。
