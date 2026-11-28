# 数据来源契约（DATA-PROVENANCE）

> 本文档是审计入口。CanalPulse 界面上每一个数字，都能在下面找到它属于哪一级来源。
>
> **审计者最需要先知道的一件事**：这个项目里同时存在"真实公开数据"和"演示情境数据"，
> 两者在同一屏上并存，只是标注不同。任何看起来像实时值的读数，请先在下表定位它的等级，
> 再判断它是否可用于你的结论。

## 为什么需要这份文档

上一轮审查发现的最严重问题不是功能缺失，而是**界面在展示手写常量却不说明来源**：
队列数字有三处互相矛盾的值（霍尔木兹 57/54、直布罗陀 35/38、曼德 38/41），
应用把马六甲刊载的授权吃水 23.8m 自己判成 NO-GO，
以及四个 NASA GIBS 海洋图层因 URL 编码错误从未渲染过——而当时的"验证"只查了
HTTP 200，GIBS 对错误请求同样返回 200。

那批问题已修复，但**根因是缺少一份把"来源"写死下来的文档**。这份文档就是那个约束。

## 来源分级

| 级别 | 含义 | 审计含义 |
| --- | --- | --- |
| **A · 实测** | 每次打开页面都从公开服务实时拉取，可复现验证 | 可信，但受上游可用性影响 |
| **B · 固化** | 从公开数据源一次性提取后写入代码（附出处） | 可信，但不会自动更新 |
| **C · 推导** | 用 A/B 级数据按公开工程方法计算得出 | 可信度取决于模型假设，界面上标注 EST |
| **D · 演示** | 手写常量或确定性伪随机生成，**不代表现实** | **不得用于任何现实结论** |

界面上的 DA 级内容会带 `SCENARIO`、`DEMO FLEET`、`STANDING NOTES`、`NOTES / 静态说明`
等标记。若你发现某个 D 级数字没有这类标记，那是一个需要报告的缺陷。

## 逐字段对照表

### A 级 · 实时拉取

| 字段 / 界面元素 | 上游 | 端点 | 备注 |
| --- | --- | --- | --- |
| 咽喉年通行量、日均通行、船型构成 | IMF PortWatch | `services9.arcgis.com/.../PortWatch_chokepoints_database/FeatureServer/0/query` | CORS 开放；28 条记录，匹配 8 个咽喉 |
| 海表温度 / 海温异常 / 叶绿素 / 气溶胶 | NASA GIBS WMS | `gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi` | 见下方"GIBS 陷阱" |
| NDBC 浮标（风、浪、水温、气压） | NOAA NDBC | 经 `functions/api/ndbc.ts` 同源代理 | NDBC 不发 CORS 头，必须代理 |
| 地震事件 M4.5+ 24h | USGS FDSN | `earthquake.usgs.gov/fdsnws/event/1/query` | |
| 风、气温、能见度 | Open-Meteo | `api.open-meteo.com/v1/forecast` | |
| 浪高、浪向、周期 | Open-Meteo Marine | `marine-api.open-meteo.com/v1/marine` | 部分内海无格点，回落本地值并标 `MODEL` |
| 潮汐（仅巴拿马 Balboa） | NOAA CO-OPS | `api.tidesandcurrents.noaa.gov` | 其余 7 个咽喉**无免费源**，显式报 `unavailable` |
| 实时船位（波罗的海） | Digitraffic | `meri.digitraffic.fi/api/ais/v1/locations` | 约 876 艘；无 key、CORS 开放 |
| 船舶静态资料（船名/呼号/目的港/吃水） | Digitraffic | `.../ais/v1/vessels` | |
| 矢量底图 | OpenFreeMap / OSM | OpenFreeMap 样式 | |
| 航海符号（浮标/灯标/分隔带） | OpenSeaMap | `tiles.openseamap.org/seamark/{z}/{x}/{y}.png` | z10 以下不渲染，见"已知边界" |
| 水深色带 | EMODnet WMS / GEBCO WMS | 各自 `ows` / `mapserv` 端点 | EMODnet 仅欧洲海域，其余用 GEBCO |

### B 级 · 固化数据

| 字段 | 来源 | 位置 |
| --- | --- | --- |
| 苏伊士运河航道中心线（40 点） | OSM way 5038117 | `src/data/chokepoints.ts` `route` |
| 巴拿马运河航道中心线（44 点） | OSM way 179053882 | 同上 |
| 长赐号搁浅事件时间轴 | Reuters 时间线 + SCA 通告 | `src/data/blockade.ts` |
| 各咽喉控制深度 / 授权吃水 / 最小 UKC | 主管机关刊载值（SCA、ACP、IMO 等） | `src/data/chokepoints.ts` `depth` |
| 通行能力上限 | SCA 97/日、ACP 36/日、土耳其海峡 140/日 | `src/lib/waterwayCapacity.ts` |
| TSS 车道宽度与分隔带宽度 | IMO Ships' Routeing 各卷 | `src/lib/tss.ts` `TSS_SPECS` |

### C 级 · 推导

| 界面读数 | 推导方式 | 代码位置 |
| --- | --- | --- |
| `IN WATERWAY · EST` | 日均通行 × 过境时长（天） | `src/data/portwatch.ts` `deriveSummaryMetrics` |
| 队列数、平均等待、最长等待 | 由等待矩阵按桶中点加权求得 | `src/lib/queueStats.ts` |
| UKC / SAFE·CAUTION·NO-GO | `控制水深 + 潮位 − 吃水 − squat` | `src/lib/nautical.ts` `computeUkc` |
| squat | Barrass II：`Cb·V²/100`（开阔）/ `Cb·V²/50`（受限） | `src/lib/nautical.ts` `squatBarrass` |
| 水道最大可通吃水 | `控制水深 + 潮位 − 最小 UKC` | `src/lib/nautical.ts` `depthEnvelope` |
| 候泊时长 | M/D/1：`ρ/(2μ(1−ρ))`，仅运河/船闸 | `src/lib/voyage.ts` `queueHours` |
| 航线距离 | 大圆分段求和（经贸易航道 via 点） | `src/lib/voyage.ts` `planVoyage` |
| 吃水富裕水深最小要求 | PIANC：开阔 5% / 受限 3% / 运河 1.5% | `src/lib/nautical.ts` `MIN_UKC_FRACTION` |

### D 级 · 演示（不代表现实）

| 界面内容 | 性质 | 位置 |
| --- | --- | --- |
| 沙盒船队：船名、IMO、MMSI、呼号、旗号 | 确定性伪随机生成 | `src/data/fleet.ts` `generateFleet` |
| 等待矩阵 `queueMatrix` | 手写常量（每节点 4×4） | `src/data/chokepoints.ts` |
| 锚地容量与利用率 `anchorages[].utilization` | 手写常量 | 同上 |
| `summary.active`（底部条 TRAFFIC） | 手写常量 | 同上 |
| 迷你折线 `spark` | 手写数组 | 同上 |
| 各节点 `status`（FLOWING / CONGESTED 等） | 手写字符串 | 同上 |
| 通告 `bulletin`（底部 NOTES 滚动条） | 手写文本 | 同上 |
| `WATCHLIST / STANDING NOTES` 三条 | 手写编辑内容，标 `REF` | `src/components/ChokepointRail.tsx` |
| 封锁推演中的积压曲线 | 按 13 个积压日插值的示意序列 | `src/data/blockade.ts` |
| 编队沙盒（ConvoyDock）全部行为 | 纯前端模拟 | `src/components/ConvoyDock.tsx` |

**审计提示**：`summary.pressure`、`summary.changePct`、`summary.throughput`、
`anchorageUtilization` 这四个字段仍是手写常量，但**当前没有任何 UI 引用它们**
（`grep -rn "summary.pressure" src/ --include=*.tsx` 返回 0）。它们属于待清理的死数据，
不构成误导风险，但列为技术债。

另外，`deriveSummaryMetrics()` 曾额外返回一个 `queue`（`在航量 × 0.9`）与两个船型占比，
但 PortWatch 数据集**完全没有**等待/延误/队列/停留字段（已对照 FeatureServer schema 确认），
所以那个 0.9 系数没有任何依据。该字段与两个占比已删除，队列数据只来自等待矩阵。

## 三个必须知道的实现陷阱

这三个都是审计中实际发生过误判的地方，保留在此以便复核。

### 1. GIBS 的 BBOX 必须是未编码的字面量

MapLibre 对瓦片 URL 做**纯字符串替换**，`{bbox-epsg-3857}` 必须以字面量形式到达。
`URLSearchParams` 会把花括号编码成 `%7B…%7D`，GIBS 认不出，返回 **HTTP 200 + ServiceExceptionReport**
而不是图片——所以"状态码 200"不能证明图层可用。

实测对比（本机，2026-11）：

```
BBOX=-20037508.34,-20037508.34,20037508.34,20037508.34  → 200  image/png   29,633 B
BBOX=%7Bbbox-epsg-3857%7D                                → 200  text/xml      436 B
```

正确做法见 `src/components/MapCanvas.tsx` `oceanTileUrl()`：手工拼接查询串，BBOX 放最后且不编码。
验证方式必须是**画面像素变化**，见 `scripts/verify-chart.mjs` 的截图对比。

### 2. MapLibre 用 512px 瓦片，比例尺常量是 256px 的一半

`156543.03392` 是赤道周长除以 **256px**。MapLibre GL 渲染 512px 瓦片，
因此在给定 zoom 下每 CSS 像素代表的地面距离是该常量算出值的一半。
用 256px 常量会让所有比例尺显示为真实距离的 **2 倍**。

正确值：`156543.03392 / 2 = 78271.51696`，见 `src/lib/useChartProbe.tsx`。

### 3. AIS 船型码无法区分集装箱与散货

ITU-R M.1371 中 `70` 是"cargo, all ships of this type"，`80` 是"tanker"。
没有任何字段区分集装箱船 / 散货船，也没有区分 VLCC / LR1。
实测波罗的海 876 艘的真实分布：

```
70 Cargo 33.2%   60 Passenger 17.0%   80 Tanker 13.5%   52 Tug 10.8%
90 Other  7.3%   50 Pilot     7.0%    0  Not available 2.3%
```

因此 `src/data/liveAis.ts` 的 `classify()` 只对 70–89 做有依据的推断，
其余一律返回 `other`——**不猜成集装箱船**。旧实现把非货船全归为 container，
导致 53% 的船被错误着色并套用了集装箱船的吃水与方形系数。

## 这份文档的维护规则

- 新增任何数据字段时，必须在上表登记它的等级与来源。没有登记的数字不得进入 UI。
- 从 A/B/C 级降级为 D 级（例如上游下线后改用本地常量）时，必须同步改标注与本文档。
- 本文档中的"实测"结论都附带可复现的方式；修改相关代码后应重新跑 `npm run verify`。
