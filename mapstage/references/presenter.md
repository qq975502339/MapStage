# 数字人 / 口播展示

MapStage 的主体是地图与纸艺舞台，数字人只在需要「有人讲」时出现。做法参考 `wallstreet-explainer` 的竖屏版，按 MapStage 的版式和合规做了简化。

## 三种来源

| 来源 | 做法 |
|---|---|
| 真人口播视频 | 一个机位、不切、腰部以上、手势入画；按原片帧率抽帧到 `assets/clips/host/`，跑 `build-audio.py` 出字幕；需要抠像再跑 `matte.py` |
| 一张形象图 + 干音 | 用 `build-avatar.py` 调 Vidu S3 非实时生成；可按 `pip.shots[]` 逐段生成 |
| 没有任何素材 | `pack.pip` 只放静态占位符，禁止模拟口型、眨眼、音量条 |

## 展示形态

| 形态 | 当时的版式 | 用在什么镜头 | 表现 |
|---|---|---|---|
| `split` | 地图 64% + 底部口播区 | 讲道理、开场铺垫、结论 | 上 64% 地图 + 下 36% 口播区 |
| `pip` | 满屏地图 | 地图/实拍/原文/图表证据全屏时 | 右上角圆头像或圆窗，跨多刀不动 |
| `window` | 满屏地图 | 图板、路线、因果链要细看，同时她在讲 | 左右分栏：画面一侧，她占另一侧竖窗 |

- **一条片可以按段落混用（大段落稳态规则：平稳底部 ↔ 剧变圆窗，按画面自适应占比）**：不预设固定比例，完全由画面内容决定——常规地图讲解、路线绘制、轻微推拉镜头、角落小卡片时主持人**稳放底部 `split` 口播区**（上 64% 地图 + 下 36% 口播区）；**仅**在全屏实拍/照片、3D 全景俯冲、满幅大信息墙/大折线/大树图/全片 `hero`（如 `wall` 冬季硬冻·夏季泥汤、`line`、`tree`、`newspile`、`hero: true`）等大面积视觉变化时，才通过 `0.4s morph` 平滑收为**右上角圆窗 `pip (circle)`**。`MapStagePack.planPresenterShots(pack, story)` 与 `pip.autoMode: "dynamic"` 默认设定 **≥ 15 秒**平稳阈值才落回底部（短空档自动合并），避免频繁上下乱跳，且自动吸附完整字幕句界；3D 全景播放时默认开启 `autoCircleInPanorama: true` 自动避让为右上圆窗。
- `pack.layout` 只作为「没有 `pip.shots[]`」时的旧行为默认版式；有 `shots` 时由每段 `mode` 决定。`pip.shots` 之间没主持人的空档按满屏地图处理。
- 切换点应落在一句结束或 `story.shots` 的镜头切点上，不要在一句话中间切版式（`rhythmIssues` 会对落在字幕句中的 `pip.shots[i].t0` 告警）。
- 默认开启 `pip.morph: true`（0.4s 确定性平滑变形）：在 `split / pip / window` 以及全屏素材自动缩圆窗之间平滑插值位置、尺寸与圆角，纯函数由 `t` 驱动，随机 `seek` 逐帧一致；不需要时可设 `"morph": false`。
- 不做主持人全屏：主持人始终让出地图/证据画面。
- 底部保留平台安全区：`safeArea.bottomPct`（默认不写；写了 `0.18` 就按屏高 18% 让字幕、章节条和 `split` 内容上移）。
- `pip.shots[]` 不给时沿用旧行为：`layout: "split"` 用底部口播区，`layout: "full"` 按 `pip.enabled` 悬浮小窗。

## 节奏约束与导演自检

先定导演分镜表，再动画面：每句/每段写清 **起止时间 · 口播 · 画面（地图/实拍/全景/原图）· 主持形态 · 节奏作用（钩子/证据/过渡/结论）**。有主持就在 `split / pip / window` 之间按段落换，一条片里可以自由混用底部口播区与满屏地图，不必整片固定一个版式；地图是主体，实拍只是穿插证据。整片不能从头到尾一个版式不动（纯地图或明确无主持的片子除外）。

- 窗口只在段落函数上换，地图镜头内部移动不要跟着句子换窗口。
- **开头 4 秒法则**：前 4 秒同一时刻最大并发视觉事件 <4 个（串行接力不算并发），聚焦立住 1 个核心锚点。
- **防死屏**：联合 `story + pack`（片长 >5.5 秒）任意连续 5.5 秒内至少有一次镜头推进、路线绘制、地名/标点、卡片或素材变化。
- **地图是主舞台（总占比预算 + 离场计时）**：混剪实拍与全景时，历史/地理类推荐地图主舞台占比 **65%–75%**、硬底线 **≥65%**（纯地图作品允许 >75% 至 100%，不强行硬插实拍；时事类例外可显式标 `genre: "current"` 放宽底线至 **≥50%**）；占比按实际占屏区间（含 ≤0.15 秒硬切接缝延长段）与 3D 全景的精确并集扣算。单次连续离开地图主舞台不超过 4.5 秒（≤45 秒短片）或 6.0 秒（长片）；两段全屏实拍组之间至少留 2.5 秒地图呼吸。
- **全片唯一 `hero: true` 最重一镜**：在一处核心高潮金句或 `verdict` 结论卡标 `"hero": true`（触发金光冲击闪帧、`1.12→1.0` 沉稳落位与 `impact` 重音）；全片只留 1 处，拉开轻重层级。
- 每种形态至少停 3 秒；30 秒内换形态不超过 4–5 次；切形态尽量对齐字幕句界或章节门。
- 连续露脸超过 8 秒，要换景别或出东西；景别只做同一生成视频的硬裁切（1.0 / 1.14–1.2），不推拉。
- 实拍素材：单条建议停 1.5–6 秒（连续 2–3 镜硬切快切组单镜可到 1.0–2.5 秒，整组 ≤3 镜且 ≤8 秒）；同一 `src` 不紧挨重复；全片实拍占比历史/地理类建议 ≤35%，时事类可设 `pack.genre: "current"` 放宽到 50%。
- 全片（主持形态切换 + 素材进出）每 30 秒建议不超过 10 次切换；`build-audio.py` 自动为形态切换配 `whoosh`、档案划重点配 `tick`、`hero: true` 配 `impact`，并打印每分钟 SFX 密度（目标 25–35/min，超过 45/min 告警）。

导演节奏自检（推荐带 `--story` 做联合检查）：

```bash
node mapstage/runtime/check-rhythm.mjs <pack.json> --story <story.json>
node mapstage/runtime/check-rhythm.mjs <pack.json> --allow-warnings  # 只看告警
```

告警是建议级，不是硬错误；先按告警调分镜/时长，确有叙事需要保留的，在交付说明里写明理由。`pipRhythmIssues`（数字人时长/换形态）单独保留在 `mapstage-pack.js`，`rhythmIssues(pack, story)` 汇总全片联合节奏告警，并同步显示在 `review.html` 的「素材与节奏」标签页中。

## `pack.pip` 配置

```json
"layout": "full",
"pip": {
  "enabled": true,
  "src": "out/avatar.mp4",
  "shots": [
    { "t0": 0,    "t1": 10.0, "mode": "split" },
    { "t0": 10.0, "t1": 16.0, "mode": "pip", "position": "tr", "shape": "circle", "widthPct": 0.22 },
    { "t0": 16.0, "t1": 22.0, "mode": "window", "side": "right" },
    { "t0": 22.0, "t1": 30.0, "mode": "split" }
  ]
}
```

上面这条就是 0–10 秒底部口播区（地图 64%）、10–22 秒满屏地图配圆窗/竖窗、22–30 秒回到底部口播区；没有主持人的空档按满屏地图渲染。

- `shots[].src` 可选：不写用 `pip.src` 整条视频，写了就用该段自己的视频，时间从该段 `t0` 起算。
- `mode` 只能是 `split / pip / window`，自动决定该段版式（`split` → 地图 64% + 底部口播区；`pip / window` → 满屏地图）；不支持主持人全屏（`mode: "full"` 会被 lint 拒绝）。
- 全屏实拍自动避让：`media` 里 `layout: "full"` 在播时，版式临时变满屏，主持人自动缩成右上角圆窗；实拍结束恢复该段原本的 `split / pip / window` 位置，不需要再手写一段 `pip`。
- `t0/t1` 不得重叠、不得越出 `pack.duration`。
- `position` 仅用于 `pip`（`tr/br/bl/tl`）；`side` 仅用于 `window`（`left/right`）；`shape` 为 `rounded/circle`。

## 逐段生成数字人（`build-avatar.py`）

```bash
# 1. 准备干音轨（build-audio.py --voice-only）与形象图，先看镜头清单：
python mapstage/runtime/build-avatar.py --image portrait.png \
  --audio out/voice_only.mp3 --pack mapstage/site/examples/pack-xxx.json \
  --shots out/host_shots.json --dry-run

# 2. 正式生成：每段按 t0/t1 切干音，调用 Vidu S3，写出 out/avatar-shots/<id>.mp4 并回写 pack.pip.shots[].src
python mapstage/runtime/build-avatar.py --image portrait.png \
  --audio out/voice_only.mp3 --pack mapstage/site/examples/pack-xxx.json \
  --shots out/host_shots.json
```

- 每段可写 `prompt`：字符串或 `[{ "time_range": [0, 3], "prompt": "眉梢微抬，身体略前倾" }]`；不写时脚本按 3–5 秒自动补一个通用动作表。
- 默认同时传配音与动作时间轴；声音以 TTS 干音轨为准，不用生成视频自带音轨。
- 输入（形象图、干音、动作提示、分辨率）哈希相同就复用 `out/avatar-cache/` 缓存；云端任务中断后重跑原命令会按记录的 `task_id` 续查，不重复提交。
- `--redo` 强制重做；`--credits` 查询 Vidu 积分额度。
- 上传人像、提交计费任务前必须停在 D 节点确认；密钥放 `.env.local`（`VIDU_API_KEY`），不入库。

## 校验

- `node mapstage/runtime/check-rhythm.mjs <pack.json>`：查数字人节奏、实拍素材时长/占比/连续和 30 秒总切换次数。
- `node mapstage/runtime/verify-presenter.mjs http://127.0.0.1:8770`：占位稳定、视频按时间 seek；有 `pip.shots[]` 时检查形态切换与节奏告警。
- 抽 1fps 联系表看窗口是否在段落上换、是否停够 3 秒。
