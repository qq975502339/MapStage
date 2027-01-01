---
name: blender-skills-mapstage
description: MapStage 内置的 Blender 三维硬表面与机械资产制作技能包（基于 arjun988/blender-skills，MIT 许可）。配合 runtime/blender/ 参数化生成器、三层机械与透明边界校验器、site/assets/models/ 公共模型库、watercolor-mechanics.mjs 通用动画引擎与 mapstage-story.js 8 方向共享 2D 精灵管线，实现 2D/3D 共用工业资产生产与零穿模复用。
---

# Blender Skills · MapStage 通用 3D/2D 资产接入规范

本目录内嵌完整 `blender-skills`（`skills/` 下含 95 个专业技能与共享 `references/`），作为 MapStage 通用工业资产的制作规范。

## 制作与复用 7 步硬顺序

1. **先查公共库**：优先检索 `mapstage/site/assets/models/index.json`（3D GLB）与 `mapstage/site/assets/models/sprites/index.json`（2D/3D 同源透明 PNG）。
2. **复用通用机械引擎**：通过 `loadIndustrialAsset(id, H)` 加载，直接调用 `mapstage/site/assets/watercolor-mechanics.mjs`（`mountShipMotion` 支持双向/折线航道、`mountVehicleMotion` 支持前进/倒车有符号转轮、`mountCraneTransfer` 基于岸桥自身局部坐标系支持旋转/平移并对不可达取放点报错、`mountConveyorMotion`、`mountRotaryKiln`、`mountPipeFlow`、`mountRotorMotion`、全变换 `snapBySockets`、视锥+多主体 `measureSubjectVisibility` / `planSubjectTour`）驱动，严禁在单集 `.mjs` 重复手写机械运动代码。
3. **缺件再建通用资产**：在 `mapstage/runtime/blender/build-assets.py` 中新增参数化生成器（遵循 `skills/vehicle-artist`、`skills/hard-surface`、`skills/environment-artist`、`skills/export-pipeline`）。
4. **严格节点命名与 UV 规范**：
   - `Pivot_*`：运动控制空节点（如 `Pivot_Wheel_Rear1`），绝不挂几何体；
   - `Mesh_*`：按材质合批的可见几何体，**100% 必须包含 `TEXCOORD_0` UV**；
   - `Socket_*`：装配与连接挂点空节点（如 `Socket_Cargo`、`Socket_Pick`、`Socket_Pinion`、`Socket_Hub`），由 `extractAssetSockets()` 与全变换 `snapBySockets()` 通过完整世界矩阵与父级逆矩阵读取/装配。
   - **岸桥行程**。世界坐标的取放点转到门架局部后，货底应处于 `hoistFloorY`（默认 0，可按低泊位下调）至 `travelCargoY` 之间。横移高度须在 `minLiftCargoY` 与 `maxLiftCargoY` 之间，且满足实际货高、绳长 `minRopeLength` 和台车净空 `minHeadroom`。门架偏转与高程不得改变本地工作范围。
   - **设备连接**。在生成器和公共清单的 `ports` 中按挂点名声明同一 `type` 的 `plug` 和 `socket`，键名 `feedIn` 对应 GLB 节点 `Socket_FeedIn`。接收端在自身局部单位中声明单位向量 `axis`、半径 `radius`、轴向允许范围 `±maxDepth` 和挂点误差 `tolerance`。参数按连接件实际截面及设计插入深度确定。一个接收口只能绑定一次。
   - **实际场景复核**。每个静态实体记录唯一 `id`、`asset`、`pos`、弧度 `rotY` 和正数等比 `scale`。在插入端声明 `"connections":{"outlet":["receiverId","inlet"]}`。对导出的 `placements` 运行 `python mapstage/runtime/blender/validate-assets.py --layout <layout.json>`。仅允许落入接收口区域的网格接触。禁止裁切整体包围盒或整对免检，旧布局的 `trimLocalMaxX`、`allowTouch` 必须移除并改用真实连接。
5. **通过三层机械校验 + 浏览器通用门禁**：
   - 静态与三层二进制门禁：`python mapstage/runtime/blender/validate-assets.py --self-test`（单模型 UV/接地/命名/齿比检查 + 完整场景布局 4×4 矩阵 AABB 碰撞与反例自测 + 25 步动态起吊时间扫描 + 40 张 PNG 边缘透明边界检查 `maxBorderAlpha <= 8`）；
   - 仓库静态总校验：`node mapstage/tuner/verify.mjs`（校验 UTF-8+LF、MIT 许可、4 套核心载具 8 方向完整度、PNG 边缘透明与测试场景文件完整性，分发前另用 `git ls-files` 确认跟踪）；
   - 真实浏览器通用门禁：`python mapstage/runtime/verify-blender-assets.py`（基于 Git 跟踪的 `site/examples/panoramas/blender-mechanics-test.html`，零 `out/` 依赖，校验纸纹 UUID 缓存隔离、全变换挂点、双向/反向机械、视锥+多主体可见性、2D 八方向自动切图与接地影去重、以及世界矩阵零误差 + 像素容差倒拖确定性）。
6. **一鱼两吃生成 2D 透明 PNG（工业/载具类）**：运行 `D:\Blender\blender.exe --background --python mapstage/runtime/blender/render-sprites.py`（默认开启 8 方向转盘，导出精确 `-28°` 屏幕朝向与 `d000..d315` 透明 PNG + `embeddedShadow: true` + `directionAngles`）。在 `mapstage-story.js` 中，引用 `/assets/models/sprites/<id>.png` 或 `{ spriteSet }` 时会自动加载 8 方向图按屏幕航向切图并自动关闭重复 CSS `drop-shadow` 与 `biomes` 叠影；自然山脉、树林与符号类继续保留 `tuner/assets/sprites-25d/` 手绘水彩素材。
7. **材质与确定性铁律**：Three.js 端由 `watercolor-materials.mjs` 自动注入 4 层局部空间水彩材质（不随载具移动滑动），按纸纹 `Texture.uuid` + 水彩参数严格隔离缓存，原始 GLB 永不原地修改，`cloneMaterials: true` 保持独立材质且完整绑定水彩着色器，所有动画完全由绝对时间 `t` 确定性驱动。
