---
name: mapstage
description: MapStage — 历史视频的叙事地图舞台（MapLibre GL JS 5.6）。古卷底图 preset、路线行进、地点取景、2D 转 3D 纸艺全景、平台合规与 seek(t) 逐帧时间契约，供 HyperFrames / Remotion / Playwright 截帧。用户说「/mapstage」「做一段 X 从 A 到 B 的路线移动」「出一张全国定位图」「调古卷底图」「地图镜头」「2D 转 3D」「纸艺全景」时使用。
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

## 工作流（「/mapstage 做一段 X 从 A 到 B 的路线移动」）

1. **问清四件事**（缺就问，不猜）：**生产模式（纯 `2d` 还是 `2d-3d` 2D转3D）**、起止与经停点、时长或对应口播、用在哪个视频工程 / 宿主。
   - 仅两种标准模式，由 `story.mode` 统一控制：纯政经/外交/数据对比推荐 `"2d"`；含工程建造（铁路/运河/桥隧）、地理险关（山脉/冰湖）、海陆战役推荐 `"2d-3d"`。任何已做好的 `2d` 视频也可随时改 `"mode": "2d-3d"` 并用 `panoramas` 指定由 Papercraft 制作的全景镜头。
2. **坐标**：优先工程里的坐标表，其次 OSM / Nominatim（要人工核）。WGS84 `[lng, lat]`；不确定的点 `confidence: "C"` + `approx: true`，不精确落点。
3. **写 story.json**：`sites`（支持 `geo`/`region` 自然与参照注记、`style: "pill"`、`minZoom`/`maxZoom`）→ `regions`（历史疆域多边形填色/双色阶/虚线套叠，支持内置 381 省市或 `runtime/build-regions.py` 拼装 GeoJSON）→ `eras`（时代状态机，同步年代胶囊与古今城名）→ `routes`（支持 `march`/`rail`/`ruler`/`flow`/`cut` 样式）→ `markers`（`dot-cloud`/`pulse`/`cross`/`sprite`）→ `beats`（地名三态）→ `shots`（用 `fit` 给地点，竖屏自动套用竖屏安全区）。按 [story-spec.md](references/story-spec.md) 的校验清单自查。
4. **选底图**：纯 `2d` 默认用 `parchment` / `paper` 暖纸底图与真实地形 1.0（夸张 ≤ 2.0）。`2d-3d` 默认执行下文纸艺全景流程，设置 `look.basemap: "paper"`、`look.terrain: false` 和共用的 `look.paperPalette`。其他底图见 [look.md#basemap](references/look.md#basemap)，精调可从 `/studio/` 导出 preset v3。夜光由 GeoNames 模拟。
5. **起预览**：宿主页面走 HTTP（不能 `file://`）。先看端口上是否已有服务，有就复用。本地官网 / 示例：`node site/serve.mjs`（8770）。
6. **低清预览**：960×540@10 给用户看节奏、构图；跑合规自检。**停在这里等用户确认。**
7. **终版**：确认后 1920×1080@30，`precacheViewports` 后逐帧 `seek` + 截图；抽 1080 整帧检查细纹理。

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
- 出片走 `runtime/render.mjs`（横屏）或 `runtime/render-video.py` + `runtime/build-audio.py`（竖屏成品 + Edge/豆包语音 TTS + SFX + 自动闪避 BGM，长片加 `--fast`）；局部返修走 `site/review.html` 标注 + `runtime/patch-video.py` 局部重渲拼接；非实时数字人口播走 `runtime/build-avatar.py`（Vidu S3，密钥放 gitignored `.env.local`）。
- HyperFrames 不要直接跑活地图（实测黑底），把烘好的视频当 `<video>` 合成；Remotion 用 `templates/remotion/MapStageScene.tsx`。

## 2D 转 3D 默认流程（Papercraft）

0. **按旁白和主题定场景身份（先写身份卡，再布景）。** 每段全景服务的是那几句旁白和那个历史时刻，不是一套通用模板。动工前先写下这一场的身份卡，放在全景 `.mjs` 顶部注释里：**主题与年代 · 地点与地貌 · 季节与天气 · 时段与光线 · 3–4 个主色 · 建筑风格与屋顶/墙体材质 · 标志物与主角 · 镜头运动**。依据从旁白里找（如「初冬的贝加尔湖」「黄昏的旅顺军港」），旁白没说的按史实与地理合理补全。跨场**至少 5 项必须明显不同**（季节、主色、地貌重心、建筑与屋顶、水面占比、光线时段、镜头角度、主角载具）；共用的只有纸艺材质语言（卡纸、纸切边、印刷纹理、投影、折纸层叠），**不是**配色、道具和机位。禁止把「暖白底 + 红瓦白墙小屋 + 橙红秋叶树 + 青绿水面 + 暖金侧光 + 推近停留拉远」当成默认模板套给每一场。
1. **先定画面和对位。** 阅读 [Papercraft 技能](vendor/papercraft/SKILL.md) 的材质、构造与验收指南。确定 2D 和 3D 共用的地点、岸线或路线、朝向和主体位置。2D 全景地图用统一纸艺视觉：暖白卡纸底色、纸艺海拔色阶与暖光山影、湖蓝水域加奶油纸切边与投影、纸签标签、纸带铁路；疆域用暖陶纸色填充加纸切边与描边，保留清晰范围。这只约束 2D 地图与纸艺材质语言；3D 场景的底色、水色、光线、季节与色调按第 0 步身份卡定，不必复刻暖白底与湖蓝水。沿平面地图推进到对位点。
2. **制作一张共用底纸。** 用 Papercraft 的 `assets/templates/popup-3d/harness.js` 起独立场景，在实际的 3D 地面上绘制水面、路线、地貌色阶等印刷内容。由场景的 `groundPrint()` 导出这张地面图及四角经纬度，MapStage 在 2D 近景中铺回同一张图。岸线、路线和纸纹沿用这份绘制结果。用 `look.paperPalette` 统一文字、线条和图例的印刷色。
3. **让布景在切入前到位。** 纸景首次就绪和回跳到本地时间 0 时，建筑、山体、植被、载具等都已立起并接地。可复用 `railway-paper.mjs` 的 `startBuiltPanorama()`，在就绪和重播时把纸件放到最终姿态。2D 与 3D 的交接使用对齐构图后的叠化或切镜。3D 开场和收尾机位用 `matchDistance(frame, zoom, lat, scale)` 按对应 2D 镜头的 zoom、中心纬度与底纸 scale 反算距离，`target` 落在 2D 镜头中心对应的世界原点，俯角与朝向对齐 2D 的 pitch / bearing；中段再推近或环绕，片尾回到同一机位。叠化时宿主会先把 2D 路线、标记和标签淡出（`1 - alpha` 加速），并在近景铺满底纸后收掉叠乘纸纹，所以纸景里不要重复写 2D 文字标签。入场后可运镜并让列车、轮渡等主体沿各自路线运动。
4. **按镜头构图充实场景。** 前景布置贴近镜头的岸石、植被或围栏，中景围绕主体布置有用途的配景，例如列车旁的站台和货场、湖岸的栈桥和小艇，远景用分层山体、林带或腹地建筑交代环境。植被、屋顶、墙体材质、岸边构件都要服从身份卡：峡谷铁路用原木站房、桥隧与急流，冰湖绝壁用层叠岩壁、积雪与隧道口，军港用石砌炮台、红砖仓库与灰瓦营房；不要把上一场的小屋、秋叶树、码头和鸭子原样搬过来。用最终画幅检查主体旁的空洞、重复成排的道具、遮挡和观众能看清的细节。可参考 `paper-dressing.mjs` 的装卸平台、木料、货箱、人物和岸边配景，但只借做法，不照搬清单。
5. **接入时间轴并验收。** 用 `story.panoramas[]` 的 `{id, src, t0, t1, fade}` 编排。全景页面提供同步的 `window.mapstagePanorama.seek(localSeconds)`，异步初始化完成后向同源宿主发送 `mapstage-panorama-ready`。在最终画幅检查 2D 近景、叠化、全景首帧、运镜中段及切回 2D 五个时点，再拖回首帧确认布景完整。叠化帧里 2D 与 3D 的岸线、路线、纸色和主体大小应对齐，且不残留 2D 路线、火车或文字双影。只共用色板、首帧仍在展开、或主体周围缺少环境层次，都需要返修。**多场时把所有全景首帧并排成一张接触表，遮住字幕应能一眼分出各是哪一场**；分不出就是配色、道具或机位同质化，返工。参照 [西伯利亚铁路示例](site/examples/story-siberian-rail-3d.json) 与 [乌拉尔全景](site/examples/panoramas/ural-pass.mjs)。

## 地图与素材规范

**高精 SVG 图标、角色气泡与图表**（见 `schemas/story.schema.json` · `schemas/pack.schema.json`）
- **通用内置库**：`mapstage-story.js` 内置 21 种 64×64 多层手绘风地图图标（`train/ship/tank/plane/cannon/factory/town/tunnel/bridge/fort/mine/wheat/tree/cavalry/camp/shield/flag/lock/star/server/pin` + 多层爆炸云 `spark`）；`mapstage-pack.js` 内置 10 种 110×122 角色原型（`official/emperor/general/noble/scholar/worker/farmer/merchant/knight/narrator`）以及 `treaty`（羊皮卷轴条约卡）、`bar-chart`（SVG 刻度网格柱状图）、`fact`（支持 `sparkline` 微趋势图）。
- **按主题定制专属 SVG（免改引擎源码）**：遇到特定题材独有的器物、建筑、载具或历史人物（如漕船、运河闸口、火箭、光伏风电、油井、特定朝代服饰将领），**按同一套粗墨线手绘风规范（`#181410` 2~2.6px 轮廓 + 多层配色阴影）直接为该视频定制专属 SVG**：地图图标放 `story.icons`（或标点 `markers[].svg` / `markers[].src`），角色立绘放 `pack.avatars`（或气泡 `bubbles[].svg` / `bubbles[].src`）。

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
- 规范：[look](references/look.md) · [story-spec](references/story-spec.md) · [camera](references/camera.md) · [compliance](references/compliance.md) · [hosts](references/hosts.md)
- API：[api.md](references/api.md)（`AntiqueMapFx` / `AntiqueVectorPaint` / `REGION_ISOLATE` / `MapStageKit`）
- 参数与配置：[参数列表说明](references/参数列表说明.md) · [tested-config](references/tested-config.md) · [runtime-perf](references/runtime-perf.md) · [city-tier-schema](references/city-tier-schema.md) · [water-overlay](references/water-overlay.md) · [tuner-workflow](references/tuner-workflow.md)
- 背景：[lessons-long-march](references/lessons-long-march.md)（规则从哪来）· [roadmap](references/roadmap.md)
- Schema：[map-preset](schemas/map-preset.schema.json) · [sample-sites](schemas/sample-sites.schema.json)
- 调参台源码：`tuner/index.html`（拆出 / 水系 / 城池 / 卫星）、`tuner/assets/tuner-vector.js`（配色：皮肤 / 海拔设色 / 等高线 / 图层颜色，已并入调参台；`vector-layers.html` 仅作 6.6 实验页保留）；样式 `tuner/assets/tuner.css`（token 与官网 `site.css` 一致），顶栏 / 分区导航 / 明暗 `tuner/assets/tuner-shell.js`，状态 `tuner/assets/tuner-app.js`，纯函数 `tuner-util.js` / `tuner-params.js`（`tuner-modules.test.mjs`）。

**问题修复沉淀与硬规范（持续更新 · 每次修复必回写本节）**
- **全景场景按旁白/主题差异化（2026-12-23）**：三场全景都套了同一套暖白底、红瓦白墙小屋、橙红秋叶树、青绿水面、暖金侧光与同一推拉机位，成片像同一个纸镇换了水面形状。每场先写身份卡（主题/季节/时段/主色/地貌/建筑/主角/镜头），跨场至少 5 项明显不同；验收时首帧并排、遮住字幕能一眼分辨。
- **全景镜头校验**：截取交接前的 2D、叠化、全景首帧、运镜中段和退回 2D 五帧。比较地点、路线方向与纸色。全景首帧和回跳的首帧都应是完整立起的布景。检查纸件接地、火车过弯和镜头边缘。逐帧录制时使用全景本地时间，地图推镜瓦片仍由 `render-video.py` 按 0.45 秒间隔预热。
- **配音与数字人实测沉淀**：豆包语音走官方 Seed-TTS 3.0 端点 `POST https://voice.cn-beijing.volces.com/api/v3/text-to-speech/{voice_id}/streaming`（`X-Api-Key`、`model_id: "doubao-seed-tts-3.0"`、不传 `language_code`）；单句字幕字数控制在对应时长 1.0–1.25x 语速内避免 `TRIMMED`；Vidu S3 非实时数字人放分屏下方 `pack.pip.src`；密钥一律放 gitignored `.env.local`。

## 校验

在 `tuner/` 下 `node verify.mjs`，末尾应为 `verify ok`（必需文件、单测、UTF-8 / 内联脚本解析）。官网单测：`node site/assets/md.test.mjs`、`node site/assets/stage-kit.test.mjs`。浏览器冒烟：起 `site/serve.mjs` 后 `node runtime/site-thumbs.mjs http://127.0.0.1:8770`。
