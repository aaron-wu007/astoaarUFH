# 记录筛选分页 + 批量出库 设计

- 日期：2026-07-09
- 状态：已定稿，待实现
- 目标：
  1. 记录页三个流水 tab（入库/出库/作废）增加日期预设筛选 + 触底分页，解决大数据量下全量渲染卡顿、无法按时间查找的问题。
  2. 出库页从「扫一个出一个」改造为「连续扫描 → 列表 → 批量出库」，与入库页对称。

## 背景

- App 为 uni-app（App-plus / 东集 UHF PDA），SQLite 持久化（`common/db.js`）。
- `records` 表：`id`(PK), `type`(inbound/outbound/scrap), `epc`, `category_id`, `category_name`, `time`。已有索引 `idx_records_time`、`idx_records_type`。
- `inventory` 表：`epc`(PK), `category_id`, `category_name`, `status`(in/out/scrapped), `inbound_time`, `outbound_time`, `scrap_time`。
- 现状：`records.vue` 的流水 tab 用 `db.getRecords(type)` 一次性返回全部并渲染；`outbound.vue` 用 `db.outboundItem(epc)` 扫一个出一个。

## 已确认决策

1. 日期筛选：**快捷预设**（今天 / 近7天 / 近30天 / 全部），默认「全部」。**不加 EPC 搜索框**。
2. 分页：**触底加载更多**，每页 50 条。
3. 出库：**改成批量**（连续扫描 → 列表显示每个 EPC 当前状态 → 确认后只对「在库」的出库）。

---

## 功能一：记录筛选 + 分页

### 数据层（`common/db.js`）

新增函数（保留现有 `getRecords`，`exportAllData` 仍用它导出全部）：

```
getRecordsPage(type, startTime, limit, offset) -> Promise<rows>
```
- `type`：'inbound' | 'outbound' | 'scrap'（必填）。
- `startTime`：毫秒时间戳，`null`/`0`/`undefined` 表示「全部」（不加时间条件）。
- `limit`、`offset`：分页参数。
- SQL：`SELECT id, type, epc, category_id AS categoryId, category_name AS categoryName, time FROM records WHERE type = ? [AND time >= ?] ORDER BY time DESC LIMIT ? OFFSET ?`
- 仅当 `startTime` 为真时拼接 `AND time >= ?`。

### 页面（`pages/records/records.vue`）

只改三个流水 tab（inbound/outbound/scrap）；库存查询 tab（inventory）保持不变。

**日期预设条**（仅流水 tab 显示）：四个按钮 今天 / 近7天 / 近30天 / 全部，高亮当前选中，默认「全部」。

预设 → `startTime` 计算（在页面用 `Date` 算，App 运行时允许）：
- 今天：本地零点 `d.setHours(0,0,0,0)` 的时间戳。
- 近7天：今天零点 − 6×86400000（含今天共 7 个自然日）。
- 近30天：今天零点 − 29×86400000。
- 全部：`null`。

**分页状态（data）**：
- `dateFilter`：'all' | 'today' | '7d' | '30d'，默认 'all'。
- `recordList`：当前已加载的流水数组。
- `recordOffset`：已加载条数（下次 offset）。
- `PAGE_SIZE = 50`（常量）。
- `recordHasMore`：是否还有更多。
- `recordLoading`：是否正在加载（防重复触发）。

**行为**：
- 切换到流水 tab、或切换日期预设：重置 `recordList=[]`、`recordOffset=0`、`recordHasMore=true`，加载第一页。
- 加载一页：`getRecordsPage(currentTab, startTime, PAGE_SIZE, recordOffset)`；追加到 `recordList`；`recordOffset += 返回条数`；若返回条数 < PAGE_SIZE → `recordHasMore=false`。
- `scroll-view` 加 `@scrolltolower="loadMoreRecords"`；`loadMoreRecords` 在 `recordLoading || !recordHasMore` 时直接 return。
- 列表底部提示：加载中显示「加载中...」，无更多且非空显示「没有更多了」，空显示「暂无记录」。

**不做**：EPC 搜索框；库存查询 tab 的分页（它是按品类聚合，非平铺流水）。

---

## 功能二：批量出库

### 数据层（`common/db.js`）

新增批量出库，与 `inboundItems` 对称（保留现有单个 `outboundItem`）：

```
outboundItems(epcs) -> Promise<{ success:number, failed:number, details:Array, error? }>
```
- 一个事务 `BEGIN/COMMIT`；异常 `ROLLBACK` 并返回 `{success:0, failed:epcs.length, details:[], error:'数据库操作失败'}`。
- 逐个 EPC：
  - 无库存记录 → `failed++`，`details.push({epc, ok:false, reason:'无库存记录'})`
  - `status==='scrapped'` → `failed++`，reason:'已作废'
  - `status==='out'` → `failed++`，reason:'已出库'
  - `status==='in'` → `UPDATE inventory SET status='out', outbound_time=? WHERE epc=?`，并 `addRecordInternal('outbound', epc, item.categoryId, item.categoryName, now)`，`success++`，`details.push({epc, ok:true})`
- `now = Date.now()` 全批统一。

### 页面（`pages/outbound/outbound.vue`）重写

结构参照 `inbound.vue`，但**出库不选品类**（按 EPC 查库存）。

**data**：`scannedList`（`[{epc, status, statusLabel, categoryName}]`）、`isScanning`。

**扫描**（复用入库页的 uhf 用法）：
- `startScan`：`uhf.open` → `uhf.inventoryStart`，回调里取 `data[0].id` → `handleEpc(epc)`。
- `handleEpc(epc)`：按 `epc` 去重（已在 `scannedList` 则忽略）；`await db.getInventoryByEpc(epc)` 取状态；push `{epc, status, statusLabel, categoryName}`（状态映射：in→在库、out→已出库、scrapped→已作废、无记录→无记录）；`uhf.playSound`。
- `stopScan`：`uhf.inventoryStop` → `uhf.close`。
- `removeEpc(idx)` / `clearList()`。

**确认批量出库**：
- 若扫描中先 `stopScan`。
- `uni.showModal` 确认「将扫描到的 N 个标签中的在库标签出库？」（可显示其中在库数量）。
- 确认 → `db.outboundItems(scannedList.map(x=>x.epc))` → 若 `error` toast 错误；否则 toast「成功出库 X 个，跳过 Y 个」→ `clearList()`。

**UI**：扫描列表每项显示 EPC + 状态徽标（在库绿色 / 已出库灰 / 已作废红 / 无记录灰）；顶部「已扫描: N 个」+ 清空；底部「开始扫描 / 停止扫描」+「确认批量出库」（列表空时禁用）。

---

## 影响面 / 改动清单

| 文件 | 改动 |
|---|---|
| `common/db.js` | 新增 `getRecordsPage`、`outboundItems`，并在 `module.exports` 导出 |
| `pages/records/records.vue` | 流水 tab 加日期预设条 + 触底分页；库存 tab 不变 |
| `pages/outbound/outbound.vue` | 重写为批量扫描出库 |

不改动：`pages.json`、表结构（无迁移）、库存查询 tab、入库页、盘点页、设置页。

## 明确不做（YAGNI）

- 记录页 EPC 搜索框、自定义日期选择器（只做 4 个预设）。
- 库存查询 tab 的分页。
- 出库关联操作员/单据号。
- 删除现有单个 `outboundItem`（保留作为原语，UI 不再直接用）。

## 验证要点

- 记录：切到入库/出库/作废 tab，默认「全部」显示最近 50 条；触底能继续加载；切「今天/近7天/近30天」只显示对应时间段并可分页；空时段显示「暂无记录」。
- 批量出库：连续扫描多个标签，列表正确显示各自状态；确认后在库的成功出库、其它跳过并计数正确；出库后库存查询/记录页数据同步更新。
- 纯逻辑（日期预设 → startTime 换算）可在页面内自测；DB 与扫描相关部分真机验证。
