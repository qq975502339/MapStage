---
name: mapstage
description: MapStage — 历史视频的叙事地图舞台（MapLibre GL JS 5.6）。古卷底图 preset、路线行进、地名三态、按口播自动取景、平台合规（不画省界国界、无雾无暗角、台湾海南南海完整）、seek(t) 逐帧时间契约，供 HyperFrames / Remotion / Playwright 截帧。用户说「/mapstage」「做一段 X 从 A 到 B 的路线移动」「出一张全国定位图」「调古卷底图」「地图镜头」时使用。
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
   - 仅两种标准模式，由 `story.mode` 统一控制：纯政经/外交/数据对比推荐 `"2d"`；含工程建造（铁路/运河/桥隧）、地理险关（山脉/冰湖）、海陆战役推荐 `"2d-3d"`。任何已做好的 `2d` 视频也可随时改 `"mode": "2d-3d"` 并给指定镜头加 `pitch` + `scene3d` 局部升级。
2. **坐标**：优先工程里的坐标表，其次 OSM / Nominatim（要人工核）。WGS84 `[lng, lat]`；不确定的点 `confidence: "C"` + `approx: true`，不精确落点。
3. **写 story.json**：`sites`（支持 `geo`/`region` 自然与参照注记、`style: "pill"`、`minZoom`/`maxZoom`）→ `regions`（历史疆域多边形填色/双色阶/虚线套叠，支持内置 381 省市或 `runtime/build-regions.py` 拼装 GeoJSON）→ `eras`（时代状态机，同步年代胶囊与古今城名）→ `routes`（支持 `march`/`rail`/`ruler`/`flow`/`cut` 样式）→ `markers`（`dot-cloud`/`pulse`/`cross`/`sprite`）→ `beats`（地名三态）→ `shots`（用 `fit` 给地点，竖屏自动套用竖屏安全区）。按 [story-spec.md](references/story-spec.md) 的校验清单自查。
4. **选底图**：保持原有 2D 风格不动——默认 `parchment` / `paper` 暖纸底图 + 真实地形 1.0（夸张 ≤ 2.0）。要换地面风格用 `story.look.basemap`（`natural` / `atlas` / `paper` / `ink` / `qinglv` / `nightlights` / `dusk` / 可选 `satellite`，用途见 [look.md#basemap](references/look.md#basemap)）；夜景的夜光是 GeoNames 模拟的，不能当实测数据讲。要精调就让用户开调参台 `/studio/` 导出 preset v3。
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

**双模式（`2d` / `2d-3d`）与双轨 3D 引擎（浏览器 Three.js + 本机 Blender 5.3 电影级光追）**（见 `tuner/assets/mapstage-3d.js` · `runtime/blender_engine.py` · `runtime/render-blender.py` · `schemas/story.schema.json`）
- **风格绝对统一**：全库仅保留 `"mode": "2d"`（纯 2D 宏观）与 `"mode": "2d-3d"`（2D ↔ 3D 混剪）两种标准模式。2D 阶段保持原有经典暖纸/古卷/地缘底图风格不动，讲宏观格局、路线对比与图表条约卡；3D 段落支持两条无缝衔接的渲染轨道：
  1. **本机 Blender 5.3+ 电影级 3D（默认终版首选，`story.cutscenes[]` `engine: "blender"`）**：`render-blender.py` 自动下载对应区域真实 AWS Terrarium DEM + Sentinel-2 纹理（本地缓存 `out/_tile_cache/`），拉起本机 Blender GPU（Cycles OptiX 光追 / EEVEE）渲染真实物理天空、多色阶漫山松林（1,200~2,400 棵严格物理避障）、Principled Volume 真体积蒸汽/爆炸火球黑烟、钢架桥/石砌隧道/铰接列车/船舰/要塞/城池与真实景深运镜，支持 4 套跨时代电影光影（`mood`: `golden` / `winter` / `battle` / `night`）、`pureHistorical: true` 纯古代无现代地貌模式与外部 `.glb` 自定义模型槽；`pack.html` 通过 `#cutscene-video` 在指定时间段 `[t0, t1]` 平滑淡入淡出叠播，`render-video.py --blender` 一键全自动编排渲染与合成。
  2. **浏览器 Three.js 实时 3D（`story.scene3d`）**：零外部依赖，适合快速交互预览与轻量微缩镜头；内置 4 套主题（`paper` / `antique` / `battle` / `night`），切入 3D 时必须深入地形（`zoom: 10.2–12.0`、`pitch: 70°–75°`、`terrainExaggeration: 2.2–2.8`），进入 3D/cutscene 时 `pack` 侧边大卡片自动呼吸收敛（`hideCardsIn3d: true`），2D 图标通过 `hideIn3d: true` 平滑交接。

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
- **防眩晕 3D 切镜硬规则（`validateStory` 已强制拦截）**：严禁从 A 地 3D 深景（`pitch ≥ 35°`）直接高俯角横飞到 >80km 外的 B 地 3D 深景！跨远距离 3D 地点只允许两种方式：① **拉回 2D 宏观态（`pitch: 0°`）停顿交代位置后再俯冲进下一 3D 点**；② **节奏紧凑时在目标镜头标 `"cut": true, "fade": 0.5`** 做柔和电影淡切。单个 3D 段落内相机只允许微推/微转（`bearing` 总变化 `≤ 10°`、`pitch` 变化 `≤ 2°`），绝不大幅甩头。
- **消除 3D 卡帧硬规则**：① `2d-3d` 模式下地形夸张度**初始化即固定**，禁止推镜中途逐帧调用 `map.setTerrain()`（会重建 RTT 缓存导致卡帧；`pitch = 0°` 正俯视天然平展）；② 成品推荐 `30fps`，且 `render-video.py` 预热阶段对每个 `move` 推拉过渡段每 `0.45s` 采样预热瓦片，避免推镜中途冷加载掉帧。
- **3D 车头/船头朝向硬规则（杜绝横推）**：MapLibre Mercator 为左手系（`+X` 东、`+Y` 南、`+Z` 上），Three.js 模型局部 `-Z` 为车头/船头；经 `Rx(+π/2)` 后局部 `-Z` 指向南（`+Y`），因此 Z 轴航向角必须用 `mercatorYawForBearing(bearingRad) = Math.PI + bearingRad`（`mapstage-3d.test.mjs` 8 方位回归锁定），确保火车、船舰、编队与动态铁轨 100% 头部沿路径前进。
- **3D 深入地形与高海拔贴合硬规则**：① 3D 具象镜头必须下钻到 `zoom 10.2–12.0`、`pitch 70°–75°`，禁止停在 `zoom 5–7` 的高空平盘；② `mapstage-3d.js` 每次绘制前按已加载 DEM 实时刷新高程，防止贝加尔湖/高原湖面等高海拔地形因冷缓存沉模；③ `badge3d` 必须用 `openEnded` 金属侧环 + 自动正对相机 `bearing`，杜绝 Mercator 深度缓冲 Z-fighting；④ 高俯角 `pitch ≥ 52°` 自动裁剪画面顶部 24% 天空区的远方地名，防止地名漂浮在天上。
- **3D 物理碰撞与铁轨啮合硬规则**：
  - **渲染前必跑 3D 物理碰撞检测**：浏览器轨道用 `MapStage3D.checkCollisions(story)` 校验，Blender 轨道自动对所有 `rail-build` / 航道 / 地标建立碰撞避让走廊与包围半径，确保千棵松林 0 穿模；运行时自动开启路线走廊避让与前向安全停靠。
  - **火车必须严丝合缝贴合 3D 铁轨**：同一 `route` 同时配置 `rail-build` 与 `train` 时，双引擎均统一轨距、把车轮底面锁在钢轨顶面、多节车厢沿三维曲线独立铰接贴轨过弯并随坡度俯仰爬坡；同时在对应 2D `routes[]` 上加 `"hideIn3d": true` 隐藏底层平面虚线避免双轨重影。
- **Blender 5.3+ 电影级 3D 踩坑沉淀（`runtime/blender_engine.py` 已固化）**：
  - **物理天空 API**：Blender 5.3 已移除 `ShaderNodeTexSky.sky_type = "NISHITA"` 与 `dust_density`，必须用 `sky_type = "MULTIPLE_SCATTERING"`（仅设 `air_density`）。
  - **绝不把体积散射挂在无限 World 上**：Cycles 中给无限 `World` 接 `VolumeScatter` 会 100% 吸干无限远太阳光导致画面全黑！必须用**有界 `AtmoHazeBox` 立方体网格 + 垂直 Z 高度衰减**模拟低空山谷薄雾。
  - **sRGB → 线性色彩转换**：传入 `Principled BSDF` 的十六进制颜色必须经过 `srgb_to_linear()` 转换，否则在 `AgX - Punchy` 下所有深红/深蓝都会发粉发白。
  - **地平线无缝延展与 DEM 去刺**：远景水面/山地裙边必须铺满 `size = 1600`（相机 `clip_end = 1200`）直抵 `0°` 数学地平线，杜绝天空下方出现灰缝；高原内陆湖（如贝加尔湖 `456.0`m）显式指定 `waterElevM`；DEM `DISPLACE` 后紧接轻度 `SMOOTH(factor=0.45, iterations=2)` 消除海岸单像素尖刺；船尾浪花用 `visible_shadow = False` 的渐隐半透明泡沫平面；Cycles 开 `sample_clamp_indirect = 4.0` 与 `volume_step_rate = 0.5` 配合 OptiX Denoiser（RTX 显卡 16–20 samples 即可出电影画质）。
  - **2D 底图保持原样**：默认 2D 坚持原有 `parchment` / `paper` 暖纸经典风格不改动；仅在用户显式指定 `basemap: "satellite"` 时才启用 Sentinel-2 卫星底图并跳过羊皮纸泛黄滤镜。
- **配音与数字人实测沉淀**：豆包语音走官方 Seed-TTS 3.0 端点 `POST https://voice.cn-beijing.volces.com/api/v3/text-to-speech/{voice_id}/streaming`（`X-Api-Key`、`model_id: "doubao-seed-tts-3.0"`、不传 `language_code`）；单句字幕字数控制在对应时长 1.0–1.25x 语速内避免 `TRIMMED`；Vidu S3 非实时数字人放分屏下方 `pack.pip.src`；密钥一律放 gitignored `.env.local`。

## 校验

在 `tuner/` 下 `node verify.mjs`，末尾应为 `verify ok`（必需文件、单测、UTF-8 / 内联脚本解析）。官网单测：`node site/assets/md.test.mjs`、`node site/assets/stage-kit.test.mjs`。浏览器冒烟：起 `site/serve.mjs` 后 `node runtime/site-thumbs.mjs http://127.0.0.1:8770`。
