# 实拍素材获取与出处

MapStage 的地图/纸艺全景是主舞台，实拍素材只作穿插证据：片头钩子、历史档案影像、人物/装备特写、新闻现场、官方画面。参考自 `wallstreet-explainer` 的素材流程，规则按 MapStage 的合规与竖屏版式改写。

## 优先级与版权

取素材从高到低：

1. 官方发布/官方频道原片（政府、军方、企业官网、官方账号）
2. 纪录片、档案影像
3. 新闻台画面（原声、新闻条本身是证据时）
4. 新闻/报告原文截图
5. Wikimedia Commons 自由许可照片、logo
6. 生成图/生成道具（必须标「AI 生成」）

- 只做评论、解读性引用，不整段搬运；每条出处写进 `CREDITS.md`（由 `runtime/make-credits.mjs` 从 `pack.media[]` 生成）。
- Commons 只取 `public domain / CC0 / CC BY / CC BY-SA`，NC/ND 直接拒绝。
- 工程沿革优先用对应时期的档案、现场照片和建设记录。产业变化优先用原始公告、财报、生产现场和经授权的采访。不同年份的素材要明确日期。
- 新闻画面用 `extract` 的 `zoom/ax/ay` 裁掉台标；`资料画面 / 资料照 / AI 生成` 角标强制标注。
- 叠加 MapStage 合规：毛主席不放单人照、惨烈细节改写、敏感人物与事件不用。
- 素材文件与下载目录不入库（放工程 `assets/` 或仓库 `out/`），只保留下载清单、`counts.json` 与 `CREDITS.md`。

## 工具（`mapstage/runtime/sourcing/`）

### footage.py：找片、下片、挑镜、抽帧、剪原声

```bash
python mapstage/runtime/sourcing/footage.py search "关键词" -n 8
python mapstage/runtime/sourcing/footage.py get <id或url> --section 00:01:10-00:01:18 -o clip
python mapstage/runtime/sourcing/footage.py get <id或url> --audio -o voice
python mapstage/runtime/sourcing/footage.py sheet clip.mp4 --step 2 --from 0 --to 30
python mapstage/runtime/sourcing/footage.py scenes clip.mp4 --from 0 --to 30
python mapstage/runtime/sourcing/footage.py extract clips.json [名字…]
python mapstage/runtime/sourcing/footage.py wave clip.mp4 10 20
```

`clips.json`：

```json
{
  "out": "assets/clips",
  "clips": {
    "archival": ["clip.mp4", 59.6, 2.4],
    "broll": ["clip.mp4", 101.6, 1.95, { "zoom": 1.2, "ax": 0.85, "ay": 0 }]
  }
}
```

- `extract` 抽成 30fps 帧序列 `assets/clips/<名>/0001.jpg…`，并把帧数写入 `assets/clips/counts.json`；`pack.media[]` 的 `frames` 必须与它一致。
- `zoom/ax/ay` 用来裁台标或角标：`zoom` 是放大倍数，`ax/ay` 是保留区域的锚点（0 左/上，1 右/下）。
- yt-dlp 查找顺序：`YTDLP_BIN` → 桌面 `yt-dlp/yt-dlp.exe` → `PATH`。
- 踩过的坑：yt-dlp 过旧会被 YouTube 403；`--section` 片段偶尔音轨解码错误，原声用 `wave` 查一遍；原片可能有数字静音（-80dB 以下）；抽帧出点别压在镜头切点上。

### commons_photo.py：自由许可照片

```bash
python mapstage/runtime/sourcing/commons_photo.py search "宁夏 长城" --n 8
python mapstage/runtime/sourcing/commons_photo.py get "File:xxx.jpg" assets/photos/xxx.jpg
```

下载时写同名 `.json`，包含作者、许可、页面地址和中文署名行，可直接抄进 `pack.media[].credit`。

### commons_logo.py：品牌/机构 logo

```bash
python mapstage/runtime/sourcing/commons_logo.py assets/logos "某机构=File:xxx.svg" --w 512
```

logo 即使文件是公有领域仍是商标，仅用于指称所讨论对象，不改色、不暗示背书；结果追加到 `assets/logos/CREDITS.txt`。

### snap_news.mjs：新闻/报告原文截图

```bash
node mapstage/runtime/sourcing/snap_news.mjs jobs.json [只截的id…]
```

`jobs.json` 每条 `{ "id": "xxx", "url": "https://…", "find": ["关键词"], "off": 140 }`。输出 `<jobs 同目录>/docs/<id>.png` 和 `docs/news.json`（标题与关键词坐标，供荧光笔用）。复用仓库根 `.preview-tools` 的 Playwright。被验证码拦住就不要硬截，改用核实过的文字自己排版，不放真实网站标志和名字。

### 可选：抠像与 2.5D 水彩地图图集生图

| 脚本 | 用途 | 依赖 / 硬红线 |
|---|---|---|
| `seedream_atlas.py` | 调火山引擎 `doubao-seedream-5-5-261028` 生成 `3×3` 水彩 2.5D 地图物件图集并自动软扣图 | Pillow + numpy + scipy；`.env.local` 存 `ARK_API_KEY`；**硬上限 `≤ 2,610,000` 像素（默认 `1536×1536`）且每片总预算 `≤ ¥1.00`** |
| `cut_img.py <图> <输出.png>` | 把照片里的人/物抠成透明 PNG | onnxruntime + Pillow + 本机 `~/.rembg/models/isnet-general-use` |
| `matte.py <帧目录> <输出目录>` | 逐帧抠人像（挂墙、叠地图） | onnxruntime + Pillow + 同模型 |
| `matte_clean.py <抠像目录>` | 去零碎、算头肩中心 | opencv |

- **通用优先、增量补画**：先复用常驻基础库 `mapstage/tuner/assets/sprites-25d/`（18 个通用山林/棕榈/针叶林/船闸/巨轮/蒸汽轮/罗盘/红叉/港口，¥0）；仅当新选题需要专属地域/年代物件时，以 `--ref mapstage/tuner/assets/sprites-25d/style-ref.jpg` 调 1–2 次 `seedream_atlas.py`（常规小件用默认 `3×3`，复杂核心工程地标如三级船闸/大坝/峡谷/大桥用 `--rows 2 --cols 2` 出 4 格大高精图，按真实地图走向出图避免侧转变形，单片 ¥0.18–¥0.54，硬上限 ¥1.00）。
- **语义与画真验收**：生成物件必须严格贴合旁白语义、年代与地域，切图前必须目检整张九宫格原图确认画得像、无畸变；真实照片优先，生成道具涉及历史实拍场景时标「AI 生成」，不冒充实拍。
- **默认活地图开场 + 四档零遮挡「空区优先留主持 + 双向自适应幕布」排版（`pack.mediaPolicy.noFrameOverMap: true`）**：**默认以「上 62% 活地图主角定位 + 悬念大字 + 下 38% 主持人直接开聊」开场，实拍素材留到正片作为证据穿插**（不再默认一开场就放全屏实拍）。严禁用居中黑框 `layout: "frame"` 挡住地图路线或地标；**主持人时段底部永远稳守 `38%` 不动**；常规实拍优先用 `layout: "inset"`、版式组件/图表（`pack.overlays[]`）优先用 `slot: "auto"`（默认偏好地图下半空区 `pos: "bottom"`），由引擎通过 `computeInsetRect` 自动算出最大空闲区域并自适应缩放填入，底部稳留主持人；只有高潮大实拍、地图空区确实放不下或宽幅高密度重图/条约大卡才用 `dock`（标明 `dockReason`）落入底部并让主持人切右上圆窗——此时引擎自动通过 `computeDockTop` 启用**双向自适应底栏幕布**（地图下方空着就平滑上扩至最高 `54%` 吃掉空白、放大高潮实拍；地图下方满且底栏是紧凑图表则平滑下退至最低 `28%` 多露地图，字幕自动随分界线平滑升降）；`layout: "full"`（≥6s）仅保留给正片中确需整屏独立讲述的重磅现场（或用户显式要求）。`check-sync.mjs` 同时对实拍和版式组件自动做安全空区核查。

## 分镜与确认

- 拆分镜表新增「素材」列：`地图 / 全景 / 实拍片段 / 档案照 / 原文截图 / 生成道具`，写清来源档位与入点。
- 先拼联系表、出 3–4 张关键样帧，方向确认后再做整片。
- `pack.media[]` 字段：`id / kind(clip|photo|doc) / src / frames / fps / t0 / t1 / layout(frame|full|backdrop|pip) / transition(fade|cut) / fit / zoom / ax / ay / masthead / imgSize / highlights / label / credit / source / license`。
- **档案/新闻截图荧光笔划重点（`kind: "doc"`）**：直接消费 `snap_news.mjs` 导出的截图与 `.boxes.json` 坐标；配 `masthead`（报头，如 `"1896 · 圣彼得堡公报"`）、`imgSize: [w, h]`（对应 `.boxes.json` 的 `cssW × cssH`，如 `[1600, 1000]`）与 `highlights: [{ t0, t1, rect: [x,y,w,h], color?, spot?: true }]`，引擎在 `contain`/`cover` 下均按原图比例零偏移对齐，随 `t` 从左到右扫出荧光笔高亮（`spot: true` 开启聚光灯压暗四周原文，多条聚光点间平滑过渡，`build-audio.py` 自动配轻柔 `tick` 笔刷音效）。
- **连续证据快切组（`transition: "cut"`）与实体画框空间转场**：2–3 个紧邻的 `layout: "full"` 镜头（接缝间距 ≤0.15s，含正间隙自动将前镜末帧延至下一镜起点）默认自动零闪动硬切（`opacity = 1` 不露底图/黑帧），右上角圆窗主持人保持稳定不动；单条独立全屏实拍/照片（非硬切）由引擎自动采用**实体金边画框推展铺满 → 缩回收拢**空间转场（`0.14s` 快速去鬼影 + `0.38s` 缩放圆角过渡），杜绝地图与实拍半透明重影。
- `credit` 与 `license` 必填；`label` 至少写「资料画面」「资料照」「档案原件」「AI 生成」之一（由 `verify.mjs` 与 `lintPack` 检查）。

## 素材节奏（导演自检）

实拍是穿插证据，不是底图。分镜时按导演视角安排：**地图 → 实拍短段（或 2–3 镜快切组）→ 回地图/主持人**，不要让素材挂住不放，也不要同一素材连着播。

- **声画严丝合缝（逐字核对，宁缺毋滥）**：每条 `pack.media[]` 与 `pack.overlays[]` 落地前必须逐条对照 `[t0, t1]` 期间的逐字旁白：说到严寒冻土才放风雪实拍、说到签约才放条约档案、说到某城崛起才放该城照片、说到“今日大都市”才放现代实景；**严禁在旁白讲“一片荒野”“贴着边境线”“三大巨河”等强地理信息时用不贴题的照片盖掉地图或放反义画面**。找不到贴题素材时宁可回归活地图，绝不硬凑。
- **实拍稳镜头给足呼吸（≥ 5.5–8 秒优先，切点对齐句界，严禁在 `split` 下短闪切）**：单条全屏实拍或历史照片默认停 **5.5–8.5 秒**，且入点/出点严格落在完整句子的开头和结尾，不把一句话拦腰切碎；**严禁在 `split` 分屏状态下插入短于 6 秒的 `layout: "full"` 全屏实拍**（会强行触发两次 `split ↔ circle` 版式跳变，观感极其割裂）。除刻意设计的开篇高能 2–3 镜快切外，不要闪切 3–4 秒碎片素材；若某句只有 3–4 秒且地图正在画路线，宁可不插全屏素材让活地图说话。全屏实拍或中心大卡在屏时收掉重叠的顶部碎标 `callouts`，避免信息过载。
- 单条素材建议停 1.5–6 秒（常规纪录片解读建议 4.5–6 秒稳镜头；连续 2–3 镜硬切快切组单镜可到 1.0–2.5 秒，整组不超过 3 镜、总时长 ≤8 秒）；两段全屏素材组间至少留 2.5 秒地图主舞台。
- 连续离开地图主舞台（含全屏素材 + `story.panoramas`）≤45 秒短片建议不超过 4.5 秒，长片不超过 6.0 秒。
- 同一 `src` 不紧挨重复，中间至少留 0.5 秒地图段。
- 全片真素材占比（对齐 `wallstreet-explainer` 规则 #7，仅计真实视频 `clip` 与真实历史/实景照 `photo`，自排文字档案 `doc` 不计入）：
  - 工程与贸易动脉、商业科技与供应链共用素材规则。长片真实素材占比至少 40%，建议 45%–55%。`modern` 与 `current` 的整体素材占比告警线为 60%，回顾工程沿革用的 `history` 和未指定档位为 55%。
  - 地图主讲时优先 `inset`，无安全空区用 `dock`。现场独立讲述一段动作时用 `full`。原文证据要保留标题、单位、期间和来源。
- 主持形态切换 + 素材进出，每 30 秒建议 ≤10 次。

```bash
node mapstage/runtime/check-rhythm.mjs <pack.json> --story <story.json>
```

有告警先调整时间窗/分镜；确需保留（例如关键档案影像必须完整看 8 秒以上）在交付说明里写明理由。

## 出处清单

```bash
node mapstage/runtime/make-credits.mjs <pack.json> [-o CREDITS.md]
```

从 `pack.media[]` 生成 Markdown 出处表：时间窗、id、类型、标注、出处、许可、原始链接。交片时附在工程目录。
