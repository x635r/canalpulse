# canalpulse · 交接状态（HANDOFF.md）

> 跨会话、跨 Harness 的唯一状态凭据。**提交进 git，不要加进 .gitignore。**
> 会话结束 / 换 Harness / 里程碑完成时**覆写**，全文 40 行以内。
> 模板：`D:/dev/docs/templates/HANDOFF.md`

## 当前进度

审查报告提出的 4 项 P0 + 8 项数据可信度缺陷已全部修复并部署。
线上：https://canalpulse.pages.dev （本次预览：https://7b5f66e4.canalpulse.pages.dev）
提交：`5583c61`（P0 与数据修复）、`40968d9`（源计数与 URL 参数）

核心原则已落到代码里：每个数字要么可追溯到公开来源，要么显式标注为演示情境。

## 已验证通过

| 命令 | 结果 |
| --- | --- |
| `npx vitest run` | 99 passed（8 文件） |
| `npm run build` | 通过 |
| `node scripts/verify-chart.mjs <url>` | **10/10**，dev 与线上均通过 |
| `node scripts/diagnose-feeds.mjs <url>` | FEEDS 03/03，上游 5 个 200 |

关键实测数字（真实测量，非推断）：
- GIBS 瓦片 29,633 B 真实 PNG；开关 SST 合成帧差约 34 KB
- 比例尺 130.59 px × 283.29 m/px = 36,995 m（真值 37,040 m，比值 0.9988）
- 鹿特丹↔新加坡双向均 7,862 NM
- 苏伊士 ρ = 0.557（通行能力 97/日，日均 54.2）

## 阻塞问题

- **全球 AIS 需要付费**。已实测：AISHub 免费返回空、aisstream 需 key、
  MarineTraffic/GFW/BarentsWatch 均 401。免费可用的只有 Digitraffic
  （波罗的海，约 876 艘），占全球船队 <1%。代理层未写，等账号。
- `capacityPerDay` 用的是发布上限（苏伊士 97、巴拿马 36），是估计值，
  非官方逐日通报。
- 数据层仍是 8 个硬编码 chokepoint，全球骨架尚未开始。

## 下一步

1. 全球骨架：接入 IMF PortWatch 的 1,380 港口 + 海底电缆几何，重构为实体流
2. 矢量等深线管线（GEBCO WFS → tippecanoe → MVT），替代当前 256px 栅格
3. 船舶静态资料补全（AIS 只有 MMSI，无法区分集装箱/散货）

## 上次会话

- 日期：2026-11-28
- Harness / 模型：ZCode · opencode-go-responses/deepseek-v4.1-flash
- 备注：审查报告复核 → 12 项修复 → 部署 → 10/10 实测通过
