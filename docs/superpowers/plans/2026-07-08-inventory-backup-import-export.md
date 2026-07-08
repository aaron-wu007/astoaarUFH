# 库存数据备份（导入/导出）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在「设置」页新增「数据备份」区，把品类/库存/记录三张表导出为一个 JSON 文件（存到 App 备份目录并可分享），并支持从备份目录选文件导入，导入时按主键去重、已存在的记录跳过。

**Architecture:** 三层分离——纯 JSON/去重逻辑放 `common/backup.js`（可 Node 单测），SQLite 读写放 `common/db.js`，UI 用弹窗嵌进 `pages/setting/setting.vue`。导入用「先查本地主键集合 → 纯函数计算待插入行与新增/跳过计数 → 一个事务内 `INSERT OR IGNORE`」实现精确计数与去重。

**Tech Stack:** uni-app（App-plus / 安卓 PDA）、Vue 2 选项式、`plus.sqlite`、`plus.io`、`plus.share`；测试用 Node 24 内置 `node --test`（仅覆盖纯函数）。

## Global Constraints

- 运行环境：App-plus（安卓 PDA）。`plus.*` / `uni.*` API 只能在 App 运行时使用，无法在 Node 里跑；**只有 `common/backup.js` 的纯函数用 Node 自动化测试**，其余靠 HBuilderX 真机/模拟器手动验证。
- 无 `package.json`、无既有测试框架；测试一律用 Node 内置 `node --test`，**不新增任何 npm 依赖**。
- 代码风格跟随现有文件：`common/db.js` 用 CommonJS + `var`/`function` + `module.exports`；`.vue` 用 `require('@/common/xxx')` 引模块、Vue2 选项式 API。
- 备份文件格式：`format: "uhf-backup"`、`version: 1`，字段 camelCase，与 `getCategories/getInventory/getRecords` 返回结构一致。
- 去重策略固定为「主键已存在则跳过、保留本地」（categories 主键 `id`、inventory 主键 `epc`、records 主键 `id`）。
- 备份目录：`_doc/uhf_backups/`；文件名 `uhf_backup_YYYYMMDD_HHmmss.json`。
- `common/backup.js` 顶层**不得**出现 `plus.*` 调用（否则无法在 Node 中 `require` 做单测）；所有 `plus.*` 只能写在函数体内。
- 不改动：`pages.json`、tabBar、数据库表结构（无迁移）、其他页面。
- 提交信息用中文/英文均可，跟随现有 git 历史风格（`feat:` / `docs:` 前缀）。**只 `git add` 本任务涉及的文件**，不要把工作区里其它未提交改动一起提交。

---

### Task 1: `common/backup.js` —— 文件与 JSON 层（纯函数 + plus.io 文件操作）

**Files:**
- Create: `common/backup.js`
- Test: `common/backup.test.js`

**Interfaces:**
- Produces（供 Task 2/3 使用）：
  - `buildExportJson(data, exportTime) -> string`，`data = {categories:Array, inventory:Array, records:Array}`。
  - `parseBackup(text) -> {format,version,exportTime,counts,categories:Array,inventory:Array,records:Array}`，非法时 `throw Error`。
  - `computeImportPlan(existing, data) -> {categories:{toInsert:Array,added:number,skipped:number}, inventory:{...}, records:{...}}`，`existing = {categoryIds:Set, epcs:Set, recordIds:Set}`。
  - `writeBackupFile(filename, contentString) -> Promise<absolutePath:string>`
  - `listBackupFiles() -> Promise<Array<{name,url,path,size,mtime}>>`（按 mtime 倒序；目录不存在返回 `[]`）
  - `readBackupFile(url) -> Promise<string>`
  - `shareBackupFile(absPath) -> Promise<true>`（失败 reject）
  - 常量：`BACKUP_DIR_URL = '_doc/uhf_backups/'`、`FORMAT`、`VERSION`。

- [ ] **Step 1: 写失败测试 `common/backup.test.js`**

```js
// common/backup.test.js
// 纯函数单元测试：node --test common/backup.test.js
const test = require('node:test');
const assert = require('node:assert');
const backup = require('./backup.js');

test('buildExportJson 组装 format/version/counts 与三表', () => {
  const data = { categories: [{ id: 'c1' }], inventory: [{ epc: 'e1' }, { epc: 'e2' }], records: [] };
  const obj = JSON.parse(backup.buildExportJson(data, 123));
  assert.strictEqual(obj.format, 'uhf-backup');
  assert.strictEqual(obj.version, 1);
  assert.strictEqual(obj.exportTime, 123);
  assert.deepStrictEqual(obj.counts, { categories: 1, inventory: 2, records: 0 });
  assert.strictEqual(obj.inventory.length, 2);
});

test('parseBackup 接受合法文件并保证三数组存在', () => {
  const text = JSON.stringify({ format: 'uhf-backup', version: 1, categories: [{ id: 'c1' }] });
  const obj = backup.parseBackup(text);
  assert.strictEqual(obj.categories.length, 1);
  assert.deepStrictEqual(obj.inventory, []);
  assert.deepStrictEqual(obj.records, []);
});

test('parseBackup 拒绝非法 JSON', () => {
  assert.throws(() => backup.parseBackup('{ not json'), /JSON/);
});

test('parseBackup 拒绝错误 format', () => {
  assert.throws(() => backup.parseBackup(JSON.stringify({ format: 'other' })), /格式/);
});

test('computeImportPlan 跳过本地已存在主键', () => {
  const existing = { categoryIds: new Set(['c1']), epcs: new Set(['e1']), recordIds: new Set() };
  const data = {
    categories: [{ id: 'c1' }, { id: 'c2' }],
    inventory: [{ epc: 'e1' }, { epc: 'e2' }, { epc: 'e3' }],
    records: [{ id: 'r1' }]
  };
  const plan = backup.computeImportPlan(existing, data);
  assert.deepStrictEqual({ a: plan.categories.added, s: plan.categories.skipped }, { a: 1, s: 1 });
  assert.deepStrictEqual({ a: plan.inventory.added, s: plan.inventory.skipped }, { a: 2, s: 1 });
  assert.deepStrictEqual({ a: plan.records.added, s: plan.records.skipped }, { a: 1, s: 0 });
  assert.deepStrictEqual(plan.categories.toInsert.map(r => r.id), ['c2']);
});

test('computeImportPlan 处理文件内自身重复', () => {
  const existing = { categoryIds: new Set(), epcs: new Set(), recordIds: new Set() };
  const data = { categories: [], inventory: [{ epc: 'e1' }, { epc: 'e1' }], records: [] };
  const plan = backup.computeImportPlan(existing, data);
  assert.deepStrictEqual({ a: plan.inventory.added, s: plan.inventory.skipped }, { a: 1, s: 1 });
});

test('computeImportPlan 跳过缺失主键的行', () => {
  const existing = { categoryIds: new Set(), epcs: new Set(), recordIds: new Set() };
  const data = { categories: [{ code: 'x' }], inventory: [], records: [] };
  const plan = backup.computeImportPlan(existing, data);
  assert.deepStrictEqual({ a: plan.categories.added, s: plan.categories.skipped }, { a: 0, s: 1 });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test common/backup.test.js`
Expected: FAIL（`Cannot find module './backup.js'`）

- [ ] **Step 3: 实现 `common/backup.js`**

```js
// common/backup.js
// 备份文件读写 + JSON 组装/解析（文件与 JSON 层，不含 DB 逻辑）
// 注意：顶层禁止调用 plus.*，以便在 Node 下 require 做纯函数单测。

var BACKUP_DIR_NAME = 'uhf_backups';
var BACKUP_DIR_URL = '_doc/' + BACKUP_DIR_NAME + '/';
var FORMAT = 'uhf-backup';
var VERSION = 1;

// ---------- 纯函数（可在 Node 下单测，不依赖 plus） ----------

function buildExportJson(data, exportTime) {
  var categories = data.categories || [];
  var inventory = data.inventory || [];
  var records = data.records || [];
  var obj = {
    format: FORMAT,
    version: VERSION,
    exportTime: exportTime,
    counts: { categories: categories.length, inventory: inventory.length, records: records.length },
    categories: categories,
    inventory: inventory,
    records: records
  };
  return JSON.stringify(obj);
}

function parseBackup(text) {
  var obj;
  try {
    obj = JSON.parse(text);
  } catch (e) {
    throw new Error('文件不是合法 JSON');
  }
  if (!obj || obj.format !== FORMAT) {
    throw new Error('文件格式不匹配，不是本 App 的备份文件');
  }
  obj.categories = Array.isArray(obj.categories) ? obj.categories : [];
  obj.inventory = Array.isArray(obj.inventory) ? obj.inventory : [];
  obj.records = Array.isArray(obj.records) ? obj.records : [];
  return obj;
}

function computeImportPlan(existing, data) {
  function planFor(rows, keyFn, existingSet) {
    var seen = new Set(existingSet); // 复制本地已有键，导入中累加，防文件内自身重复
    var toInsert = [];
    var skipped = 0;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var key = keyFn(row);
      if (key === undefined || key === null || key === '' || seen.has(key)) {
        skipped++;
        continue;
      }
      seen.add(key);
      toInsert.push(row);
    }
    return { toInsert: toInsert, added: toInsert.length, skipped: skipped };
  }
  return {
    categories: planFor(data.categories || [], function (r) { return r.id; }, existing.categoryIds),
    inventory: planFor(data.inventory || [], function (r) { return r.epc; }, existing.epcs),
    records: planFor(data.records || [], function (r) { return r.id; }, existing.recordIds)
  };
}

// ---------- 文件操作（依赖 plus.io，仅在 App 运行时可用） ----------

function ensureBackupDir() {
  return new Promise(function (resolve, reject) {
    plus.io.resolveLocalFileSystemURL('_doc/', function (docDir) {
      docDir.getDirectory(BACKUP_DIR_NAME, { create: true, exclusive: false }, function (dir) {
        resolve(dir);
      }, reject);
    }, reject);
  });
}

function writeBackupFile(filename, contentString) {
  return new Promise(function (resolve, reject) {
    ensureBackupDir().then(function (dir) {
      dir.getFile(filename, { create: true, exclusive: false }, function (fileEntry) {
        fileEntry.createWriter(function (writer) {
          writer.onwrite = function () {
            resolve(plus.io.convertLocalFileSystemURL(BACKUP_DIR_URL + filename));
          };
          writer.onerror = function (e) { reject(e); };
          writer.write(contentString);
        }, reject);
      }, reject);
    }).catch(reject);
  });
}

function listBackupFiles() {
  return new Promise(function (resolve) {
    plus.io.resolveLocalFileSystemURL(BACKUP_DIR_URL, function (dir) {
      var reader = dir.createReader();
      reader.readEntries(function (entries) {
        var files = (entries || []).filter(function (e) {
          return e.isFile && /\.json$/i.test(e.name);
        });
        if (files.length === 0) { resolve([]); return; }
        var results = [];
        var pending = files.length;
        var done = function () {
          pending--;
          if (pending === 0) {
            results.sort(function (a, b) { return b.mtime - a.mtime; });
            resolve(results);
          }
        };
        files.forEach(function (f) {
          f.getMetadata(function (meta) {
            results.push({
              name: f.name,
              url: BACKUP_DIR_URL + f.name,
              path: plus.io.convertLocalFileSystemURL(BACKUP_DIR_URL + f.name),
              size: meta.size,
              mtime: meta.modificationTime ? meta.modificationTime.getTime() : 0
            });
            done();
          }, function () { done(); });
        });
      }, function () { resolve([]); });
    }, function () { resolve([]); }); // 目录不存在 → 空
  });
}

function readBackupFile(url) {
  return new Promise(function (resolve, reject) {
    plus.io.resolveLocalFileSystemURL(url, function (fileEntry) {
      fileEntry.file(function (file) {
        var reader = new plus.io.FileReader();
        reader.onloadend = function (e) { resolve(e.target.result); };
        reader.onerror = function (e) { reject(e); };
        reader.readAsText(file, 'utf-8');
      }, reject);
    }, reject);
  });
}

function shareBackupFile(absPath) {
  return new Promise(function (resolve, reject) {
    try {
      plus.share.sendWithSystem(
        { type: 'file', filePaths: [absPath] },
        function () { resolve(true); },
        function (e) { reject(e); }
      );
    } catch (e) {
      reject(e);
    }
  });
}

module.exports = {
  BACKUP_DIR_URL: BACKUP_DIR_URL,
  FORMAT: FORMAT,
  VERSION: VERSION,
  buildExportJson: buildExportJson,
  parseBackup: parseBackup,
  computeImportPlan: computeImportPlan,
  ensureBackupDir: ensureBackupDir,
  writeBackupFile: writeBackupFile,
  listBackupFiles: listBackupFiles,
  readBackupFile: readBackupFile,
  shareBackupFile: shareBackupFile
};
```

> 说明：`shareBackupFile` 的 `plus.share.sendWithSystem` 对任意文件分享支持因基座/机型而异，属「尽力而为」；失败时由 UI 层回退为提示用户按路径手动拷贝。文件操作函数在本任务不做自动化测试，留到 Task 3 端到端真机验证。

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test common/backup.test.js`
Expected: PASS（7 个 test 全过，`pass 7  fail 0`）

- [ ] **Step 5: 提交**

```bash
git add common/backup.js common/backup.test.js
git commit -m "feat: add backup.js file/JSON layer with dedup import plan"
```

---

### Task 2: `common/db.js` —— 导出/导入数据函数

**Files:**
- Modify: `common/db.js`（顶部加 `require`，文件末尾「记录操作」后加两个函数，`module.exports` 追加导出）
- Test: 真机/模拟器手动验证（依赖 `plus.sqlite`，无法 Node 单测）

**Interfaces:**
- Consumes：`backup.computeImportPlan`（Task 1）；现有 `getCategories/getInventory/getRecords/selectSql/executeSql/ensureInit`。
- Produces（供 Task 3 使用）：
  - `exportAllData() -> Promise<{categories:Array, inventory:Array, records:Array}>`
  - `importData(data) -> Promise<{categories:{added,skipped}, inventory:{added,skipped}, records:{added,skipped}}>`

- [ ] **Step 1: 顶部引入 backup 模块**

在 `common/db.js` 第 5 行 `const DB_NAME = 'uhf';` 之后新增一行：

```js
var backup = require('./backup.js');
```

- [ ] **Step 2: 在「记录操作」区之后、「盘点辅助」之前，新增导出/导入函数**

在 `addRecordInternal` 函数定义之后插入：

```js
// ========== 数据导出/导入 ==========

/**
 * 导出全部数据（品类 + 库存 + 记录）
 */
async function exportAllData() {
  await ensureInit();
  var categories = await getCategories();
  var inventory = await getInventory();
  var records = await getRecords();
  return { categories: categories, inventory: inventory, records: records };
}

/**
 * 导入数据：按主键去重，已存在则跳过（保留本地）
 * @param {{categories:Array, inventory:Array, records:Array}} data 解析后的备份对象
 * @returns {{categories:{added,skipped}, inventory:{added,skipped}, records:{added,skipped}}}
 */
async function importData(data) {
  await ensureInit();

  // 1. 收集本地已有主键
  var catRows = await selectSql('SELECT id FROM categories');
  var invRows = await selectSql('SELECT epc FROM inventory');
  var recRows = await selectSql('SELECT id FROM records');
  var existing = {
    categoryIds: new Set(catRows.map(function (r) { return r.id; })),
    epcs: new Set(invRows.map(function (r) { return r.epc; })),
    recordIds: new Set(recRows.map(function (r) { return r.id; }))
  };

  // 2. 纯函数计算待插入行 + 新增/跳过计数
  var plan = backup.computeImportPlan(existing, data);

  // 3. 一个事务内插入
  await executeSql('BEGIN TRANSACTION');
  try {
    var i, c, inv, r;
    for (i = 0; i < plan.categories.toInsert.length; i++) {
      c = plan.categories.toInsert[i];
      await executeSql(
        'INSERT OR IGNORE INTO categories (id, code, name, notes, create_time) VALUES (?, ?, ?, ?, ?)',
        [c.id, c.code, c.name, c.notes || '', c.createTime || Date.now()]
      );
    }
    for (i = 0; i < plan.inventory.toInsert.length; i++) {
      inv = plan.inventory.toInsert[i];
      await executeSql(
        'INSERT OR IGNORE INTO inventory (epc, category_id, category_name, status, inbound_time, outbound_time, scrap_time) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [inv.epc, inv.categoryId, inv.categoryName, inv.status, inv.inboundTime, inv.outboundTime || null, inv.scrapTime || null]
      );
    }
    for (i = 0; i < plan.records.toInsert.length; i++) {
      r = plan.records.toInsert[i];
      await executeSql(
        'INSERT OR IGNORE INTO records (id, type, epc, category_id, category_name, time) VALUES (?, ?, ?, ?, ?, ?)',
        [r.id, r.type, r.epc, r.categoryId, r.categoryName, r.time]
      );
    }
    await executeSql('COMMIT');
  } catch (e) {
    try { await executeSql('ROLLBACK'); } catch (rb) { /* ignore */ }
    console.error('[db] 导入失败:', e);
    throw e;
  }

  return {
    categories: { added: plan.categories.added, skipped: plan.categories.skipped },
    inventory: { added: plan.inventory.added, skipped: plan.inventory.skipped },
    records: { added: plan.records.added, skipped: plan.records.skipped }
  };
}
```

- [ ] **Step 3: 在 `module.exports` 中追加导出**

把 `module.exports` 里「记录」区块改为包含新函数（在 `getRecords: getRecords,` 之后追加两行）：

```js
  // 记录
  getRecords: getRecords,

  // 导出/导入
  exportAllData: exportAllData,
  importData: importData,
```

- [ ] **Step 4: 语法自检**

Run: `node --check common/db.js`
Expected: 无输出（退出码 0，仅做语法检查——文件内 `plus.*` 不会在 `--check` 时执行）。

- [ ] **Step 5: 提交**

```bash
git add common/db.js
git commit -m "feat: add exportAllData/importData to db layer"
```

> 运行期功能验证放在 Task 3 的端到端真机测试里（需要 `plus.sqlite`）。

---

### Task 3: `pages/setting/setting.vue` —— 「数据备份」UI（导出/导入/分享弹窗）

**Files:**
- Modify: `pages/setting/setting.vue`（template 加一个 section + 三个弹窗；script 加 `require`、data、methods）
- Test: HBuilderX 真机/模拟器手动端到端验证

**Interfaces:**
- Consumes：`db.exportAllData/importData`（Task 2）、`backup.buildExportJson/writeBackupFile/listBackupFiles/readBackupFile/parseBackup/shareBackupFile`（Task 1）。

- [ ] **Step 1: script 顶部引入 backup 模块**

在 `pages/setting/setting.vue` 的 `const db = require('@/common/db');` 之后加一行：

```js
  const backup = require('@/common/backup');
```

- [ ] **Step 2: 扩充 `data()`**

把 `data()` 的 return 对象末尾（`form: { code: '', name: '', notes: '' }` 之后）补充备份相关状态。将该行改为：

```js
        form: { code: '', name: '', notes: '' },
        // 数据备份
        exportDialogVisible: false,
        exportResult: null,        // { path, counts:{categories,inventory,records} }
        backupListVisible: false,
        backupFiles: [],           // [{name,url,path,size,mtime}]
        importConfirmVisible: false,
        importPreview: null,       // { file, data, counts }
        importing: false
```

- [ ] **Step 3: 在 template 里「功率设置」section 之后、新增/编辑弹窗之前，加入「数据备份」section**

在 `pages/setting/setting.vue` template 中，`</view>`（功率设置 section 结束）之后插入：

```html
    <!-- 数据备份区域 -->
    <view class="section">
      <view class="section-title">数据备份</view>
      <view class="backup-btns">
        <button class="backup-btn export" @click="doExport">导出备份</button>
        <button class="backup-btn import" @click="openImportList">导入备份</button>
      </view>
    </view>
```

- [ ] **Step 4: 在 template 末尾 `</view>`（container 结束）之前，加入三个弹窗**

```html
    <!-- 导出结果弹窗 -->
    <view v-if="exportDialogVisible" class="dialog-mask" @click="exportDialogVisible = false">
      <view class="dialog" @click.stop>
        <view class="dialog-title">导出成功</view>
        <view class="backup-counts">
          <text>品类：{{ exportResult.counts.categories }} 条</text>
          <text>库存：{{ exportResult.counts.inventory }} 条</text>
          <text>记录：{{ exportResult.counts.records }} 条</text>
        </view>
        <view class="backup-path-label">文件路径：</view>
        <view class="backup-path">{{ exportResult.path }}</view>
        <view class="dialog-btns">
          <button class="btn-cancel" @click="shareExport">分享/发送</button>
          <button class="btn-confirm" @click="exportDialogVisible = false">关闭</button>
        </view>
      </view>
    </view>

    <!-- 备份文件列表弹窗 -->
    <view v-if="backupListVisible" class="dialog-mask" @click="backupListVisible = false">
      <view class="dialog" @click.stop>
        <view class="dialog-title">选择备份文件</view>
        <scroll-view class="backup-file-list" scroll-y>
          <view v-for="f in backupFiles" :key="f.url" class="backup-file-item" @click="selectBackupFile(f)">
            <text class="backup-file-name">{{ f.name }}</text>
            <text class="backup-file-meta">{{ formatBytes(f.size) }} · {{ formatTime(f.mtime) }}</text>
          </view>
          <view v-if="backupFiles.length === 0" class="empty-tip">暂无备份文件</view>
        </scroll-view>
        <view class="dialog-btns">
          <button class="btn-cancel" @click="backupListVisible = false">取消</button>
        </view>
      </view>
    </view>

    <!-- 导入确认弹窗 -->
    <view v-if="importConfirmVisible" class="dialog-mask" @click="importConfirmVisible = false">
      <view class="dialog" @click.stop>
        <view class="dialog-title">确认导入</view>
        <view class="backup-counts">
          <text>品类：{{ importPreview.counts.categories }} 条</text>
          <text>库存：{{ importPreview.counts.inventory }} 条</text>
          <text>记录：{{ importPreview.counts.records }} 条</text>
        </view>
        <view class="backup-path-label">已存在的记录会自动跳过</view>
        <view class="dialog-btns">
          <button class="btn-cancel" @click="importConfirmVisible = false">取消</button>
          <button class="btn-confirm" @click="confirmImport">确认导入</button>
        </view>
      </view>
    </view>
```

- [ ] **Step 5: 在 `methods` 中加入备份相关方法**

在 `methods` 对象里（例如 `setPower()` 方法之后）追加：

```js
      // ===== 数据备份 =====
      tsForName(ts) {
        const d = new Date(ts);
        const pad = n => n.toString().padStart(2, '0');
        return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '_' +
          pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
      },
      formatBytes(n) {
        if (!n && n !== 0) return '-';
        if (n < 1024) return n + ' B';
        if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
        return (n / 1024 / 1024).toFixed(1) + ' MB';
      },
      formatTime(ts) {
        if (!ts) return '-';
        const d = new Date(ts);
        const pad = n => n.toString().padStart(2, '0');
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
          ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
      },
      async doExport() {
        try {
          uni.showLoading({ title: '导出中...' });
          const data = await db.exportAllData();
          const now = Date.now();
          const json = backup.buildExportJson(data, now);
          const filename = 'uhf_backup_' + this.tsForName(now) + '.json';
          const path = await backup.writeBackupFile(filename, json);
          uni.hideLoading();
          this.exportResult = {
            path: path,
            counts: {
              categories: data.categories.length,
              inventory: data.inventory.length,
              records: data.records.length
            }
          };
          this.exportDialogVisible = true;
        } catch (e) {
          uni.hideLoading();
          uni.showToast({ title: '导出失败', icon: 'none' });
          console.error('[backup] 导出失败', e);
        }
      },
      async shareExport() {
        try {
          await backup.shareBackupFile(this.exportResult.path);
        } catch (e) {
          uni.showToast({ title: '分享不可用，请按路径手动拷贝文件', icon: 'none' });
          console.error('[backup] 分享失败', e);
        }
      },
      async openImportList() {
        try {
          this.backupFiles = await backup.listBackupFiles();
          this.backupListVisible = true;
        } catch (e) {
          uni.showToast({ title: '读取备份目录失败', icon: 'none' });
          console.error('[backup] 列目录失败', e);
        }
      },
      async selectBackupFile(f) {
        try {
          const text = await backup.readBackupFile(f.url);
          const data = backup.parseBackup(text);
          this.importPreview = {
            file: f,
            data: data,
            counts: {
              categories: data.categories.length,
              inventory: data.inventory.length,
              records: data.records.length
            }
          };
          this.backupListVisible = false;
          this.importConfirmVisible = true;
        } catch (e) {
          uni.showToast({ title: '文件无效或已损坏', icon: 'none' });
          console.error('[backup] 读取/解析失败', e);
        }
      },
      async confirmImport() {
        if (this.importing) return;
        this.importing = true;
        try {
          uni.showLoading({ title: '导入中...' });
          const result = await db.importData(this.importPreview.data);
          uni.hideLoading();
          this.importConfirmVisible = false;
          const msg =
            '品类 新增' + result.categories.added + ' / 跳过' + result.categories.skipped + '\n' +
            '库存 新增' + result.inventory.added + ' / 跳过' + result.inventory.skipped + '\n' +
            '记录 新增' + result.records.added + ' / 跳过' + result.records.skipped;
          uni.showModal({ title: '导入完成', content: msg, showCancel: false });
          this.loadCategories();
        } catch (e) {
          uni.hideLoading();
          uni.showToast({ title: '导入失败', icon: 'none' });
          console.error('[backup] 导入失败', e);
        } finally {
          this.importing = false;
        }
      },
```

- [ ] **Step 6: 在 `<style scoped>` 末尾追加样式**

```css
.backup-btns { display: flex; gap: 20rpx; }
.backup-btn { flex: 1; height: 88rpx; line-height: 88rpx; text-align: center; border-radius: 10rpx; color: #fff; font-size: 28rpx; }
.backup-btn.export { background: #007AFF; }
.backup-btn.import { background: #34C759; }
.backup-counts { display: flex; flex-direction: column; gap: 8rpx; margin-bottom: 20rpx; font-size: 28rpx; color: #333; }
.backup-path-label { font-size: 24rpx; color: #999; margin-bottom: 6rpx; }
.backup-path { font-size: 24rpx; color: #007AFF; word-break: break-all; background: #f5f5f5; padding: 12rpx; border-radius: 8rpx; margin-bottom: 20rpx; }
.backup-file-list { max-height: 600rpx; margin-bottom: 20rpx; }
.backup-file-item { padding: 20rpx; border-bottom: 1px solid #eee; }
.backup-file-item:active { background: #f0f0f0; }
.backup-file-name { font-size: 28rpx; color: #333; display: block; word-break: break-all; }
.backup-file-meta { font-size: 22rpx; color: #999; display: block; margin-top: 6rpx; }
```

- [ ] **Step 7: 语法自检**

Run: `git diff --stat pages/setting/setting.vue`
Expected: 显示该文件被修改。（`.vue` 无法用 `node --check`；语法正确性在下一步运行时确认。）

- [ ] **Step 8: 真机/模拟器端到端验证**

在 HBuilderX 中运行到安卓真机或模拟器，依次验证：

1. 进入「设置」页 → 看到「数据备份」区，有「导出备份」「导入备份」两个按钮。
2. 点「导出备份」→ 弹出「导出成功」，显示品类/库存/记录条数（与实际数据一致）+ 完整文件路径（形如 `/storage/.../uhf_backups/uhf_backup_YYYYMMDD_HHmmss.json`）。
3. 点「分享/发送」→ 弹出系统分享面板（若机型不支持则提示「分享不可用，请按路径手动拷贝文件」——两者皆为通过）。
4. 关闭弹窗 → 点「导入备份」→ 列表里出现刚导出的文件（含大小 + 时间）。
5. 点该文件 → 弹「确认导入」，显示条数 → 点「确认导入」→ 弹「导入完成」，因数据已存在，应显示三表**全部跳过、新增 0**。
6. 制造增量：删掉一个品类或新入库若干标签后，导入**较早**的备份文件 → 结果应为「跳过已有 + 新增被删/缺失的记录」，且库存查询页数据正确恢复。
7. 异常：手动改坏备份文件（或放一个非本 App 的 `.json`）后导入 → 提示「文件无效或已损坏」，本地数据不变。

- [ ] **Step 9: 提交**

```bash
git add pages/setting/setting.vue
git commit -m "feat: add data backup export/import UI in settings"
```

---

## 自检（Self-Review）结论

- **Spec coverage：** §3 文件格式→Task1 `buildExportJson`；§4.1 db 函数→Task2；§4.2 backup 模块→Task1；§4.3 setting UI→Task3；§5 交互流程→Task3 methods；§6 存放/分享→Task1 `writeBackupFile/shareBackupFile` + Task3 路径展示；§7 错误处理→Task1 `parseBackup` throw + Task2 事务 ROLLBACK + Task3 各 try/catch；§9 YAGNI（不改 pages.json、无 CSV、无系统选择器）已在 Global Constraints 固化。全部有对应任务。
- **Placeholder scan：** 无 TBD/TODO，所有代码步骤含完整代码。
- **Type consistency：** `computeImportPlan(existing, data)` 的 `existing = {categoryIds,epcs,recordIds}`、返回 `{categories,inventory,records}.{toInsert,added,skipped}` 在 Task1 定义、Task2 消费一致；`exportAllData/importData` 返回结构在 Task2 定义、Task3 消费一致；`listBackupFiles` 返回 `{name,url,path,size,mtime}` 在 Task1 定义、Task3 模板消费一致（用 `f.url` 作 key、`f.path` 展示）。
