# 叙事 Story · story.json v1

Story 层回答：**讲什么、第几秒讲到哪**。它把长征 14 期里每集手写的 `story_*.py`、四渡赤水的 `forceMovementRoutes.ts` 收成一份声明式 JSON。

> **状态：已实现（P1）。** 运行时 `tuner/assets/mapstage-story.js`（`window.MapStage`）、`validateStory`、`schemas/story.schema.json` 和示例 [story-hexi.json](../site/examples/story-hexi.json) 都在仓库里；[河西走廊示例](../site/examples/story-hexi.html)就是一份 story.json 直接出整段。`shots[].t` 是**到位时刻**（动作在 `t - move` 到 `t` 之间完成）。`compliance.full` 时间段由 `mount` 逐秒自检，不过就拒绝渲染。

## 总览

```json
{
  "version": 1,
  "id": "hexi-wuwei-dunhuang",
  "duration": 16,
  "fps": 30,
  "preset": "preset.json",
  "look":   { "skin": "parchment" },
  "sites":  [],
  "regions": [],
  "eras":   [],
  "routes": [],
  "markers": [],
  "beats":  [],
  "shots":  [],
  "cards":  [],
  "limits": { "primary": 1, "reaction": 2, "active": 2, "names": 2 },
  "compliance": { "profile": "cn-video", "regionFills": true }
}
```

时间单位一律是**秒**（浮点），从 0 开始。宿主用 `t = frame / fps` 换算。

## look 外观 {#look}

```json
{ "basemap": "nightlights", "skin": "night", "terrain": 1.2 }
```

| 字段 | 说明 |
|---|---|
| `basemap` | 底图样式 id，与调参台「底图样式」同一张表（`tuner-vector.js` 的 `BASEMAP_STYLES`）：`natural` / `atlas` / `paper` / `ink` / `qinglv` / `nightlights` / `dusk`。决定海拔设色、山影配色、配套皮肤、水系开关，夜景再加灯光与夜光图。各样式用途见 [底图样式](look.md#basemap)。`satellite` 不可用（叙事运行时没有卫星栅格，校验会报错）。**优先于** preset 的 `ui.basemapId` |
| `skin` | 皮肤 id：`parchment` / `aged` / `ink` / `silk` / `night`，见 [SKINS](api-look.md#antiquevectorpaint-skins)。没写 `basemap` 时 preset 的 `ui.skinId` 优先；写了 `basemap` 时 `look.skin` 覆盖底图配套皮肤 |
| `terrain` | 地形夸张，`false` 关闭；缺省取 preset 里的值，再缺省 1 |
| `nightLights` | 夜景的夜光数据源，写法同 `map-tiles.config.js` 的 `nightLights`（`image + bounds` / 等经纬 `image` / `tiles`）。缺省用仓库自带的 `assets/night-lights.png`（GeoNames 模拟）。`mount` 的 `opts.nightLights` 优先于它 |

可省。不写 `basemap`、preset 里也没有非卫星的 `ui.basemapId` 时，外观与以前完全一样（只换皮肤）。

**preset 兼容。** 调参台导出的 preset 里有 `ui.basemapId` 和 `vector.*`（`relief` / `elevStops` / `reliefOpacity` / `lights` / `nightRaster` / `landcover` / `paint`），运行时照着画：

- `story.look.basemap` 没写，或与 `ui.basemapId` 相同 → 用 preset 里的实际值（含改过的色阶、`maplibre.hillshade` 配色、`ui.showWater`）。
- `story.look.basemap` 与 preset 不同 → 按该底图样式的默认值画，preset 的 `vector` 与皮肤不带过去。
- preset 的 `ui.basemapId` 为空但 `vector.relief` / `lights` / `nightRaster` 开着（调参台里改过色阶后 id 会清空）→ 照 `vector.*` 原样画。
- `ui.basemapId: "satellite"` → 当作没有底图样式。

叙事运行时**不画道路**（历史视频里现代路网是穿帮），底图样式里的 `showRoads` 不生效；夜景的「干道发光线」属于灯光，照画。

示例：[切换古卷皮肤](../site/examples/skins.html)、[底图样式与夜景](../site/examples/look-basemap.html)。

## sites 地点 {#sites}

```json
{ "id": "dunhuang", "name": "敦煌", "lngLat": [94.66, 40.14], "tier": "capital",
  "approx": false, "confidence": "A", "label": { "side": "right" }, "source": "OSM" }
```

| 字段 | 说明 |
|---|---|
| `lngLat` | WGS84 `[经度, 纬度]`。注意四渡赤水坐标表是「纬度,经度」，导入时要换序 |
| `tier` | `capital` / `large` / `medium` / `small` / `pass` / `station` / `ordos` / `geo`（自然地理裸字，不占 active 上限）/ `region`（大号参照省国名，不占 active 上限） |
| `style` | `ink`（默认宣纸墨字）/ `pill`（深底白字圆角药丸，适合竖屏高对比地名） |
| `minZoom` / `maxZoom` | 缩放显隐区间：拉远隐藏二级城名、推近自动显示 |
| `confidence` | `A` 正史可考 / `B` 互证 / `C` 推测。**C 级不得精确落点**，自动视为 `approx` |
| `approx` | 位置约，标签加「（约）」。史学有争议的地点（如汉玉门关）必须为 true |
| `label.side` | `right`（默认）/ `left`，两点太近时用来避让 |

坐标来源优先级：本地坐标表 > OSM / Nominatim（有错，要人工核）> 估算。来源写进 `source`。

## regions 历史疆域多边形 {#regions}

```json
{
  "id": "alashan",
  "builtin": "c2752743",
  "states": [
    { "t0": 5, "t1": 11, "fill": "#e5826e", "opacity": 0.44, "stroke": "#8f241c", "label": "阿拉善·额济纳（名义管辖）" },
    { "t0": 11, "t1": 17, "fill": "#4f8f66", "opacity": 0.48, "stroke": "#265236", "label": "划入内蒙古" },
    { "t0": 24, "t1": 30, "fill": "transparent", "opacity": 0, "stroke": "#8f241c", "strokeDash": [4, 3], "label": "民国旧界" }
  ]
}
```

- 数据源四选一：`builtin`（单个内置省/市 id，自动按需加载 `region-isolate-data.js` 的 381 个轮廓）、`builtins`（多个内置 id 合并渲染）、`geojson`（外部 GeoJSON 地址，相对 `story.json`，可用 `runtime/build-regions.py` 拼装）、`coords`（内联多边形环）。
- 渲染层位于山影 `vl-hillshade` 之上、水系与路线之下，保留地形山影肌理；`states[]` 按时间窗切换填色、透明度、实/虚线边框、材质纹理（`pattern`：`hatch` 占领斜线 / `frost` 冰霜冻土 / `wetland` 沼泽湿地 / `mud` 融冻泥泞）与区域大字标注，天然支持双色阶（名义 vs 实控）、情绪变色、古今虚线套叠与逐块拼装。

## eras 时代状态机 {#eras}

```json
[
  { "t0": 5, "t1": 11, "label": "1929年 · 建省", "renames": { "yinchuan": "宁夏县（省会）" }, "hideSites": ["zhongwei"] },
  { "t0": 11, "t1": 17, "label": "1954年 · 撤省", "renames": { "yinchuan": "银川专区" } }
]
```

单一时间源同步驱动右上角年代胶囊（`eraBadge: false` 可关）与同坐标古今城名替换、特定年代地点显隐（`showSites` / `hideSites`），避免时空穿越。

## routes 路线 {#routes}

```json
{ "id": "red-main", "side": "red", "role": "primary",
  "via": ["wuwei", "zhangye", "jiuquan", "dunhuang"],
  "curve": "auto", "draw": [1.0, 11.0], "hold": 11.0, "ghost": true,
  "label": { "text": "红一方面军", "mode": "visible" }, "confidence": "A" }
```

| 字段 | 说明 |
|---|---|
| `side` | `red` 红军 `#c0272d` · `enemy` 国民党军 / 马家军 `#5f7182` · `ally` 西路军等 `#7a1430` · `neutral`。**颜色表示「谁的行动」**：猜测的红军去向也用红色（虚线），不换色 |
| `role` | `primary` 主线 · `reaction` 敌方反应 · `background` 背景 · `residual` 残影 · `callout` 只在弹窗里提 |
| `style` | `march`（默认行进箭头）· `rail`（印刷铁轨，配置有 `panoramas` 时使用线路 `color` 或默认铁锈红）· `ruler`（双向测距虚线 + 公里胶囊，`label.text: "auto"` 自动算里程）· `flow`（发光弧线飞线）· `cut`（分割虚线）· `stitch`（垂直针脚缝合线）· `cordon`（红黑封锁警戒线）· `slash`（发光劈开/锯齿裂谷，配 `jitter`）· `river-glow`（水系发光高亮） |
| `color` / `bend` | 可选自定义色值与贝塞尔弧度覆盖 |
| `via` / `coords` | 经停点 id 列表，或直接给坐标数组。二选一 |
| `curve` | `auto`：只有两点或近共线（≤ 0.4°）才加弧；`none`：真实线形（河段、封锁线） |
| `draw` | `[t0, t1]` 行进窗口。按**里程**匀速推进，窗口外停在起点 / 终点 |
| `hold` | 线画完后保留到何时；**按段末收**，不拖进下一段 |
| `ghost` | 全程淡底虚线（先告诉观众要去哪） |
| `label.mode` | `visible` / `calloutOnly` / `hidden` |

角色 → 画法（四渡赤水分级表）：

| role | 默认画法 |
|---|---|
| `primary` | 实线 + 头部箭头 + 行进动画 |
| `reaction` | 压力带或短促箭头，起点只标方位示意，不点名不标番号 |
| `background` | 淡色静态线 |
| `residual` | 已走过的残影 |
| `callout` | 不上地图，只在弹窗里出现 |

**同屏上限**：默认 `primary` ≤ 1、`reaction` ≤ 2、`active` ≤ 2、部队名牌 ≤ 2（可在 `story.limits` 按题材显式覆盖）。超出时运行时报错，不静默裁掉。

## markers 坐标动态符号 {#markers}

```json
{ "id": "pulse-nx", "kind": "pulse", "lngLat": [106.27, 38.47], "t0": 0.4, "t1": 4.8, "color": "#f0c451" }
{ "id": "dots-hui", "kind": "dot-cloud", "points": [[106.28, 38.48], [106.20, 37.98]], "t0": 17.6, "t1": 24, "color": "#2ea043", "reveal": 2 }
```

六种全部由 `t` 纯函数驱动的地理坐标与氛围效果：`dot-cloud`（渐进浮现散点云）、`pulse`（同心脉冲波纹）、`cross`（红叉阻断/撤销标记）、`spark`（电焊/战火放射火花，支持定点或沿 `route` 行进）、`storm`（定向滚入烟尘风暴遮罩）、`sprite`（15 种复古 SVG 图标：`pin`/`flag`/`lock`/`train`/`star`/`shield`/`server`/`camp`/`cavalry`/`factory`/`mine`/`tree`/`cannon`/`ship`/`wheat`，支持定点或沿 `route` 行进）。

番号的可信度另分四级：实 / 互证 / 一说 / 综述。不确定的写「约」或「一说」，不硬标。

## beats 地名节拍 {#labels}

```json
[
  { "t": 0,   "active": ["wuwei"] },
  { "t": 4.2, "active": ["zhangye"] },
  { "t": 9.8, "active": ["dunhuang"], "dim": [] }
]
```

地名三态：`active` 当句讲到 · `normal` 讲过 · `dim` 还没讲到。规则：

- **出场后不卸载。** 河名、城名、城池图标一旦出现，到片尾都在，只切三态。
- 变暗用颜色，不用透明度（压缩后半透明字会糊）。
- 同屏 `active` ≤ 2。
- 省名用小字（72 / 56 / 40 px 按层级），不压战场标签。

示例：[地名三态](../site/examples/labels.html)。

## shots 镜头 {#shots}

```json
[
  { "t": 0,   "fit": ["wuwei", "dunhuang"], "pitch": 40 },
  { "t": 6.5, "fit": ["zhangye", "jiuquan"], "move": 2.2, "push": 0.06, "tilt": 3 },
  { "t": 12,  "fit": "route:red-main", "maxSpan": 16000 }
]
```

`fit` 给地点 id 列表或 `route:<id>`，运行时按安全区反算机位；也可以直接给 `center` / `zoom` / `pitch` / `bearing`。规则见 [镜头](camera.md)。

## cards 字卡 {#cards}

```json
{ "t0": 3, "t1": 7, "kind": "name", "text": "张掖", "sub": "古称甘州", "source": "党史B 第三章" }
```

`kind`：`place` 地名卡 · `name` 人名 / 名牌 · `stamp` 印章 · `pair` 大字数字 · `table` 速查表（逐格点亮，片尾整表定格）· `photo` 照片卡（注「资料照」）· `telegram` 电报 · `doc` 文献。没有可靠照片时用名牌，不用 AI 生成人像。

`table` / `photo` / `telegram` / `doc` 各有专门版式，字段如下（都只取决于 `t`，不用 transition，逐帧可复现）：

| kind | 额外字段 | 画法 |
|---|---|---|
| `table` | `rows`（必填，字符串行数组，列数一致）、`header` | 表头常亮；格子在窗口前 70% 逐格点亮，之后整表定格。`text` 是表标题 |
| `photo` | `src`（必填） | 相框 + 「资料照」角标；`text` 是图注，`sub` 放出处。图没加载完，`seek` 不放行 |
| `telegram` | — | 报头条 + 等宽字；`text` 是电文（可含 `\n`），窗口前 60% 逐字出现，之后整段定格；`sub` 放发报人 / 日期 |
| `doc` | `lines`、`seal` | 红头标题（`text`）+ 正文行 + 落款（`sub`）+ 印章（`seal`，默认「印」） |

```json
{ "t0": 8, "t1": 13, "kind": "table", "text": "速查表标题", "header": ["列 A", "列 B"], "rows": [["a1", "b1"], ["a2", "b2"]] }
{ "t0": 4, "t1": 8,  "kind": "telegram", "text": "（此处放有出处的电文原文）", "sub": "发报人 · 日期" }
```

弹窗（四渡赤水）分决策窗 / 敌判窗 / 战术窗 / 结果窗，同屏 1 个、不超过 3 行，弹窗期间地图停 1–2 秒。

## compliance 合规 {#compliance}

```json
{ "profile": "cn-video", "full": [[0, 3], [14, 16]] }
```

`full` 标出哪些时间段是全图，自检时要求台湾 / 海南 / 南海诸岛在画内；这些时段自动画南海十段线（`tenDash` 默认 `true`，写 `false` 才关，自担审核风险）。规则见 [合规](compliance.md)。

## 运行时校验

`MapStage.validateStory(story)` 在渲染前跑，任何一条不过都**拒绝渲染**而不是带病出片：

- [ ] 所有 `via` / `fit` / `active` 引用的 id 都存在
- [ ] `confidence: "C"` 的地点都是 `approx`
- [ ] 任一时刻 `primary` ≤ 1、`reaction` ≤ 2、`active` ≤ 2
- [ ] 路线 `hold` 不超过下一段 `draw[0]`
- [ ] `full` 时间段内合规自检全过
- [ ] 镜头相邻关键帧间至少隔 `move` 秒（一句一动）

## 纸艺全景

`mode: "2d-3d"` 的 story 默认用 Papercraft 制作全景，由 `panoramas` 编排镜头。设置 `look.basemap: "paper"`、`look.terrain: false` 和共用的 `look.paperPalette`。七个印刷色分别是 `ground`、`water`、`cream`、`ink`、`rail`、`ridge` 与 `shadow`。地图机位由 `shots` 编排，沿平面地图推进到对位点，再交接给完整立起的纸景。每段需要唯一 `id`、同源 `src`、`t0` 和 `t1`。时间段按顺序排列，互不重叠。可选 `fade` 控制每端的叠化时长，填 0 直接切镜。

2D 全景地图用统一纸艺视觉：暖白卡纸底色（`ground`）、纸艺海拔色阶叠加左上暖光山影、湖蓝水域加 `cream` 纸切岸线与柔和投影、纸签式地点标签与硬偏移投影、纸带铁路（投影 + `cream` 纸底 + `rail` 轨面与枕木）。这只约束 2D 地图与纸艺材质语言；3D 场景的底色、水色、光线与色调按本节下文的身份卡定，不必复刻暖白底与湖蓝水。疆域区域必须保留清晰范围：暖陶纸色填充 + `cream` 纸切边 + 边界色描边 + 投影，不要为了统一而把疆域淡到看不见。

**每场全景按旁白与主题各自成景，且必须走官方 `vendor/papercraft` 的 `imageCard` + `extract_cutouts.py` 精绘立牌管线与密度红线。** 严禁用 JS 原始矩形/三角形/球体硬拼具象山脉、建筑、船只、树木或动物；所有主体按 2D 精绘图标同款「明快赛璐珞 + 深墨勾线 `#1c2633` + 平底零透视 + 纯品红 `#FF00FF` 底」出 2×2 立牌表 → 跑 `vendor/papercraft/scripts/extract_cutouts.py` 精切透明 PNG 并统一加 4px 纯白模切白边 → 用 `paperkit-3d.js` 的 `imageCard(img, { height, paper: H.paper, cross, thickness: 0.08, contact: 0, tooth: 0, edgeColor: '#ffffff', back: 'mirror', rim: 0 })` 配合纯白洁净日光（`key: '#ffffff'`、`leak: '#7d9db8'`、`stock: '#ffffff'`、`vignette: 0`）挂进 3D 纸艺世界（树/灯塔/帐篷开 `cross: true`，山脉/沙丘多层叠片，带字船体禁用 `flipX` 防镜像，重复件按 `(src, height, cross, flipX)` 缓存 `.clone()` 提速，底纸用 2D 同款 `#fbf7ed` + `#49a6d4` + 纯白岸线切边）。同时严守官方 `vendor/papercraft/SKILL.md` §1 Law 8 & Law 12 丰富度标准：每场备齐 **~16–24 种不同立牌**（多款建筑、山丘/沙丘/岩石、植被、船只/车辆、货箱/灯柱/吊机、人物/动物、飞鸟），全场摆足 **100–250 件（`__papercraft.cards() ≥ 120`、清晰带空地率 `barePct ≤ 55%`）**、4–8 种不同件紧簇成群并配前景底角虚化件与 3–5 种环境动态生命（船流、车流、飞鸟、烟云、人群）。动工前先读该段旁白与史实，写下身份卡（主题与年代 · 地点与地貌 · 季节与天气 · 时段与光线 · 3–4 个主色 · 建筑风格与屋顶/墙体材质 · 标志物与主角 · 镜头运动），放在全景 `.mjs` 顶部注释里。同一故事的多场之间至少 5 项要明显不同（季节、主色、地貌重心、建筑与屋顶、水面占比、光线时段、镜头角度、主角载具）；共用的只是纸艺材质语言（卡纸、纸切边、印刷纹理、投影、折纸层叠），配色、植被、建筑、道具和机位都要按地点与年代重新选。验收时把所有全景首帧并排成接触表，遮住字幕应能一眼分辨各是哪一场。竖屏推近机位压到 `pitch 26°–32°` / `dist ~36–44`（地面可见范围约 40–45×80–100 世界单位，按 `target`/俯角/`dist`/`fov` 反算），布景集中摆进窗内再扩远景；手写岸线须单调不自交；3D 底纸只印主体附近一小段路线，不把 2D 长路线整条印上去。2D↔3D 成片同样可叠 `pack.json` 包装层（字幕、字卡、主持人/口播区），全景页只负责画面层；竖屏正片默认沿用同工程口播版式（`layout: "split"` 底部口播区 + `pip` 主讲人，或 `full` + 悬浮小窗）。每场自带色板、光照与镜头参数，不要整段展开共享的光照 / 镜头 / 色板预设。每帧用 `setFocus` 把焦点落在主体（景深按视图深度比值、雾以焦点为原点按地面距离衰减）；动态主体用 `smooth(0.3, duration - 0.3, t)` 收住启停；摆位用多边形内外与点到折线距离自检；重复件用 `H.printed` 或同一 `img` 共享纹理。

新建全景提供 `groundPrint()`，返回全景实际使用的底纸图像和按西北、东北、东南、西南排列的经纬度角点，供 2D 地图推到该处时复用。场景入口提供同步的 `window.mapstagePanorama.seek(localSeconds, view)`。异步初始化的场景就绪后向同源宿主发送 `mapstage-panorama-ready`。首次切入和回跳到本地时间 0 时，前景、中景和远景的纸件都应完整到位。宿主在每帧传入实际地图机位 `view`，包括 `id, center, zoom, pitch, bearing, fov, width, height, fade, duration`。在自定义机位控制器注册之后、H.start() 之前调用 `const update = bindMapCamera(H, project, scale, duration)`（site/assets/panorama-camera.mjs）。project 将经纬度投影到地面 [x,z]，scale 为每纬度的世界单位数。每次 seek 先调用 update(view)，再推进场景时钟。若作者时长不同，按比例同步缩放本地时间、duration 与 fade。叠化时锁定实际机位，片中按自定义控制器运镜。旧场景仍然可以只接收第一个参数，但须自行处理对位。叠化期间宿主按 `1 - alpha` 加速淡出 2D 路线层与标记/标签，并在近景底纸铺满后降低叠乘纸纹；场景内不要重复绘制 2D 文字标签。用最终画幅检查主体周围是否有符合地点的配景、层次与留白。示例页、host 和 pack 都通过同一时间轴播放。参考 `site/examples/story-siberian-rail-3d.json`。

### 全景资源、口播包装和验收

- 分层截帧时全景只属于 map 层。host 与续拍工具自动计入同源全景 HTML、脚本、静态导入及字面量动态导入。动态拼接的脚本、贴图、数据和其他外部资源应以相对 story 的路径加入镜头 `dependencies` 数组。第三方库请在 import map 固定版本。
- 包装层默认避让可见卡片和标签，点位标签可左右翻转，区域和距离标签可移位。密集构图仍需抽帧检查，可设 `avoidLabelOverlap: false` 关闭自动调整。全景段默认淡出 overlays、bubbles，单项设 `keepInPanorama: true` 保留，全局设 `hideCardsInPanorama: false` 保留全部。
- 分屏或悬浮口播窗未配置 pip.src 时只显示静态人物占位符和标签。提供 pip.src 后显示指定图片或视频，视频按口播时间同步，支持 Vidu 生成的本地 MP4。pip.enabled 为 false 或使用 ?pip=0 时隐藏槽位并保留原版式。完全取消口播区时用 full 版式、关闭 pip 并移除人物气泡。
- 在每句开始、中点、结束检查动作是否发生、主体是否清晰、结尾地图是否呈现该动作的结果。请对最终配置执行抽帧验证，尤其注意调整版式后的机位。

## 2.5D 水彩手绘融合与动态演戏扩展 {#editorial-25d}

新叙事地图片默认采用 `look.basemap: "editorial"`（暖羊皮纸 + 柔顺山影 `terrain: 0.9` + 4 层浅海光晕 + `pitch: 24°–36°`），并在 `story.json` 中组合以下可选通用段（全部纯 `t` 函数、逐帧确定）：

- **`story.icons` + `biomes[]`（地表内嵌水彩生态与开挖走廊层）**：复用常驻通用库 `mapstage/tuner/assets/sprites-25d/*.png`（或由 `runtime/sourcing/seedream_atlas.py` 在 `≤ 261 万像素`、`≤ ¥1.00/片` 红线下按旁白语义增补的专属水彩图集；复杂主角工程地标如船闸/大坝/峡谷/关隘走 `--rows 2 --cols 2` 大格高精出图）。`biomes[]` 在离屏 Canvas 上按画布 `y` 从远到近深度排序绘制，默认插入 MapLibre `vl-water` 之前（`aboveWater: true` 时铺在水面之上），自动被真实海岸线裁切；陆地人工运河/掘槽用 `kind: "canal"`（`coords` + `width`）绘制带土堤、切岸影与水光的真实开挖河道（严禁用细路线压在树丛上，两岸植被须退让）；**3/4 轴测建筑精灵严禁大角度侧转**（`lintStory` 强制拦截 `|rot| > 25°`，除非显式标注纯俯视 `topDown: true`），应按真实地图走向出图以 `rot: 0` 或 `flipX` 贴图。
- **`actors[]`（按旁白演戏的动态实体）**：支持 `motion.mode: "glide" | "race" | "queue" | "brake"`、动态尾迹 `wake`、随行里程标 `badge`。**朝向硬规则**：一切会动的内容（含 `actors[]` 与沿 `route` 移动的 `markers[]`）在移动时头部必须朝向屏幕实际运动方向 `(dx, dy)`；2.5D 立面/轴测精灵设 `"isoFlip": true`（可选 `"naturalAngle": -28`），向左行进自动水平镜像并随移动方向适度倾斜（始终直立不倒扣）；纯俯视精灵设 `"isoFlip": false` 做 360° 对齐。
- **`geoNotes[]`（长在地理坐标上的数据标注）**：支持 `type: "gauge"`（磨砂玻璃管实时水位/指标柱 + 安全红线 + 细白引出折线）、`type: "stat"`（海面无黑框大字统计）与 `type: "tag"`。
- **`regions[].states[].extrude` / `flows[]` / `spotlights[]` / `territoryFx[]` / `fx`**：支持国家/区域 2.5D 台座拔起、沿路线流动的金色资金/物流粒子、区域聚光灯、裂变高亮线与经纬网/云影/暗角大气层。
- **语义与真实感红线**：所有新增或摆上地图的水彩物件必须严格符合当前旁白语义、年代与地貌，并且画得像；生成九宫格原图须先高分辨率目检通过后再切片接入。
