# 审计指南（AUDIT-GUIDE）

> 面向接手代码的审计者/评审者。目标：在不熟悉项目的前提下，30 分钟内能自己跑起来、
> 复现结论、并判断哪些数字可信。

## 1. 五分钟上手

```bash
cd canalpulse
node -v            # 需要 >= 22.13
npm ci             # 若离线环境，node_modules 已就绪，跳过这一步
npm run test       # 99 个单元测试，约 2 秒
npm run build      # tsc -b && vite build，约 2 秒
npm run dev        # http://localhost:5173
```

**本机无外网时**：`node_modules/` 已完整，不要删除也不要 `npm install`。
所有依赖都已在 `package-lock.json` 中锁定。

### 一键端到端验证

```bash
npm run dev            # 一个终端
npm run verify         # 另一个终端，10 项浏览器实测
```

`scripts/verify-chart.mjs` 用无头 Edge + CDP 驱动真实浏览器，逐项断言：

| 检查项 | 断言什么 |
| --- | --- |
| P0-2 | `?gate=toString` 不白屏（原型链键不会崩） |
| — | MapLibre 样式加载完成 |
| P0-1 | GIBS 栅格**改变合成画面**（不是只看 200） |
| P0-1 | 瓦片模板保留字面量 `{bbox-epsg-3857}` |
| P0-1 | GIBS 响应体是真实 PNG 且 > 5KB |
| P0-4 | 比例尺条宽与标签误差 < 25% |
| T-1 | 不存在 `06:42:18Z` / `05 / 05` 这类硬编码假时钟 |
| T-2 | 队列读数来自单一数据源 |
| T-3 | 马六甲不会把自己的授权吃水判成 NO-GO |
| — | 控制台无未捕获错误 |

跑生产构建时加 `?debug=1`（脚本已自动处理），否则 `window.__canalMap` 不会暴露。

### 上游故障定位

```bash
node scripts/diagnose-feeds.mjs https://canalpulse.pages.dev
```

输出实际请求的每个上游、状态码、以及页面上 FEEDS 计数对应的源。
用于区分"某个上游挂了"与"页面计数逻辑错了"——这两者在只看到 `03 / 05` 时无法分辨。

## 2. 代码结构

```
src/
  data/            静态数据与上游适配器（不含 React）
    chokepoints.ts   8 个咽喉的全部数据（约 1,300 行，注意 D 级字段）
    portwatch.ts     IMF PortWatch 适配器 + 派生指标
    liveAis.ts       Digitraffic AIS 适配器 + 船型分类
    tides.ts         NOAA CO-OPS（仅 Balboa 有站）
    oceanLayers.ts   6 个海洋图层定义
    oceanObservations.ts  NDBC 定宽报文解析 + USGS
    fleet.ts         确定性沙盒船队生成器（D 级）
    blockade.ts      长赐号事件（B 级历史事实）
    aisAdapter.ts    商业 AIS 代理的规范接口（当前未启用）
  lib/             纯函数领域逻辑（测试覆盖集中在这里）
    nautical.ts      UKC 引擎：Barrass squat、PIANC 最小富余、depthEnvelope
    voyage.ts        航线距离、M/MD/1 排队、贸易航道、orientRoute
    queueStats.ts    由等待矩阵推导队列统计（单一数据源）
    waterwayCapacity.ts  通行能力与通行机制
    tss.ts           TSS 车道几何构建
    geo.ts           haversine、航段插值、方位、圆域
    use*.ts          取数 hooks（weather/ais/ocean/portwatch/tide/url/chartprobe）
    trackRecorder.ts 本地航迹累积与回放
    mapStyle.ts      深色海图样式
  components/      UI
    MapCanvas.tsx    1,542 行，17 个 useEffect，23 处 addLayer，是最大的单文件
    ChartStage.tsx   海图容器 + 模式切换 + HUD
    RightRail.tsx    压港矩阵 / UKC 剖面 / 封锁档案
    ...
  App.tsx          状态编排（350 行）
tests/             99 个用例，全部是纯函数，无组件测试
functions/api/     Cloudflare Pages Function（仅 ndbc 代理，35 行）
scripts/           实测脚本（非构建产物，提交进仓库）
docs/              本文档 + 数据来源契约
```

### 关键设计决策

- **纯函数与 UI 分离**：所有可计算的领域逻辑在 `lib/`，全部有测试；UI 只做编排。
- **单一数据源**：队列统计只从 `queueMatrix` 推导（`queueStats.ts`）。
  历史上 `summary.queue` 等三个字段是手写副本，已经漂移到三处不一致，现已删除并用类型防止回归。
- **数据血缘显式化**：D 级数据在 UI 上有明确标记，不依赖 README 里的免责声明。
- **失败可见**：上游失败不再静默回落，而是显式 `SCENARIO` 横幅 + 源计数降级。

## 3. 值得重点审的地方

按"审计收益 / 工作量"排序。

### 3.1 领域正确性（最高价值）

这些是模型假设，代码本身没问题，但假设可以被质疑：

| 位置 | 假设 | 可质疑之处 |
| --- | --- | --- |
| `nautical.ts` `BLOCK_COEFFICIENT` | container 0.65 / bulk 0.82 / lng 0.70 / vlcc 0.85 | 行业典型值，非逐船实测 |
| `nautical.ts` `MIN_UKC_FRACTION` | 开阔 5% / 受限 3% / 运河 1.5% | PIANC 常见做法，各港实际政策不同 |
| `waterwayCapacity.ts` | 苏伊士 97/日、巴拿马 36/日 | 发布上限的估计，非官方逐日通报 |
| `voyage.ts` `queueHours` | M/D/1 排队 | 真实锚泊等待取决于编队调度，非纯随机到达 |
| `voyage.ts` `TRADE_LANES` | 6 条航线的 via 点 | 手工编码的近似路径，非推荐航线 |

### 3.2 数据一致性

已经加了回归测试（`tests/consistency.test.ts`），可以继续扩展的方向：

- 新增咽喉时，`depth` 三个数字必须满足 `chartDepth + tide - minUkc >= authorizedDraft`，
  否则 `depthEnvelope().conflict` 为真（马六甲曾违反此约束）。
- 所有 D 级字段必须在 `docs/DATA-PROVENANCE.md` 有登记。

### 3.3 已知缺陷（未修，明确列出）

| 问题 | 影响 | 位置 |
| --- | --- | --- |
| `MapCanvas.tsx` 1,542 行 / 17 个 useEffect | 维护性差，effect 之间依赖隐式 | 待拆分 |
| 无组件/Hook 测试 | UI 回归只能靠 e2e | `tests/` 仅有纯函数 |
| 死数据字段 | `summary.pressure` 等 4 个字段无 UI 引用 | `chokepoints.ts` |
| 马六甲等 6 个咽喉的航道中心线是手工控制点 | z12 以上与真实水道有偏差 | `chokepoints.ts` `route` |
| 全球 AIS 需要付费 | 免费源仅波罗的海 | 见第 5 节 |
| `capacityPerDay` 是估计值 | 排队时长的绝对值不可靠 | `waterwayCapacity.ts` |

## 4. 如何自行复现关键结论

审计不应只信文档。以下都是可独立复现的。

### 验证比例尺没有 2 倍误差

```js
// 在浏览器控制台（?debug=1）
const m = window.__canalMap
const a = m.unproject([0, 400]), b = m.unproject([200, 400])
// 用 haversine 算 a→b 距离，除以 200 得 m/px
// 再读右下角比例尺：条宽(px) × m/px 应等于标签声明距离
```

实测：130.59 px × 283.29 m/px = 36,995 m，标签为 20 NM = 37,040 m，比值 **0.9988**。

### 验证 GIBS 图层可用

```bash
curl -sD- -o /tmp/t.png "https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=GHRSST_L4_MUR_Sea_Surface_Temperature&FORMAT=image/png&TRANSPARENT=TRUE&WIDTH=256&HEIGHT=256&CRS=EPSG:3857&TIME=2026-11-24&BBOX={bbox-epsg-3857}"
```

把 `{bbox-epsg-3857}` 替换成编码后的 `%7Bbbox-epsg-3857%7D` 重跑，会得到
`200 text/xml` + ServiceExceptionReport，而不是 PNG。这就是曾经误报通过的根因。

### 验证反向航线对称

```bash
npx vite-node -e "..."   # 或直接看 tests/voyage.test.ts 的 orientRoute 用例
```

鹿特丹↔新加坡双向均 **7,862 NM**。修复前反向为 18,348 NM。

### 验证船型分类没有过度猜测

看 `tests/ais.test.ts` 的 `classify` 用例：客船(60)、拖轮(52)、引航(50)、
SAR(51)、其他(90)、渔船(30) 全部断言为 `other`。

## 5. 外部依赖与硬约束

### 无凭证可用的源（全部已验证）

PortWatch、NASA GIBS、Open-Meteo（含 Marine）、USGS、OpenFreeMap、OpenSeaMap、
Digitraffic AIS、EMODnet、GEBCO、NOAA NDBC（需代理）、NOAA CO-OPS。

### 必须付费或申请凭证的源（已验证不可直接使用）

| 源 | 实测结果 |
| --- | --- |
| AISHub 免费档 | HTTP 200 但**内容为空** |
| aisstream.io | 需 WebSocket key |
| MarineTraffic | 401 |
| Global Fishing Watch | 401 |
| BarentsWatch | 401 |

**结论**：全球实时船位无法用免费源实现。当前实时船位仅波罗的海（约 876 艘，占全球 <1%）。
要接全球必须购买 AISHub 会员或 Spire/MarineTraffic 商业授权，并在
`functions/` 下实现凭证代理（`src/data/aisAdapter.ts` 已定义好规范接口）。

### 部署

```bash
npm run build
npm run deploy     # wrangler pages deploy dist --project-name=canalpulse
```

`public/_routes.json` 只让 `/api/*` 进 Functions，静态资源不经过函数。
`public/_headers` 对哈希资源设一年 immutable，HTML 外壳不缓存。

## 6. 审计清单（可直接勾选）

- [ ] `npm run test` 99 通过
- [ ] `npm run build` 无错误
- [ ] `npm run verify` 10/10 通过
- [ ] 抽查 `docs/DATA-PROVENANCE.md` 中任意 3 个 A 级字段，确认代码里确实在 fetch
- [ ] 抽查任意 2 个 D 级字段，确认 UI 上有 `SCENARIO`/`DEMO`/`REF` 之类的标记
- [ ] 确认没有 UI 展示未标注来源的数字（若有，记录为缺陷）
- [ ] 抽查 `tests/consistency.test.ts` 的断言是否真的能捕获漂移
- [ ] 检查 `MapCanvas.tsx` 的 16 个 useEffect 是否有遗漏清理（marker/timer 泄漏）
