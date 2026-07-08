# 库存数据备份（导入/导出）设计

- 日期：2026-07-08
- 状态：已定稿，待实现
- 目标：在 UHF 库存管理 App 中增加数据的**导出到文件**与**从文件导入**功能，导入时已存在的记录不重复导入。

## 1. 背景与数据模型

App 为 uni-app（App-plus / 安卓 PDA），数据持久化在 SQLite（`common/db.js`），三张表：

| 表 | 主键 | 字段 |
|---|---|---|
| `categories` | `id` | id, code, name, notes, create_time |
| `inventory` | `epc` | epc, category_id, category_name, status(in/out/scrapped), inbound_time, outbound_time, scrap_time |
| `records` | `id` | id, type(inbound/outbound/scrap), epc, category_id, category_name, time |

## 2. 已确认的决策

1. **导出范围**：完整备份（三张表全部导出），等于一份可跨设备迁移/恢复的备份。
2. **文件格式**：JSON。
3. **导入来源**：App 内备份目录列表（不使用系统文件选择器）。
4. **去重/冲突策略**：主键已存在则**跳过**（保留本地数据，不覆盖），符合“已经有的记录不用重复导入”。
5. **导出后**：同时提供“分享/发送”按钮（尽力而为），并**显示完整文件路径**（保底）。
6. **UI 位置**：嵌入「设置」页，用弹窗实现；**不新增页面、不改 `pages.json`**。

## 3. 文件格式

单个 JSON 文件，字段用 camelCase，与 `db.js` 中 `getCategories/getInventory/getRecords` 返回结构一致（导出零转换）：

```json
{
  "format": "uhf-backup",
  "version": 1,
  "exportTime": 1720400000000,
  "counts": { "categories": 3, "inventory": 120, "records": 200 },
  "categories": [
    { "id": "c_...", "code": "CAT-001", "name": "螺丝", "notes": "", "createTime": 0 }
  ],
  "inventory": [
    { "epc": "E200...", "categoryId": "c_...", "categoryName": "螺丝", "status": "in", "inboundTime": 0, "outboundTime": null, "scrapTime": null }
  ],
  "records": [
    { "id": "r_...", "type": "inbound", "epc": "E200...", "categoryId": "c_...", "categoryName": "螺丝", "time": 0 }
  ]
}
```

- `format` + `version`：导入时校验，防止导入非本 App 文件；`version` 预留未来结构升级。
- `counts`：冗余计数，便于导入前快速预览，无需完整解析统计。

## 4. 模块划分（职责隔离）

### 4.1 `common/db.js`（新增两个纯数据函数）

- `exportAllData()` → `Promise<{ categories, inventory, records }>`
  - 复用现有查询：`getCategories()`、`getInventory()`（含全部状态）、`getRecords()`（无 type，返回全部）。

- `importData(data)` → `Promise<{ categories:{added,skipped}, inventory:{added,skipped}, records:{added,skipped} }>`
  - **去重实现**（要拿到准确的新增/跳过计数，而 `plus.sqlite` 不返回 rowsAffected）：
    1. 先各查一次主键集合：`SELECT id FROM categories`、`SELECT epc FROM inventory`、`SELECT id FROM records`，放进三个 `Set`。
    2. 遍历导入数据的每条：主键已在 Set 中 → `skipped++`（不写库，保留本地）；否则 `INSERT`（同时把新主键加入 Set，防止导入文件内自身重复）并 `added++`。
    3. 全程一个事务 `BEGIN/COMMIT`；`INSERT` 语句仍用 `INSERT OR IGNORE` 兜底。
    4. 任何异常 → `ROLLBACK` 并抛出。
  - 导入顺序：categories → inventory → records（保证品类先于引用它的库存/记录，语义上更自然；因无外键约束，顺序不强制但按此实现）。

### 4.2 `common/backup.js`（新建，只管文件与 JSON，基于 `plus.io`）

- `BACKUP_DIR = '_doc/uhf_backups/'`
- `buildExportJson(data)` → 组装含 `format/version/exportTime/counts` 的对象并 `JSON.stringify`。
  - 注意：`exportTime` 由调用方（页面）传入 `Date.now()`，`backup.js` 内不直接依赖时间源，便于测试。
- `writeBackupFile(filename, contentString)` → `Promise<absolutePath>`：
  - `plus.io.resolveLocalFileSystemURL('_doc/')` → `getDirectory('uhf_backups', {create:true})` → `getFile(filename,{create:true})` → `createWriter` → `write`。
  - resolve 返回 `fileEntry.fullPath` / 通过 `plus.io.convertLocalFileSystemURL` 得到可展示的绝对路径。
- `listBackupFiles()` → `Promise<Array<{name, path, size, mtime}>>`：
  - 解析 `uhf_backups/` 目录，`DirectoryReader.readEntries`，过滤 `.json`，对每个 `fileEntry` 取 `getMetadata`（size、modificationTime），按 mtime 倒序。目录不存在时返回空数组。
- `readBackupFile(path)` → `Promise<string>`：`resolveLocalFileSystemURL` → `fileEntry.file` → `plus.io.FileReader.readAsText(file,'utf-8')`。
- `parseBackup(text)` → `object`：`JSON.parse` + 校验 `format==='uhf-backup'` 且三个数组字段存在；不合法则 `throw`。
- `shareBackupFile(absolutePath)` → 系统分享（见 §6）。

### 4.3 `pages/setting/setting.vue`（改）

- 新增一个「数据备份」`section`，含两个按钮：**导出备份**、**导入备份**。
- 新增三个弹窗（复用现有 `.dialog-mask/.dialog` 样式）：
  1. **导出结果弹窗**：显示三表条数、完整文件路径、[分享/发送] [关闭]。
  2. **备份列表弹窗**：列出 `uhf_backups/` 下的 `.json`（文件名 + 大小 + 修改时间，时间倒序）；空则显示「暂无备份文件」。点某项进入下一步。
  3. **导入确认弹窗**：显示所选文件的 品类/库存/记录 条数 + [确认导入] [取消]；确认后调用 `db.importData` 并弹「新增 X / 跳过 Y（已存在）」分表结果。

## 5. 交互流程

**导出**
1. 点「导出备份」→ `db.exportAllData()` → `backup.buildExportJson(data)` → `backup.writeBackupFile(filename, json)`。
2. 文件名：`uhf_backup_YYYYMMDD_HHmmss.json`。
3. 成功 → 导出结果弹窗（条数 + 路径 + 分享）。

**导入**
1. 点「导入备份」→ `backup.listBackupFiles()` → 备份列表弹窗。
2. 选文件 → `backup.readBackupFile` → `backup.parseBackup` → 导入确认弹窗（预览条数）。
3. 确认 → `db.importData(parsed)` → 结果弹窗。

## 6. 文件存放与分享

- 存放目录：`_doc/uhf_backups/`（App 文档目录，卸载前持久保留）。
- 展示路径：用 `plus.io.convertLocalFileSystemURL('_doc/uhf_backups/xxx.json')` 转为绝对路径显示，保证用户能用文件管理器/USB 找到并跨设备拷贝（**保底跨设备手段**）。
- 分享（尽力而为，失败不影响导出成功）：
  1. 优先 `plus.share.sendWithSystem({ type:'file', filePaths:[absPath] })`（若当前基座/机型支持）。
  2. 失败 → 尝试安卓 `ACTION_SEND` intent（`plus.android`，走 App 已配置的 FileProvider）。
  3. 再失败 → toast 提示“分享不可用，请按路径手动拷贝文件”，路径已在弹窗中展示。

## 7. 错误处理

- 读文件失败 / `JSON.parse` 失败 / `format` 不匹配 → toast「文件无效或已损坏」，不进入任何写库。
- 导入事务中任意异常 → `ROLLBACK`，toast「导入失败」，本地数据保持不变（不留半份数据）。
- 导出写文件失败 → toast「导出失败」。
- 备份目录为空 → 列表弹窗显示「暂无备份文件」。

## 8. 影响面 / 改动清单

| 文件 | 改动 |
|---|---|
| `common/db.js` | 新增 `exportAllData`、`importData`，并在 `module.exports` 导出 |
| `common/backup.js` | 新建：文件读写、列目录、解析、分享 |
| `pages/setting/setting.vue` | 新增「数据备份」section + 3 个弹窗 + 对应方法/data |

不改动：`pages.json`、tabBar、其他页面、数据库表结构（无迁移）。

## 9. 明确不做（YAGNI）

- 不支持 CSV/Excel。
- 不支持覆盖式导入 / 合并冲突解决 UI（固定“跳过已存在”）。
- 不支持系统文件选择器选任意路径（只在 App 备份目录内列选）。
- 不新增独立页面。
- 不支持选择性导出（只导某一张表/某品类）。
- 不支持删除备份文件的管理功能（本期不做，如需可后续加）。

## 10. 验证要点

- 导出后文件确实生成在 `_doc/uhf_backups/`，路径可在弹窗看到。
- 两台设备：A 导出 → 拷贝文件到 B 的备份目录 → B 导入，数据正确合并。
- 重复导入同一文件：第二次全部“跳过”，无重复数据、无报错。
- 导入被本地已修改的记录（同 EPC 不同 status）：保持本地不变（跳过）。
- 导入损坏/非法 JSON：报错且不写库。
