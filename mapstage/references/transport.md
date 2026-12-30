# 供应链与交通瓶颈

适用于跨国分工、矿产流向、企业扩张、产能迁移、海峡、港口与替代通道。制作时仍遵循 [Story 规范](story-spec.md) 和 [主持人规范](presenter.md)。

## 先让地图讲清变化

每 2–4 秒安排一个能用动词描述的变化。全程保留观众认得出的锚点。镜头跟随货物或地点变化，图表只解释当句的数量关系。

| 情境 | 画面推进 | 必查 |
|---|---|---|
| 多地协作 | 先亮组装地，依次引出供应地，回到组装地，再追踪交付 | 光学、制造、授权与运输分开。技术关系不画成实物航线 |
| 矿区与能源 | 开采、加工、转运、出港，必要时切入工业现场 | 矿石、精炼产量和储量的单位与年份各自标清 |
| 海峡与通道 | 总览出口，放大双向航道，减速排队，再拉远比较替代通道 | 海峡宽度、通航宽度、运量与闲置运力分开。假设停航标为推演 |
| 扩张与关税 | 先保留旧基地，再亮新厂，按投产进度调整流量 | 计划、投资、产能与实际出货分别注明，不能仅凭时间先后断言因果 |

## 结构化编排

可直接写 story 和 pack。也可在仓库根执行 `node mapstage/runtime/plan-transport.mjs plan.json out/new-run`，写入新目录下的 story.json 和 pack.json。输入包含完整的 `story`、`pack`，另可加 `journeys` 和 `disruptions`。时刻全部为片内秒。下例只展示附加字段，地点 ID 需已在 story 中定义。

```json
{
  "journeys": [
    { "id": "inbound", "mode": "haul", "via": ["mine", "mill"], "t0": 0, "t1": 16,
      "stream": true, "shot": { "tracking": 0.2, "maxZoom": 8 } },
    { "id": "outbound", "mode": "road", "role": "reaction", "via": ["mill", "port"],
      "t0": 5, "t1": 20, "ease": "linear", "stream": true, "shot": { "tracking": 0.12 } }
  ],
  "disruptions": [
    { "t": 8, "ramp": 0.8, "rate": 0, "resume": 12,
      "targets": [{ "route": "inbound" }, { "route": "outbound", "delay": 1.5 }] }
  ]
}
```

- 给出已核对的 `via` 或 `coords`。运输方式有 `sea`、`air`、`road`、`haul`、`pipe`。海运默认油轮，其他货种指定匹配的 `icon` 并在 `story.icons` 登记。海运、管道和陆路要提供真实转折点。跨日期变更线使用相邻经度的短路径。编排工具不会自动查证地理、物料或因果。
- `journeys[].shot` 可省略。启用后在起点时间按路线取景，`tracking` 控制跟随比例。不要再写同一时刻的手动机位。可手写 `shots[].follow` 指向 actor ID，`orbit` 为停留期转角，`drift: false` 固定机位。远洋分段交代起讫点，航程用中景跟拍，不拉远容纳整条航线。
- `routes[].traffic` 是按时间严格递增的 `[秒,速度系数]` 数组。系数 0–1，线性过渡，首键之前从片头速度 1 开始插值。匀速段末尾补一个 1 再减速。暂停时间不计里程，恢复后继续前进。需要抵达时预留足够时间。固定关口的 `queue` 按 `spawnGap`、`gapFrac`、`brakeAt` 依次刹停，放行另编出发段。
- `contextOpacity` 控制路线画完后的背景浓度，`fade: [开始,结束]` 控制淡出，`head: false` 避免箭头与载具重影。关键旧线设 `protect: true` 留出空区。直立轴测件用 `isoFlip` 和素材实际的 `naturalAngle`。地面卡车不画海浪，停驶后收尾迹。
- 严格开启 `mediaPolicy.noFrameOverMap`。编排输入可用 `media[].layout: "auto"` 请求优先求解 inset，空间不足才回落 dock。最终 pack 只写实际布局。空区求解对整段采样，避开航线线段、载具、注释、主讲人。移镜太快要按帧复查。实拍全屏留给能独立讲述的短段，回图时找回同一地标。

## 通用编排与水彩现场

### 镜头与版式

编排器也接受独立的地点、车船、队伍或任意已注册的移动物件。输入顶层的 `direction` 按时间排列，每段至少 4 秒。下面是可独立编译的虚构双向通行例子，坐标只供测试。

```json
{
  "story": { "version": 1, "duration": 8 },
  "pack": { "version": 1, "id": "crossing", "duration": 8, "layout": "full" },
  "journeys": [
    { "id": "forward", "mode": "sea", "coords": [[1,1],[3,1]], "t0": 0, "t1": 8 },
    { "id": "return", "mode": "sea", "role": "reaction", "coords": [[3,1.25],[1,1.25]], "t0": 0, "t1": 8 }
  ],
  "direction": [
    { "actor": "forward-load", "partner": "return-load", "t0": 0, "t1": 8 }
  ]
}
```

- `journeys` 生成的载具 ID 为路线 ID 加 `-load`。已有 `story.actors` 可直接按 ID 跟拍，省略 `partner` 即单主体。跟拍时段必须在相应载具的时间窗内。地点用 `{"site":"gate","zoom":7,"t0":0,"t1":6}`，地点需已登记。时间窗互斥，人工镜头放在窗外。场景中途开始的自动段落按段首切换，要求连续衔接时手写 `shots` 与 `focus`。
- 编排器输出普通 `shots` 和 `focus`。单主体先交代路线再跟拍，双主体按实际最近距离选取景时间，并在前后推拉过程中检查两侧余量。停靠、改道和跨日期变更线均依照路线数据。手写 `shots[].partner` 需要同时写 `follow`。同一路径正面相撞应重新核对航道和时间。
- `direction` 不覆盖人工 `pip.shots`。有主持人源时按焦点段、全景、实拍和字幕句界规划形态。没有源且未手工排主持人时，关闭主持人、地图满幅，dock 仍占下部。原始 story/pack 直接播放保留旧布局。实拍需要让出地图时，明确指定全屏素材并把地图焦点时间窗分开。
- 命令行编排默认 720×1280。其他画幅调用 `planTransport(plan,{width,height})`。两道 CLI 校验均接受 `--viewport 720x1280`，使用未乘 DPR 的实际宽高。`check-rhythm` 对声明的焦点每秒采样 8 次。移动主体设计宽度须达到画宽的 9%，段内有效 zoom 跨度至少 0.55，推拉方向最多反转一次。检查出框、主持人遮挡和相互挤压。判定为几何估算，透明边、队列缩放和语义仍需目检。

### 远景与中景

地表仍用原来的栅格层。需保持直立的中景在对应 `biomes[]` 上启用 `upright: true`，只作用于该层非 `flat` 的 sprite。以 `lngLat` 为接地点、`r` 为相对地块宽度的半宽，`anchorY` 默认 0.86。按实际图像宽高比填写 `aspect` 供 inset 预检使用。素材须在 `icons` 注册图片路径。用 `minZoom / maxZoom` 控制远近层交接，避免同一物件重复出现。立面按屏幕接地点排序，转到背面必须切换真实折面。

岸边中景在 biome 的 `land` 提供裁至局部的 GeoJSON 陆地多边形，在物件上填 `surface: "land"` 或 `"water"`。门禁检查锚点，支持洞和多面。跨日期变更线的面先切分。没有面数据时不能推断水陆归属。近岸吊机跨水的悬臂可以伸出岸外，支脚要另外目检。

### 立体现场

使用 `watercolor-3d.mjs` 的 `startWatercolorPanorama`。示意如下。将 `land`、`project`、已印刷的 `ground` 和时间轴替换为实际场景数据。经纬度仅用作基点，局部 x 向东、z 向南，单位由 project.scale 决定。

```js
startWatercolorPanorama(H, 8, ground, project, {
  land,
  pieces: [
    { kind: 'building', type: 'logistics', x: -3, z: -4, bays: 4 },
    { kind: 'crane', x: -2, z: 1, t0: 1, t1: 7 },
    { kind: 'truck', z: -1, t1: 8, path: [[0,1,0],[4,4,0],[8,4,0]] }
  ],
  tour: [
    { t: 0, target: [0,1,0], pitch: 36, yaw: -14, distance: 31 },
    { t: 8, target: [0,1,0], pitch: 24, yaw: 23, distance: 24 }
  ]
});
```

- `pieces` 支持 building、crane、turbine、ship、truck、ripples 和 card。card 从 `images` 中按 `sprite` 取已解码的图像。物件可用 `lngLat` 替代 x、z。机械运动窗口默认 0–6 秒，风机可指定 rpm。路径每个键为 [相对 t0 的秒数, 东向偏移, 南向偏移]，坐标在父空间中，重复位置表示停车。船停收尾迹，车轮按经过的距离转动。吊机按起吊、横移、落载分段。只为有依据的动作设置时间窗。
- `tour` 的 pitch 从水平面向下量，yaw 和 pitch 均为度，物件的 yaw 为弧度。镜头可沿多个目标点掠过或绕同一目标环拍。叠化期间 `bindMapCamera` 接管视角。传入 pieces 自动检查画面四角射线是否落在底纸上，手动搭景可设 `checkBounds: true`。有 land 时按同一投影检查基点与路径，路径每 0.2 个纸面单位或更短取样。海陆边界使用与底纸一致的面数据，不能以场景外的空白补足水域。

## 数字、证据与工业现场

- 比较用 compare 或 versus，环节用 chain，份额用 share，排序用 rank，趋势用 line，数量用 bar-chart，关系用 graph 或 tree。份额图的 segments 是相对权重，中心 value 是百分比。核对两者一致。默认静态数字，仅实际累计量可开 `cumulative: true`。新闻与观点用 newspile、quote、voices。其余 note、treaty、fact、ask、wall、verdict 每次只解决一个问题。
- 财报、公告、研报使用 `kind: "doc"`，附来源、日期、授权和可读裁图。高亮矩形为原图上的 `[x,y,w,h]`，可用归一化坐标或带 `imgSize` 的原图像素。每条高亮时间必须在素材窗内。长表先裁至对应行并保留表头和单位。不要使用仿造原文作证据。
- `biomes[].minZoom / maxZoom` 分离远近景，`contactShadow: true` 增加接地感。3D 复用 `watercolor-3d.mjs` 的 `createIndustrialYard(H).place(kind, {x, z, yaw, bays, scale})`，可选 fab、data、logistics、energy、mine、port，均为可组合厂房。具体设备和地貌须另配。用 `paintWaterWash` 画水面，用 `setHoistHeight` 保持吊索连接。保持 `startWatercolorPanorama` 默认相机绑定，按真实中心、投影比例和视角对位。用相邻帧检查材质及海岸，不能只检查起止时间。
- 优先复用常驻素材。缺件时只用 `runtime/sourcing/seedream_atlas.py`，带 `--ref mapstage/tuner/assets/sprites-25d/style-ref.jpg`、`--name`、`--out-dir`、`--prompt`。同一项目共用账本，单张 ≤2,610,000 像素，合计 ≤¥1.00。先看完整原图，核对机械结构、方向、年代、边缘。确认后沿用目录、名称和行列，改传 `--reviewed-sheet --slice-names …` 离线切片。复核透明 PNG 和索引尺寸。

## 近景、交接与工业原理

- 对有立面且具备透明边缘的物件，使用 `biomes[].upright: true`、`depthWash: true` 及接触阴影。近远景随俯角和屏幕深度改变清晰度及对比度。以底部接地点排序。进入近景换有体积的几何模型，避免用竖片冒充建筑侧面。
- 同一组 GeoJSON 面和投影同时传入 `printShore` 与 `startWatercolorPanorama`。投影需要带逆变换和比例。以本地小区域为单位，`sharedShore` 默认关闭。开启后，进入和退出叠化时 zoom ≥ 9，视口四角均应落在距各纸边至少 14% 的区域。镜头在场景开始前 0.65 秒渐入底纸，结束后 0.65 秒内清除，预留足够的稳定镜头。道路是经纬度点列，宽度按纸面单位。宿主按当前相机抽查五个位置，偏差超过 2 CSS 像素中止。宿主启用纸面时和 editorial 底图都能使用共享岸线。用截图核对水、陆明度，单一合成片段通过不能证明实地岸线资料准确。
- 以下调用在场景模块中执行。H 是水彩底座，W 是 watercolor-3d.mjs，tour 是本地镜头。land、project、roads 与 pieces 使用已核对的数据。每个接驳点使用独立 ID。

```js
const sheet = W.printShore(H, {land, project, roads})
const transfers = [{from:'feeder', to:'carrier', t0:3, t1:7, clearance:2.68}]
W.startWatercolorPanorama(H, 10, sheet, project, {land, pieces, transfers, tour, sharedShore:true})
```

- `truck / ship / platform` 的 `socket` 是局部 [x,y,z] 货位，默认车板、船上第二层或平台中心。使用原始比例和场景根坐标。一次交接占用双方各一个货位，当前每个货位只允许一次交接。交接点前后留出至少 0.25 秒静止段。起重机默认在起点侧，卸船设 `base:'to'`。横移跨度 1–9，净空比两端高至少 0.2 且 ≤ 3.1。检查支脚在陆上，逐次确认吊臂不会穿楼、穿船。路径和基点检测不覆盖任意模型网格碰撞。
- `processes` 与 `pieces` 并列。每项提供 `mode, path, t0, t1, rate, radius, count`。path 为按行进顺序排列的三维纸面坐标。rate 为每秒走完整条路径的次数，stops 为绝对场景秒区间。beam 在转折处按入射与出射方向确定镜面；pipe 带透明管壁；belt 和 sort 用滚筒，沿左右方向铺设，在倒数第二个点通过 reject 三维终点分流；lift 和 assemble 单次到达，可用 hold 保留终态。属于原理示意，不能凭示意推导真实速度、分选良率或设备设计。
- `plan-transport.mjs` 的完全停运事件可用 `stages` 代替 targets。逐级填写 route、stock、demand、可选 travel。以每片内秒消耗量和库存计算耗尽时间，再累加运输延迟。恢复沿用相同延迟。只对消耗恒定、完全中断的串联推演有效，不能当作现实中断时长预报。

## 构图、术语与音效

- shots 可用 `corridors: ["in","out"]` 合并多条路线的转折点，配合可选 fit 地点数组取景。把所有路线顶点和地点放在一起，任意两点相距不得超过 3000 km。跨日期变更线按短弧计算。联合取景超限时，编排器在能确定一条覆盖整段的主线时改为跟拍。多主线要指定 follow，有额外 fit 地点或双主体要求时拆成区域接力。手写 story 超限会报错。地图可见时有效 zoom ≥ 2.50，联合检查用 `--viewport 720x1280 --fps 24`，尺寸和帧率替换为实际输出值。geoNotes 使用 near 就近排布。实际字体宽度可能与估算不同，核对引导线和前景。
- `pack.terms` 为最长 18 字的专名列表。保留原句和强调色。常规 62/38 竖屏成片默认保留底部主持人（不开 `pip.pin`）；仅明确需要全屏地图 + 固定顶角圆窗时才用 `pip.pin: "tl"` 或 `"tr"`，检查与标题、航线和 inset 位置。实拍可选 `treatment: "paper"` 和归一化 `focusPoint: [0.5,0.4]`。禁止对 doc 或带荧光笔的材料使用。
- `pack.soundscape` 为时间窗数组，单项如 `{"kind":"engine","t0":0,"t1":3,"gain":0.12,"pan":[-0.7,0]}`。kind 可用 surf、engine、hoist、jet、turbine、latch 或 wav。wav 限 pack 目录内的相对 src，必填 license。gain 最高 0.4，人声时再衰减。build-audio.py 按片内绝对时间混音，--no-sfx 同时禁用。本地试听测试无需合成语音。

## 新片证据门禁

每条 `story.evidence.claims` 记录唯一 id、kind、source、date、locator、scope、status。source 写可追溯的原始出处，locator 写页码、段落或时间码。status 可用 observed、scenario、forecast；后两种 labelId 指向带“推演”或“预测”的 geoNote。cause 加 basis。metric 加 period、字符串 value 和 unit，stat 注释用 claim 指向该条记录，核对数值和单位。图表与旁白的数据也需人工逐条回查原文。

link 逐条关联 route，relation 为 equipment、material、consumable、technology、capital 或 service。后三种禁止挂载货载具或声明运输方式。实物 mode 必须与 route.transport 一致。sea、road、haul、rail 必须填写 surface，对应 evidence.surfaces 下的具名对象，含 source、bounds（西南东北四值）、land（GeoJSON 陆地面），可选 step 为角度采样间距，默认 0.025°，上限 0.1°。近岸选择小于最窄水道宽度的采样间距。没有范围、出界或水陆不符均阻断。程序只检查结构、引用及所提供的几何，无法代替原文、通航与时效性核实。

## 无视频验收

从仓库根运行 `python -B mapstage/runtime/test_scene_audio.py --preview`，再复用本地站点或起 `node mapstage/site/serve.mjs`，执行 `node mapstage/runtime/verify-scenes.mjs http://127.0.0.1:8770 <修改前的提交号>`。对照基线须支持原有 createMovingPieces。产物在 out/scene-review，下同。index.html 离线查看五组实测，第 04 组检查岸线和退场，第 05 组检查跨区跟拍，live.html 通过站点实时拖动 3D 时间轴。Three.js 使用仓库既有 CDN。此测试固定机位、岸线和车船路径，旧版使用独立吊机，新版使用交接组件。合成地形不用于地理事实判断。另跑 verify-watercolor.mjs 及 verify-industry-dock.mjs。

## 验收

先跑静态总校验和浏览器图表测试，再按 SKILL 的预检、渲染、节奏、同步和光流检查执行。严格模式下无安全空区、dock 重叠和短暂露底均需修正。按 1 FPS 看完整片，额外核对切入、回图、暂停、重启及字幕交界，检查实际画面有没有提供新信息。即使光流有变化，仅反复推拉一张卡片也不通过。
