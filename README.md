# CanalPulse · 全球咽喉海峡与航运走廊态势台

把 **运河/海峡、锚地压港、吃水富裕水深（UKC）、TSS 分道通航带、航线 ETA 与历史封锁推演**
放进同一张可交互海图。

> **不可用于航行。** 本项目是态势与推演 UI，不提供航海计划、潮汐表或引航建议。
> 界面同时包含真实公开数据与演示情境数据，两者按来源分级标注。
> 每个数字的来源见 **[docs/DATA-PROVENANCE.md](docs/DATA-PROVENANCE.md)** ——审计从这里开始。

## 先读这两份文档

| 文档 | 作用 |
| --- | --- |
| [docs/DATA-PROVENANCE.md](docs/DATA-PROVENANCE.md) | **逐字段**来源分级（A 实测 / B 固化 / C 推导 / D 演示），含三个历史误判陷阱 |
| [docs/AUDIT-GUIDE.md](docs/AUDIT-GUIDE.md) | 30 分钟上手、代码结构、值得重点审的地方、如何自行复现结论 |

## 快速开始

```bash
node -v          # 需要 >= 22.13（用到全局 WebSocket 驱动 CDP）
npm ci           # 离线环境跳过：node_modules 已就绪，不要删也不要重装
npm run dev      # http://localhost:5173
```

```bash
npm test         # 99 个单元测试，约 2 秒
npm run build    # tsc -b && vite build
npm run verify   # 自动启服务 + 无头浏览器，10 项端到端实测
```

`npm run verify` 会自己启动 vite、拉起无头浏览器、逐项断言，结束后自动清理。
需要 Chromium 系浏览器；找不到时用 `CHROME_PATH` 指定。

线上生产构建的同一套检查：

```bash
npm run verify:prod      # 对 https://canalpulse.pages.dev 跑
npm run diagnose         # 定位到具体哪个上游挂了
```

## 八个节点

| 节点 | 类型 | 控制深度 | 授权吃水 |
| --- | --- | --- | --- |
| 苏伊士运河 | 海平面运河 / 编队通行 | 24.0 m | 20.10 m |
| 巴拿马运河 | 船闸运河 / Neopanamax | 18.3 m | 15.24 m |
| 马六甲海峡 | 双向 TSS / 深水航道 | 25.0 m | 23.80 m ⚠ |
| 博斯普鲁斯海峡 | 单向窄水道 / 引航编队 | 32.0 m | 17.50 m |
| 霍尔木兹海峡 | TSS 咽喉 / 双向航道 | 27.0 m | 24.00 m |
| 直布罗陀海峡 | TSS 航道 / Camarinal 海槛 | 30.0 m | 25.00 m |
| 曼德海峡 | 狭窄咽喉 / 护航编队 | 26.0 m | 22.00 m |
| 多佛海峡 | TSS 航道 / 高密度 | 21.0 m | 18.00 m |

> ⚠ 马六甲的刊载授权吃水 23.80 m **超出**本图深度模型允许的 22.65 m
> （25.0 + 1.15 − 3.5）。应用不再把刊载值判成 NO-GO，而是把滑块限幅到物理上限
> 并在面板上显式提示该冲突。见 `src/lib/nautical.ts` `depthEnvelope()`。

通行量、日均与船型构成来自 IMF PortWatch 实时接口（苏伊士实测 19,787 次/年 = 54.2 次/日）。
锚地队列数、等待时长由等待矩阵推导，**不是实测锚泊数**。

## 数据可信度原则

项目现在的硬规则：**每个数字要么可追溯到公开来源，要么在界面上显式标注为演示情境。**

| 级别 | 含义 | 界面标记 |
| --- | --- | --- |
| A · 实测 | 每次打开页面实时拉取 | 绿点 / `PORTWATCH` / `AIS LIVE` |
| B · 固化 | 从公开源一次性提取后写入代码 | 文档标注出处 |
| C · 推导 | 用 A/B 级数据按公开工程方法计算 | `EST` |
| D · 演示 | 手写常量或确定性伪随机 | `SCENARIO` / `DEMO FLEET` / `STANDING NOTES` / `NOTES` |

上一轮审查修复的具体缺陷（全部有回归测试或 e2e 断言）：

- **GIBS 四个海洋图层从未渲染过** —— `URLSearchParams` 把 `{bbox-epsg-3857}` 编码成
  `%7B…%7D`，GIBS 回 200 + ServiceExceptionReport。当时只查状态码所以误报通过。
- **比例尺差 2 倍** —— `156543.03392` 是 256px 瓦片常量，MapLibre 用 512px。
- **反向航线 18,348 NM** —— 贸易航道 via 点单向存储导致折返，现双向均 7,862 NM。
- **排队模型退化成常量** —— 编造的 `capacityPerDay` 使所有节点 ρ 钉在 0.97 上限。
- **队列三处不一致** —— 手写副本漂移，现统一由 `queueStats()` 从矩阵推导。
- **`?gate=toString` 白屏** —— `in` 命中原型链，现用 `Object.hasOwn` + 根 ErrorBoundary。
- **AIS 53% 船型误分类** —— 客船/拖轮/引航船被涂成集装箱船，现返回 `other`。

## 核心交互

- **海图为主体**：地图铺满中栏。苏伊士与巴拿马的中心线取自 OSM 实测水道几何
  （way 5038117 / 925360882），放大后与真实河岸重合。
- **FLOW 通航态势**：船型着色、路点、矢量底图、锚地包络、流向箭头、AIS 实时船位。
  叠加 OpenSeaMap 航海符号（浮标/灯标/分隔带），z10 以上可见。
- **BATHY 水深**：EMODnet（欧洲海域）/ GEBCO（全球）水深色带，联动右侧 UKC 剖面。
- **QUEUE 锚地压港**：按等待时长热力聚集，矩阵按船型 × 等待区间拆分。
- **RECON 封锁推演**：长赐号 2021 搁浅时间轴回放，滞留圈层与积压曲线同步。
- **TSS 分道通航带**：按 IMO Ships' Routeing 的车道宽度与分隔带宽度生成双向车道多边形。
- **航线规划 + ETA**：11 个港口两两组合，经 6 条贸易航道，输出距离/航时/候泊/ETA。
- **LIVE AIS**：接入 Digitraffic（波罗的海，约 876 艘真实船舶），60 秒刷新，船点可点击。
- **轨迹回放**：Digitraffic 不提供历史，因此回放基于本会话实际观测到的位置累积。
- **CHART PROBE**：拖动吃水与航速滑杆，实时算 `UKC = 水深 + 潮位 − 吃水 − squat`。
- **WORLD 全球海图**：按 `5` 切换到总览，点击节点下钻。

快捷键：`1`/`2`/`3`/`4`/`5` 切换五个视图，焦点在输入控件时忽略。

## 数据源

### 无凭证可用（全部实测）

| 来源 | 用途 |
| --- | --- |
| [IMF PortWatch](https://portwatch.imf.org/) | 年通行量、日均、船型构成 |
| [NASA GIBS](https://www.earthdata.nasa.gov/eosdis/science-system-description/eosdis-components/gibs) | SST / 海温异常 / 叶绿素 / 气溶胶 |
| [Open-Meteo](https://open-meteo.com/)（含 Marine） | 风、气温、能见度、浪高、浪向、周期 |
| [NOAA NDBC](https://www.ndbc.noaa.gov/) | 浮标观测（经 Pages Function 代理，上游无 CORS） |
| [NOAA CO-OPS](https://tidesandcurrents.noaa.gov/) | 潮汐（仅 Balboa 有站） |
| [USGS FDSN](https://earthquake.usgs.gov/fdsnws/event/1/) | M4.5+ 地震 |
| [Digitraffic AIS](https://www.digitraffic.fi/en/maritime/) | 波罗的海实时船位与静态资料 |
| [OpenFreeMap](https://openfreemap.org/) / OSM | 矢量底图 |
| [OpenSeaMap](https://www.openseamap.org/) | 航海符号 |
| [EMODnet](https://emodnet.ec.europa.eu/en/bathymetry) / [GEBCO](https://www.gebco.net/) | 水深 |

### 需要付费或凭证（已实测不可直接用）

| 来源 | 实测结果 |
| --- | --- |
| AISHub 免费档 | HTTP 200 但**内容为空** |
| aisstream.io | 需 WebSocket key |
| MarineTraffic / GFW / BarentsWatch | 401 |

**这是硬约束**：全球实时船位无法用免费源实现。当前实时覆盖仅波罗的海，占全球船队 <1%。
`src/data/aisAdapter.ts` 已定义好商业代理的规范接口，拿到凭证即可接入；
见 [docs/AUDIT-GUIDE.md](docs/AUDIT-GUIDE.md) 第 5 节。

## 部署

```bash
npm run build
npm run deploy     # wrangler pages deploy dist --project-name=canalpulse
```

- `wrangler.jsonc` → `pages_build_output_dir: dist`
- `public/_routes.json` → 只让 `/api/*` 进 Functions，静态资源不经过函数
- `public/_headers` → 哈希资源一年 immutable，HTML 外壳不缓存
- `functions/api/ndbc.ts` → 唯一的 Pages Function，35 行 NDBC 代理

MapLibre 6 的 worker 用 `?worker&url` + `setWorkerUrl()` 解决 bundler 路径问题。

## 项目结构

```
src/
  data/            静态数据与上游适配器（不含 React）
    chokepoints.ts   8 个咽喉的全部数据（注意其中的 D 级字段）
    portwatch.ts     PortWatch 适配器 + 派生指标
    liveAis.ts       Digitraffic 适配器 + 船型分类
    tides.ts         NOAA CO-OPS（仅 Balboa）
    oceanLayers.ts   6 个海洋图层定义
    oceanObservations.ts  NDBC 定宽报文 + USGS
    fleet.ts         确定性沙盒船队（D 级）
    blockade.ts      长赐号事件（B 级）
    aisAdapter.ts    商业 AIS 代理规范接口（未启用）
  lib/             纯函数领域逻辑（测试集中在这里）
    nautical.ts      UKC：Barrass squat、PIANC 最小富余、depthEnvelope
    voyage.ts        大圆距离、M/D/1 排队、贸易航道、orientRoute
    queueStats.ts    由等待矩阵推导队列统计（单一数据源）
    waterwayCapacity.ts  通行能力与通行机制
    tss.ts           TSS 车道几何
    geo.ts           haversine、航段插值、方位、圆域
    use*.ts          取数 hooks
    trackRecorder.ts 本地航迹累积与回放
    mapStyle.ts      深色海图样式
  components/      UI（MapCanvas.tsx 约 1,540 行，23 处 addLayer）
  App.tsx          状态编排
tests/             99 个用例，纯函数，无组件测试
functions/api/     Cloudflare Pages Function
scripts/           端到端实测脚本（提交进仓库）
docs/              DATA-PROVENANCE.md + AUDIT-GUIDE.md
```

## 已知边界

- **MapLibre 6 需要 WebGL2**；无 WebGL2 时显示备用底纹。
- **航道几何精度**：苏伊士（40 点）、巴拿马（44 点）为 OSM 实测；其余 6 个咽喉是
  手工控制点，z12 以上放大可能与真实水道有偏差。
- **EMODnet 只覆盖欧洲海域**，苏伊士/博斯普鲁斯用它，其余用 GEBCO；GEBCO 陆地高程
  是近白色，已做全去饱和处理避免粉紫色泛出。
- **OpenSeaMap z10 以下不渲染**：低缩放瓦片是整片色块而非点符号，会污染海图。
- **实时 AIS 仅波罗的海**，全球需付费（见上）。
- **`capacityPerDay` 是发布上限的估计**（苏伊士 97/日、巴拿马 36/日），
  非官方逐日通报，因此候泊时长的绝对值不可靠。
- **`MapCanvas.tsx` 1,542 行 / 17 个 useEffect**，是最大的单文件，属已知技术债。
- **无组件/Hook 测试**，UI 回归依赖 `npm run verify` 的端到端断言。
- 数据源可用性取决于网络与 CORS，断网时保留底图与本地几何图层。

## 许可与来源

底图 © OpenStreetMap contributors，经 OpenFreeMap 分发。
航道符号 © OpenSeaMap。水深 © EMODnet / GEBCO。海洋遥感 © NASA GIBS。
船位 © Digitraffic（Fintraffic）。通行量 © IMF PortWatch。
