# 记录筛选分页 + 批量出库 Implementation Plan

> **对于工作人员：** 必需子技能: 使用 superpowers:subagent-driven-development (推荐) 或 superpowers:executing-plans 逐步完成任务。Steps 使用 checkbox (`- [ ]`) 跟踪进度。

**目标:** 两个独立功能——(A) 记录页流水 tab 加日期预设筛选 + 触底分页；(B) 出库页从单人改为连续扫描多页确认。

**架构:** db.js 加两个 SQL 函数（`getRecordsPage`、`outboundItems`），records.vue 加日期条 + 分页状态（库存 tab 保持不变），出库.vue 重写为和入库相同的扫描列表组件。两个功能共享 db.js 修改，重构为 Task 1，然后 Task 2（记录）和 Task 3（出库）可以独立实现。

**技术栈:** uni-app Vue2 Options API、`plus.sqlite`、Dongji UHF 硬件插件。无需新增 npm 依赖。Node 24 可用于 `node --check` 语法验证和纯函数 `node --test`；db/vue 变更在 App-plus 运行时时验证（无法自动化测试）。

## 全局约束

- 只在 App-plus 上运行（Android PDA）。`plus.*` / `uni.*` API 仅在 app 运行时可用，不能进行 Node 自动测试。
- 不修改 `pages.json` 或 tabBar。不添加新页面。不添加新的数据库表或修改模式。
- 匹配现有的 CommonJS 风格（`var`/`function`/`module.exports` 在 `.js` 中，Vue2 Options API 在 `.vue` 中）。
- 日期选择: 仅 4 个快捷选择（今天/最近 7 天/最近 30 天/全部），**不要**自定义日期选择器，**不要**记录搜索框。
- 分页: 触底加载更多；50 条每页；使用 `scroll-view @scrolltolower`。库存查询 tab **不**分页。
- 批次出库: 替换（不是共存）当前一对一扫描模式。扫描时**不显示**品类选择（与入库不同）。同 EPCS 文件去重。
- 提交消息前缀: `feat:`（匹配现有的 git 历史风格）。与备份计划相同：提交时不触发工作区中无关的已修改文件。

---

### Task 1: 公共/db.js — 添加 `getRecordsPage` + `outboundItems`

**文件:**
- 修改: `common/db.js`（在「记录操作」区域添加两个新函数，将两者加到 `module.exports`）

**接口:**
- 生成（被任务 2, 3 使用）:
  - `getRecordsPage(type, startTime, limit, offset) -> Promise<rows>` — `startTime` 改为 `null`/`0`/`undefined` 表示"全部"；行遵循现有 `getRecords` 形状（camelCase: `categoryId`, `categoryName` 等）。
  - `outboundItems(epcs) -> Promise<{ success:number, failed:number, details:Array<{epc, ok:bool, reason?}>, error? }>` — 在一个事务中处理多个 EPCS；成功/失败计数与 `inboundItems` 返回形状匹配。

- [ ] **步骤 1: 添加 `getRecordsPage`**

在 `getRecords` 函数（约 line 460）之后，添加此代码:

```js
/**
 * 分页查询记录（支持日期筛选）
 * @param {string} type - 'inbound' | 'outbound' | 'scrap'
 * @param {number|null} startTime - 起始时间戳(毫秒)，null/0/undefined 表示全部
 * @param {number} limit - 每页条数
 * @param {number} offset - 偏移量
 * @returns {Promise<Array>}
 */
async function getRecordsPage(type, startTime, limit, offset) {
  await ensureInit();
  if (startTime) {
    return await selectSql(
      'SELECT id, type, epc, category_id AS categoryId, category_name AS categoryName, time ' +
      'FROM records WHERE type = ? AND time >= ? ORDER BY time DESC LIMIT ? OFFSET ?',
      [type, startTime, limit, offset]
    );
  } else {
    return await selectSql(
      'SELECT id, type, epc, category_id AS categoryId, category_name AS categoryName, time ' +
      'FROM records WHERE type = ? ORDER BY time DESC LIMIT ? OFFSET ?',
      [type, limit, offset]
    );
  }
}
```

- [ ] **步骤 2: 添加 `outboundItems`**

在 `outboundItem` 函数之后添加此代码:

```js
/**
 * 批量出库
 * @param {Array<string>} epcs - EPC 数组
 * @returns {Promise<{success:number, failed:number, details:Array, error?:string}>}
 */
async function outboundItems(epcs) {
  await ensureInit();
  var now = Date.now();
  var success = 0;
  var failed = 0;
  var details = [];

  await executeSql('BEGIN TRANSACTION');

  try {
    for (var i = 0; i < epcs.length; i++) {
      var epc = epcs[i];
      var item = await getInventoryByEpc(epc);

      if (!item) {
        failed++;
        details.push({ epc: epc, ok: false, reason: '无库存记录' });
      } else if (item.status === 'scrapped') {
        failed++;
        details.push({ epc: epc, ok: false, reason: '已作废' });
      } else if (item.status === 'out') {
        failed++;
        details.push({ epc: epc, ok: false, reason: '已出库' });
      } else if (item.status === 'in') {
        await executeSql(
          'UPDATE inventory SET status = \'out\', outbound_time = ? WHERE epc = ?',
          [now, epc]
        );
        await addRecordInternal('outbound', epc, item.categoryId, item.categoryName, now);
        success++;
        details.push({ epc: epc, ok: true });
      } else {
        failed++;
        details.push({ epc: epc, ok: false, reason: '状态异常' });
      }
    }

    await executeSql('COMMIT');
  } catch (e) {
    try { await executeSql('ROLLBACK'); } catch (rb) { /* ignore */ }
    console.error('[db] 批量出库失败:', e);
    return { success: 0, failed: epcs.length, details: [], error: '数据库操作失败' };
  }

  return { success: success, failed: failed, details: details };
}
```

- [ ] **步骤 3: 在 `module.exports` 中添加导出**

将 `getRecords: getRecords,` 替换为:

```js
  getRecords: getRecords,
  getRecordsPage: getRecordsPage,
```

并在 `outboundItem: outboundItem,` 之后添加:

```js
  outboundItem: outboundItem,
  outboundItems: outboundItems,
```

- [ ] **步骤 4: 语法检查**

运行: `node --check common/db.js`
预期: 退出码 0，无输出。

- [ ] **步骤 5: 提交**

```bash
git add common/db.js
git commit -m "feat: add getRecordsPage (paged + date filter) and outboundItems (batch)"
```

---

### Task 2: records.vue — 日期筛选 + 触底分页

**文件:**
- 修改: `pages/records/records.vue`（template: 日期预设条仅在流 tab 中；methods: 分页加载逻辑）

**接口:**
- 使用: `db.getRecordsPage(type, startTime, limit, offset)` (任务 1)
- 使用: `db.searchInventory(keyword)` (现有 — 库存 tab 不变)
- 使用: `db.scrapItem(epc)` (现有 — 作废操作不变)

- [ ] **步骤 1: 在 data() 中添加分页状态**

在 `data()` 返回对象中添加这些字段（在 `recordList: []` 之后）:

```js
        recordList: [],
        dateFilter: 'all',       // 'all' | 'today' | '7d' | '30d'
        recordOffset: 0,
        recordHasMore: true,
        recordLoading: false,
        PAGE_SIZE: 50
```

- [ ] **步骤 2: 添加 `getStartTime()` 方法**

```js
      getStartTime() {
        switch (this.dateFilter) {
          case 'today': {
            const d = new Date();
            d.setHours(0, 0, 0, 0);
            return d.getTime();
          }
          case '7d': {
            const d = new Date();
            d.setHours(0, 0, 0, 0);
            return d.getTime() - 6 * 86400000;
          }
          case '30d': {
            const d = new Date();
            d.setHours(0, 0, 0, 0);
            return d.getTime() - 29 * 86400000;
          }
          default: // 'all'
            return null;
        }
      },
```

- [ ] **步骤 3: 添加 `loadRecords()` 和 `loadMoreRecords()` 方法**

```js
      async loadRecords() {
        // 重置并加载第一页
        this.recordList = [];
        this.recordOffset = 0;
        this.recordHasMore = true;
        this.recordLoading = false;
        await this.loadMoreRecords();
      },
      async loadMoreRecords() {
        if (this.recordLoading || !this.recordHasMore) return;
        this.recordLoading = true;
        try {
          const rows = await db.getRecordsPage(
            this.currentTab,
            this.getStartTime(),
            this.PAGE_SIZE,
            this.recordOffset
          );
          this.recordList = this.recordList.concat(rows);
          this.recordOffset += rows.length;
          if (rows.length < this.PAGE_SIZE) {
            this.recordHasMore = false;
          }
        } catch (e) {
          console.error('[records] 加载失败', e);
        } finally {
          this.recordLoading = false;
        }
      },
```

- [ ] **步骤 4: 修改 `switchTab` 以重置日期筛选并调用 `loadRecords`**

将 `switchTab(key)` 替换为:

```js
      switchTab(key) {
        this.currentTab = key;
        this.dateFilter = 'all';
        if (key === 'inventory') {
          this.selectedCategory = null;
          this.doSearch();
        } else {
          this.loadRecords();
        }
      },
```

- [ ] **步骤 5: 添加 `onDateFilterChange(filter)` 方法**

```js
      onDateFilterChange(filter) {
        if (this.dateFilter === filter) return;
        this.dateFilter = filter;
        this.loadRecords();
      },
```

- [ ] **步骤 6: 修改 `scrapItem` 中的废料项目方法以在作废后重新加载**

现有方法调用 `this.inventoryList = await db.searchInventory(...)` 和 `this.buildCategoryGroups()`。添加在作废成功后，如果当前在记录 tab 上，重新加载记录:

在 `scrapItem` 内部 `success` 回调中，在 toast 之后添加:

```js
              if (this.currentTab !== 'inventory') {
                this.loadRecords();
              }
```

- [ ] **步骤 7: 模板变更**

A. 在 `search-bar` (`v-if="currentTab !== 'inventory'"`) 后添加日期预设条:

```html
      <!-- 日期预设（仅流水 tab） -->
      <view v-if="currentTab !== 'inventory'" class="date-filter">
        <view v-for="f in dateFilters" :key="f.key"
          :class="['date-item', dateFilter === f.key ? 'date-active' : '']"
          @click="onDateFilterChange(f.key)">
          {{ f.label }}
        </view>
      </view>
```

B. 添加 `dateFilters` 到 `data()`:

```js
        dateFilters: [
          { key: 'all', label: '全部' },
          { key: 'today', label: '今天' },
          { key: '7d', label: '近7天' },
          { key: '30d', label: '近30天' }
        ],
```

C. 在 `scroll-view` 上添加 `@scrolltolower`:

将 `<scroll-view class="list" scroll-y>` 替换为（仅在流水 tab 中）:

```html
      <scroll-view v-if="currentTab !== 'inventory'" class="list" scroll-y @scrolltolower="loadMoreRecords">
```

D. 在流水列表底部添加加载提示（在 `recordList` 的 `<view v-for>` 之后，在 `v-if="recordList.length === 0"` empty tip 之前）:

```html
        <view v-if="currentTab !== 'inventory' && recordList.length > 0" class="load-more-tip">
          {{ recordLoading ? '加载中...' : recordHasMore ? '上滑加载更多' : '没有更多了' }}
        </view>
```

- [ ] **步骤 8: 添加样式（date-filter 和 load-more-tip）**

在 `<style scoped>` 中追加:

```css
.date-filter { display: flex; padding: 16rpx 20rpx; background: #fff; border-bottom: 1px solid #eee; gap: 16rpx; }
.date-item { font-size: 26rpx; color: #666; padding: 10rpx 24rpx; border-radius: 30rpx; background: #f5f5f5; }
.date-active { color: #fff; background: #007AFF; font-weight: bold; }
.load-more-tip { text-align: center; color: #999; padding: 30rpx 0; font-size: 24rpx; }
```

- [ ] **步骤 9: 静态验证**

运行: `grep -E "getRecordsPage|loadRecords|dateFilter|scrolltolower" pages/records/records.vue`
预期: 看到所有新增引用的匹配。确认 template 中无未闭合标签，所有 `@click` 处理程序存在，所有 `v-for` 引用在 `data()` 中定义。

- [ ] **步骤 10: 真机验证（未设偏好）**

在 HBuilderX 中，使用真机或安卓模拟器:
1. 记录页 → 入库/出库流水 tab 显示日期预设条（全部高亮）。
2. 列表最初加载 50 条（触发 `loadRecords`）。
3. 滚动到底部 → 自动加载更多；当没有更多时底部显示「不再有」。
4. 点击「今天」→ 仅显示今天的有序记录（0 条时显示空提示）；点击其他选择继续滚动。
5. 库存查询 tab **不**显示日期条，并且去掉滚动选择模式（仅使用默认 scroll）。

- [ ] **步骤 11: 提交**

```bash
git add pages/records/records.vue
git commit -m "feat: add date preset filters + scroll pagination to record tabs"
```

---

### Task 3: outbound.vue — 批量扫描 + 批量出库

**文件:**
- 修改: `pages/outbound/outbound.vue`（template: 扫描列表 + 状态徽章 + 批量确认；methods: 扫描流程重新实现）
- 不改变现有样式

**接口:**
- 使用: `db.outboundItems(epcs)` (任务 1) — 批量出库
- 使用: `db.getInventoryByEpc(epc)` (现有) — 每扫描一项查询项目状态

- [ ] **步骤 1: 修改 data()**

将现有的 `data()` 返回对象替换为:

```js
    data() {
      return {
        scannedList: [],     // [{epc, status, statusLabel, categoryName}]
        isScanning: false
      };
    },
```

- [ ] **步骤 2: 添加状态映射和工具方法**

```js
      statusMap: { in: '● 在库', out: '○ 已出库', scrapped: '✕ 已作废', unknown: '？无记录' },

      async handleEpc(epc) {
        if (this.scannedList.some(x => x.epc === epc)) return;
        var status = 'unknown';
        var statusLabel = this.statusMap['unknown'];
        var categoryName = '';
        try {
          var item = await db.getInventoryByEpc(epc);
          if (item) {
            status = item.status;
            statusLabel = this.statusMap[item.status] || item.status;
            categoryName = item.categoryName || '';
          }
        } catch (e) { /* use unknown */ }
        this.scannedList.push({ epc, status, statusLabel, categoryName });
        // 播放提示音
        try {
          var uhf2 = uni.requireNativePlugin('seuic-uhf');
          uhf2.playSound(function () {});
        } catch (e) { /* ignore */ }
      },

      startScan() {
        var that = this;
        this.isScanning = true;
        uhf.open(function (res) {
          if (res !== '打开成功') {
            that.isScanning = false;
            uni.showToast({ title: '设备打开失败', icon: 'none' });
            return;
          }
          uhf.playSound(function () {});
          uhf.inventoryStart(function (data) {
            if (data !== '未寻到' && data.length > 0) {
              that.handleEpc(data[0].id);
            }
          });
        });
      },

      stopScan() {
        var that = this;
        this.isScanning = false;
        uhf.inventoryStop(function () {
          uhf.close(function () {});
          uni.showToast({ title: '扫描已停止', icon: 'none' });
        });
      },

      removeEpc(idx) {
        this.scannedList.splice(idx, 1);
      },

      clearList() {
        this.scannedList = [];
      },

      inStockCount() {
        return this.scannedList.filter(function (x) { return x.status === 'in'; }).length;
      },

      async confirmOutbound() {
        if (this.scannedList.length === 0) return;
        if (this.isScanning) {
          this.stopScan();
        }
        var that = this;
        var inStock = this.inStockCount();
        var total = this.scannedList.length;
        var skipped = total - inStock;
        var content = '确认将 ' + inStock + ' 个在库标签出库？';
        if (skipped > 0) {
          content += '\n\n另有 ' + skipped + ' 个标签状态不可出库（已出库/已作废/无记录），将跳过。';
        }
        uni.showModal({
          title: '确认批量出库',
          content: content,
          success: async function (res) {
            if (res.confirm) {
              var epcs = that.scannedList.map(function (x) { return x.epc; });
              var result = await db.outboundItems(epcs);
              if (result.error) {
                uni.showToast({ title: result.error, icon: 'none' });
                return;
              }
              uni.showToast({
                title: '成功出库 ' + result.success + ' 个，跳过 ' + result.failed + ' 个',
                icon: 'none',
                duration: 2000
              });
              that.clearList();
            }
          }
        });
      }
```

**注意:** 移除现有的 `formatTime`（不再需要）、`scanAndOutbound`（替换为上面的批量流程）以及与之相关的、被上述函数替换的方法。

- [ ] **步骤 3: 重写 template**

将现有的 `<template>` 完全替换为:

```html
<template>
  <view class="container">
    <!-- 扫描列表 -->
    <view class="scan-header">
      <text>已扫描: {{ scannedList.length }} 个标签</text>
      <text v-if="scannedList.length > 0" style="color:#34C759;">在库 {{ inStockCount() }}</text>
      <button v-if="scannedList.length > 0" class="clear-btn" @click="clearList">清空</button>
    </view>
    <scroll-view class="scan-list" scroll-y>
      <view v-for="(item, idx) in scannedList" :key="idx" class="epc-item"
        :class="{
          'status-in': item.status === 'in',
          'status-out': item.status === 'out',
          'status-scrap': item.status === 'scrapped',
          'status-unknown': item.status === 'unknown'
        }">
        <text class="epc-index">{{ idx + 1 }}.</text>
        <view class="epc-content">
          <text class="epc-text">{{ item.epc }}</text>
          <text v-if="item.status === 'in' && item.categoryName" class="epc-cat">{{ item.categoryName }}</text>
        </view>
        <text class="epc-status">{{ item.statusLabel }}</text>
        <button class="del-btn" @click="removeEpc(idx)">✕</button>
      </view>
      <view v-if="scannedList.length === 0" class="empty-tip">
        点击「开始扫描」批量扫描标签
      </view>
    </scroll-view>

    <!-- 操作按钮 -->
    <view class="actions">
      <view class="scan-row">
        <button @click="startScan" :disabled="isScanning" class="btn scan-start">开始扫描</button>
        <button @click="stopScan" :disabled="!isScanning" class="btn scan-stop">停止扫描</button>
      </view>
      <button @click="confirmOutbound" :disabled="scannedList.length === 0" class="btn outbound-btn">确认批量出库</button>
    </view>
  </view>
</template>
```

- [ ] **步骤 4: 用批量样式替换样式（保持容器/按钮通用）**

将现有的 `<style scoped>` 替换为（从 inbound.vue 结构改编）:

```css
.container { display: flex; flex-direction: column; height: 100vh; padding: 20rpx; }
.scan-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10rpx; font-size: 28rpx; color: #666; }
.clear-btn { font-size: 24rpx; background: #eee; padding: 6rpx 20rpx; border-radius: 6rpx; line-height: 1.5; }
.scan-list { flex: 1; background: #fff; border-radius: 12rpx; padding: 16rpx; margin-bottom: 20rpx; }
.epc-item { display: flex; align-items: center; padding: 16rpx 0; border-bottom: 1px solid #f0f0f0; border-left: 6rpx solid transparent; padding-left: 14rpx; }
.epc-item.status-in { border-left-color: #34C759; background: #f0fff0; }
.epc-item.status-out { border-left-color: #999; background: #f5f5f5; }
.epc-item.status-scrap { border-left-color: #FF3B30; background: #fff0f0; }
.epc-item.status-unknown { border-left-color: #FF9500; background: #FFF9E6; }
.epc-index { font-size: 26rpx; color: #999; width: 50rpx; flex-shrink: 0; }
.epc-content { flex: 1; display: flex; flex-direction: column; }
.epc-text { font-size: 26rpx; color: #333; word-break: break-all; }
.epc-cat { font-size: 22rpx; color: #666; margin-top: 2rpx; }
.epc-status { font-size: 24rpx; font-weight: bold; margin-left: 8rpx; flex-shrink: 0; }
.status-in .epc-status { color: #34C759; }
.status-out .epc-status { color: #999; }
.status-scrap .epc-status { color: #FF3B30; }
.status-unknown .epc-status { color: #FF9500; }
.del-btn { font-size: 24rpx; color: #FF3B30; padding: 4rpx 12rpx; background: none; line-height: 1.5; margin-left: 10rpx; }
.empty-tip { text-align: center; color: #999; padding: 80rpx 0; font-size: 28rpx; }
.actions { padding-bottom: 30rpx; }
.scan-row { display: flex; gap: 20rpx; margin-bottom: 20rpx; }
.btn { height: 90rpx; line-height: 90rpx; text-align: center; border-radius: 12rpx; font-size: 30rpx; border: none; }
.btn[disabled] { opacity: 0.5; }
.scan-start { flex: 1; background: #34C759; color: #fff; }
.scan-stop { flex: 1; background: #FF9500; color: #fff; }
.outbound-btn { width: 100%; height: 100rpx; line-height: 100rpx; background: #FF9500; color: #fff; font-size: 36rpx; font-weight: bold; border-radius: 12rpx; }
```

- [ ] **步骤 5: 清理**

确认 `formatTime` 已从 methods 中移除（新模板中不再引用）。确认 no `components`、`computed` 或其他部分引用旧数据字段。确认 `const uhf` 和 `const db` 的 `require` 声明保留。

- [ ] **步骤 6: 静态验证**

运行: `grep -E "outboundItems|scannedList|handleEpc|confirmOutbound|inStockCount" pages/outbound/outbound.vue`
预期: 显示所有新引用。确认所有 `data()` 字段存在，每个模板事件处理程序存在，每个 `v-if`/`v-for` 绑定到已定义的数据。

- [ ] **步骤 7: 真机验证（未设偏好）**

在 HBuilderX 中，真机或安卓模拟器:
1. 出库 tab 显示「开始扫描」按钮 + 空列表提示。
2. 点击「开始扫描」→ 持 NFC 标签在附近 → 列表实时填充每个标签的状态颜色（在库绿色、已出库灰色、作废红色、未知橙色）。
3. 重复的 EPC 会被自动去重（不在列表中重复）。
4. 点击某个标签旁的 ✕ 移除它；点击「清空」清空全部。
5. 点击「停止扫描」→ 硬件正常停止。
6. 确认批量出库: 选择一个主要在库标签和其他状态的标签。确认对话框显示在库数量。确认 → 实际只处理在库标签，计数匹配（成功 X，失败 Y）。
7. 出库后，标签在库存查询中状态变为「已出库」，出库流水 tab 出现相应记录。
8. 重新打开时，之前扫描的标签不再被硬件读取 → 不会出现在列表中。

- [ ] **步骤 8: 提交**

```bash
git add pages/outbound/outbound.vue
git commit -m "feat: redesign outbound page for batch scan + batch outbound"
```

---

## 自我审查结果

- **规范覆盖**: §1 db 函数 → Task 1；§1 date presets + pagination → Task 2；§2 batch outbound → Task 3。所有需求都覆盖。
- **无占位符**: 所有代码块都是完整的实现。
- **类型一致性**: `getRecordsPage(type, startTime, limit, offset)` 签名在 Task 1 定义，Task 2 使用（参数顺序一致）。`outboundItems(epcs)` 在 Task 1 定义，返回 `{success, failed, details, error?}`，Task 3 使用。所有数据字段在 `data()` 中定义，在 template 中引用。
- **任务 2 和 3 是独立的** — 两者都依赖 Task 1，但互不依赖。可以按任意顺序实现。

## 执行交接

完成计划后，按用户喜好继续使用 superpowers:subagent-driven-development，在审查检查点中按 Task 1 → Task 2 → Task 3 的顺序执行。
