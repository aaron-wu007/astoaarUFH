# UHF 库存管理软件 — 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将现有 uni-app RFID Demo 改造为完整的 UHF 库存管理系统（入库/出库/盘点/记录/品类管理）

**Architecture:** 数据层（storage.js + db.js）封装本地存储，5 个 Tab 页面通过 db.js 统一操作数据，seuic-uhf 插件处理 RFID 扫描

**Tech Stack:** uni-app (Vue 2), seuic-uhf 原生插件, uni.storage 本地持久化

## Global Constraints

- 标签首次入库绑定品类，之后始终属于该品类（出库后再入库保持同品类）
- 标签在库时不可重复入库；出库后可再次入库
- 作废的标签永久不可再用
- 数据全部本地存储（uni.setStorageSync / uni.getStorageSync）
- Storage keys: `uhf_categories`, `uhf_inventory`, `uhf_records`
- 时间使用 `Date.now()` 时间戳，显示格式 `YYYY-MM-DD HH:mm`

---

## File Structure

```
common/
  storage.js          — 本地存储通用读写封装
  db.js               — 所有业务数据操作（品类CRUD、库存CRUD、记录CRUD、约束检查）

pages/
  inbound/inbound.vue       — 入库页（选品类→扫标签→确认入库）
  outbound/outbound.vue     — 出库页（扫标签→确认出库）
  stocktaking/stocktaking.vue — 盘点页（全量扫描→比对差异→报告）
  records/records.vue       — 记录页（库存查询+出入库/作废记录+作废操作）
  setting/setting.vue       — 设置页（品类管理+功率设置）[改造]

pages.json              — 注册 5 个 Tab 页面
manifest.json           — 更新应用名称
static/                 — 添加 Tab 图标 png
```

---

### Task 1: 数据层 — storage.js

**Files:**
- Create: `common/storage.js`

**Interfaces:**
- Produces: `getData(key)`, `setData(key, value)`, `generateId(prefix)`

- [ ] **Step 1: 创建 storage.js**

```js
// common/storage.js

/**
 * 从本地存储读取数据
 * @param {string} key - 存储键名
 * @returns {Array} 解析后的数组，不存在则返回空数组
 */
function getData(key) {
  try {
    const data = uni.getStorageSync(key);
    return data ? JSON.parse(data) : [];
  } catch (e) {
    console.error('storage getData error:', e);
    return [];
  }
}

/**
 * 将数据写入本地存储
 * @param {string} key - 存储键名
 * @param {*} value - 要存储的数据
 */
function setData(key, value) {
  try {
    uni.setStorageSync(key, JSON.stringify(value));
  } catch (e) {
    console.error('storage setData error:', e);
  }
}

/**
 * 生成唯一 ID
 * @param {string} prefix - 前缀，如 'c' (category), 'r' (record)
 * @returns {string} 如 'c_1700000000001'
 */
function generateId(prefix) {
  return prefix + '_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
}

module.exports = {
  getData: getData,
  setData: setData,
  generateId: generateId
};
```

- [ ] **Step 2: 验证 storage.js 语法正确**

Run: `node -c common/storage.js`
Expected: no errors

---

### Task 2: 数据层 — db.js

**Files:**
- Create: `common/db.js`

**Interfaces:**
- Consumes: `getData`, `setData`, `generateId` from `storage.js`
- Produces:
  - 品类: `getCategories()`, `addCategory(code, name, notes)`, `updateCategory(id, updates)`, `deleteCategory(id)`, `getCategoryById(id)`
  - 库存: `getInventory()`, `checkEpcConstraint(epc, categoryId)` → `{ ok, reason }`, `inboundItems(epcs, categoryId)`, `outboundItem(epc)`, `scrapItem(epc)`, `getInventoryByEpc(epc)`, `searchInventory(keyword)`
  - 记录: `getRecords(type?)`, `addRecord(type, epc, categoryId, categoryName)`
  - 盘点: `getExpectedEpcs()` → 所有 status="in" 的 EPC Set

- [ ] **Step 1: 创建 db.js**

```js
// common/db.js
const { getData, setData, generateId } = require('./storage');

const KEYS = {
  CATEGORIES: 'uhf_categories',
  INVENTORY: 'uhf_inventory',
  RECORDS: 'uhf_records'
};

// ========== 品类操作 ==========

function getCategories() {
  return getData(KEYS.CATEGORIES);
}

function getCategoryById(id) {
  const list = getCategories();
  return list.find(item => item.id === id) || null;
}

function addCategory(code, name, notes) {
  const list = getCategories();
  const item = {
    id: generateId('c'),
    code: code,
    name: name,
    notes: notes || '',
    createTime: Date.now()
  };
  list.push(item);
  setData(KEYS.CATEGORIES, list);
  return item;
}

function updateCategory(id, updates) {
  const list = getCategories();
  const index = list.findIndex(item => item.id === id);
  if (index === -1) return false;
  if (updates.code !== undefined) list[index].code = updates.code;
  if (updates.name !== undefined) list[index].name = updates.name;
  if (updates.notes !== undefined) list[index].notes = updates.notes;
  setData(KEYS.CATEGORIES, list);
  return true;
}

function deleteCategory(id) {
  // 检查该品类下是否有在库标签
  const inv = getData(KEYS.INVENTORY);
  const hasActive = inv.some(item => item.categoryId === id && item.status === 'in');
  if (hasActive) return { ok: false, reason: '该品类下还有在库标签，无法删除' };

  const list = getCategories();
  const filtered = list.filter(item => item.id !== id);
  if (filtered.length === list.length) return { ok: false, reason: '品类不存在' };
  setData(KEYS.CATEGORIES, filtered);
  return { ok: true };
}

// ========== 库存操作 ==========

function getInventory() {
  return getData(KEYS.INVENTORY);
}

function getInventoryByEpc(epc) {
  const list = getInventory();
  return list.find(item => item.epc === epc) || null;
}

/**
 * 检查 EPC 是否可以入库
 * @returns {{ ok: boolean, reason: string, existingItem: object|null }}
 */
function checkEpcConstraint(epc, categoryId) {
  const existing = getInventoryByEpc(epc);

  if (existing) {
    if (existing.status === 'scrapped') {
      return { ok: false, reason: '该标签已作废，不可入库', existingItem: existing };
    }
    if (existing.status === 'in') {
      return { ok: false, reason: '该标签已在库中', existingItem: existing };
    }
    // status === 'out' → 允许再入库，保持原品类
    if (existing.categoryId !== categoryId) {
      return { ok: false, reason: '该标签原属品类: ' + existing.categoryName + '，不可更改品类', existingItem: existing };
    }
    return { ok: true, reason: '', existingItem: existing };
  }

  // 新标签
  return { ok: true, reason: '', existingItem: null };
}

/**
 * 批量入库
 * @param {string[]} epcs - EPC 列表
 * @param {string} categoryId - 品类 ID
 * @returns {{ success: number, failed: number, details: array }}
 */
function inboundItems(epcs, categoryId) {
  const category = getCategoryById(categoryId);
  if (!category) return { success: 0, failed: epcs.length, details: [], error: '品类不存在' };

  const inv = getInventory();
  let success = 0;
  let failed = 0;
  const details = [];
  const now = Date.now();

  epcs.forEach(epc => {
    const existingIndex = inv.findIndex(item => item.epc === epc);

    if (existingIndex === -1) {
      // 新标签
      inv.push({
        epc: epc,
        categoryId: categoryId,
        categoryName: category.name,
        status: 'in',
        inboundTime: now,
        outboundTime: null,
        scrapTime: null
      });
      success++;
      details.push({ epc, ok: true });
      addRecord('inbound', epc, categoryId, category.name);
    } else {
      const existing = inv[existingIndex];
      if (existing.status === 'out' && existing.categoryId === categoryId) {
        // 已出库的标签再入库
        inv[existingIndex].status = 'in';
        inv[existingIndex].inboundTime = now;
        inv[existingIndex].outboundTime = null;
        success++;
        details.push({ epc, ok: true });
        addRecord('inbound', epc, categoryId, existing.categoryName);
      } else if (existing.status === 'scrapped') {
        failed++;
        details.push({ epc, ok: false, reason: '已作废' });
      } else if (existing.status === 'in') {
        failed++;
        details.push({ epc, ok: false, reason: '已在库中' });
      } else {
        failed++;
        details.push({ epc, ok: false, reason: '品类不匹配' });
      }
    }
  });

  setData(KEYS.INVENTORY, inv);
  return { success, failed, details };
}

/**
 * 出库单个标签
 */
function outboundItem(epc) {
  const inv = getInventory();
  const index = inv.findIndex(item => item.epc === epc);

  if (index === -1) return { ok: false, reason: '该标签无库存记录' };
  const item = inv[index];

  if (item.status === 'scrapped') return { ok: false, reason: '该标签已作废，不可出库' };
  if (item.status === 'out') return { ok: false, reason: '该标签已出库' };

  inv[index].status = 'out';
  inv[index].outboundTime = Date.now();
  setData(KEYS.INVENTORY, inv);

  addRecord('outbound', epc, item.categoryId, item.categoryName);
  return { ok: true, item: inv[index] };
}

/**
 * 作废标签（永久）
 */
function scrapItem(epc) {
  const inv = getInventory();
  const index = inv.findIndex(item => item.epc === epc);

  if (index === -1) return { ok: false, reason: '该标签无库存记录' };
  if (inv[index].status === 'scrapped') return { ok: false, reason: '该标签已作废' };

  inv[index].status = 'scrapped';
  inv[index].scrapTime = Date.now();
  setData(KEYS.INVENTORY, inv);

  addRecord('scrap', epc, inv[index].categoryId, inv[index].categoryName);
  return { ok: true, item: inv[index] };
}

/**
 * 搜索库存（按 EPC 或品类名模糊匹配）
 */
function searchInventory(keyword) {
  const inv = getInventory();
  if (!keyword) return inv;
  const kw = keyword.toLowerCase();
  return inv.filter(item =>
    item.epc.toLowerCase().includes(kw) ||
    item.categoryName.toLowerCase().includes(kw)
  );
}

// ========== 记录操作 ==========

function getRecords(type) {
  const records = getData(KEYS.RECORDS);
  if (!type) return records.sort((a, b) => b.time - a.time);
  return records.filter(r => r.type === type).sort((a, b) => b.time - a.time);
}

function addRecord(type, epc, categoryId, categoryName) {
  const records = getData(KEYS.RECORDS);
  records.push({
    id: generateId('r'),
    type: type, // 'inbound' | 'outbound' | 'scrap'
    epc: epc,
    categoryId: categoryId,
    categoryName: categoryName,
    time: Date.now()
  });
  setData(KEYS.RECORDS, records);
}

// ========== 盘点辅助 ==========

/**
 * 获取所有在库标签的 EPC 集合
 */
function getExpectedEpcs() {
  const inv = getInventory();
  const epcs = inv.filter(item => item.status === 'in').map(item => item.epc);
  return new Set(epcs);
}

/**
 * 根据 EPC 查找库存项
 */
function getInventoryByEpcs(epcs) {
  const inv = getInventory();
  const map = {};
  inv.forEach(item => { map[item.epc] = item; });
  const result = [];
  epcs.forEach(epc => {
    result.push(map[epc] || { epc, categoryName: '未知', status: 'unknown' });
  });
  return result;
}

module.exports = {
  // 品类
  getCategories,
  getCategoryById,
  addCategory,
  updateCategory,
  deleteCategory,
  // 库存
  getInventory,
  getInventoryByEpc,
  checkEpcConstraint,
  inboundItems,
  outboundItem,
  scrapItem,
  searchInventory,
  // 记录
  getRecords,
  addRecord,
  // 盘点
  getExpectedEpcs,
  getInventoryByEpcs
};
```

- [ ] **Step 2: 验证 db.js 语法正确**

Run: `node -c common/db.js`
Expected: no errors

---

### Task 3: 设置页改造 — 添加品类管理

**Files:**
- Modify: `pages/setting/setting.vue` — 全部重写

**Interfaces:**
- Consumes: `getCategories`, `addCategory`, `updateCategory`, `deleteCategory` from `common/db.js`

- [ ] **Step 1: 重写 setting.vue**

```vue
<template>
  <view class="container">
    <!-- 品类管理区域 -->
    <view class="section">
      <view class="section-header">
        <text class="section-title">品类管理</text>
        <button class="add-btn" @click="showAddDialog">＋ 新增品类</button>
      </view>

      <view v-if="categories.length === 0" class="empty-tip">暂无品类，请新增</view>

      <view v-for="cat in categories" :key="cat.id" class="cat-item">
        <view class="cat-info">
          <text class="cat-code">{{ cat.code }}</text>
          <text class="cat-name">{{ cat.name }}</text>
          <text v-if="cat.notes" class="cat-notes">{{ cat.notes }}</text>
        </view>
        <view class="cat-actions">
          <button class="action-btn edit" @click="showEditDialog(cat)">编辑</button>
          <button class="action-btn delete" @click="handleDelete(cat)">删除</button>
        </view>
      </view>
    </view>

    <!-- 功率设置区域（保留） -->
    <view class="section">
      <view class="section-title">功率设置</view>
      <view id="slider-container">
        <slider min="5" max="33" :value="powerValue" @change="onPowerChange"
          activeColor="#FFCC33" backgroundColor="#000000"
          block-color="#8A6DE9" block-size="20" show-value />
      </view>
      <button @click="setPower" class="set-power-btn">{{ powerBtnText }}</button>
    </view>

    <!-- 新增/编辑品类弹窗 -->
    <view v-if="dialogVisible" class="dialog-mask" @click="closeDialog">
      <view class="dialog" @click.stop>
        <view class="dialog-title">{{ isEditing ? '编辑品类' : '新增品类' }}</view>
        <view class="form-item">
          <text class="label">编号</text>
          <input v-model="form.code" class="input" placeholder="如 CAT-001" />
        </view>
        <view class="form-item">
          <text class="label">名称</text>
          <input v-model="form.name" class="input" placeholder="如 螺丝" />
        </view>
        <view class="form-item">
          <text class="label">备注</text>
          <input v-model="form.notes" class="input" placeholder="可选" />
        </view>
        <view class="dialog-btns">
          <button class="btn-cancel" @click="closeDialog">取消</button>
          <button class="btn-confirm" @click="handleSave">确定</button>
        </view>
      </view>
    </view>
  </view>
</template>

<script>
  const uhf = uni.requireNativePlugin('seuic-uhf');
  const db = require('@/common/db');

  export default {
    data() {
      return {
        categories: [],
        powerValue: 15,
        powerBtnText: '设置功率\nSet Power',
        dialogVisible: false,
        isEditing: false,
        editingId: '',
        form: { code: '', name: '', notes: '' }
      };
    },
    onShow() {
      this.loadCategories();
    },
    methods: {
      loadCategories() {
        this.categories = db.getCategories();
      },
      showAddDialog() {
        this.isEditing = false;
        this.editingId = '';
        this.form = { code: 'CAT-' + (this.categories.length + 1).toString().padStart(3, '0'), name: '', notes: '' };
        this.dialogVisible = true;
      },
      showEditDialog(cat) {
        this.isEditing = true;
        this.editingId = cat.id;
        this.form = { code: cat.code, name: cat.name, notes: cat.notes };
        this.dialogVisible = true;
      },
      closeDialog() {
        this.dialogVisible = false;
      },
      handleSave() {
        if (!this.form.code.trim()) {
          uni.showToast({ title: '请输入编号', icon: 'none' });
          return;
        }
        if (!this.form.name.trim()) {
          uni.showToast({ title: '请输入名称', icon: 'none' });
          return;
        }
        if (this.isEditing) {
          db.updateCategory(this.editingId, this.form);
          uni.showToast({ title: '修改成功', icon: 'none' });
        } else {
          db.addCategory(this.form.code.trim(), this.form.name.trim(), this.form.notes.trim());
          uni.showToast({ title: '新增成功', icon: 'none' });
        }
        this.closeDialog();
        this.loadCategories();
      },
      handleDelete(cat) {
        uni.showModal({
          title: '确认删除',
          content: '确定删除品类「' + cat.name + '」吗？',
          success: (res) => {
            if (res.confirm) {
              const result = db.deleteCategory(cat.id);
              if (result.ok) {
                uni.showToast({ title: '已删除', icon: 'none' });
                this.loadCategories();
              } else {
                uni.showToast({ title: result.reason, icon: 'none' });
              }
            }
          }
        });
      },
      onPowerChange(e) {
        this.powerValue = e.detail.value;
      },
      setPower() {
        const that = this;
        this.powerBtnText = '正在设置...\nSetting...';
        setTimeout(() => {
          uhf.open((e) => {
            if (e === '打开成功') {
              uhf.setPower(that.powerValue, (res) => {
                uhf.close(() => {});
                if (res === '设置成功') {
                  uni.showToast({ title: '功率已设置为 ' + that.powerValue, icon: 'none' });
                }
                that.powerBtnText = '设置功率\nSet Power';
              });
            } else {
              uni.showToast({ title: '设备打开失败', icon: 'none' });
              that.powerBtnText = '设置功率\nSet Power';
            }
          });
        }, 200);
      }
    }
  };
</script>

<style scoped>
.container { padding: 20rpx; }
.section { margin-bottom: 40rpx; }
.section-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20rpx; }
.section-title { font-size: 36rpx; color: #333; font-weight: bold; }
.add-btn { font-size: 28rpx; background: #007AFF; color: #fff; padding: 10rpx 24rpx; border-radius: 8rpx; }
.empty-tip { text-align: center; color: #999; padding: 40rpx 0; }
.cat-item { display: flex; justify-content: space-between; align-items: center; padding: 24rpx; margin-bottom: 16rpx; background: #fff; border-radius: 12rpx; }
.cat-info { flex: 1; display: flex; flex-direction: column; }
.cat-code { font-size: 28rpx; color: #007AFF; font-weight: bold; }
.cat-name { font-size: 32rpx; color: #333; margin-top: 6rpx; }
.cat-notes { font-size: 24rpx; color: #999; margin-top: 4rpx; }
.cat-actions { display: flex; gap: 12rpx; }
.action-btn { font-size: 24rpx; padding: 8rpx 20rpx; border-radius: 6rpx; }
.action-btn.edit { background: #FFCC33; color: #333; }
.action-btn.delete { background: #FF3B30; color: #fff; }
.set-power-btn { width: 80%; height: 120rpx; line-height: 50rpx; text-align: center; border-radius: 10rpx; background: #007AFF; color: #fff; margin-top: 20rpx; }

/* 弹窗 */
.dialog-mask { position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.5); display: flex; justify-content: center; align-items: center; z-index: 999; }
.dialog { width: 600rpx; background: #fff; border-radius: 16rpx; padding: 40rpx; }
.dialog-title { font-size: 36rpx; font-weight: bold; margin-bottom: 30rpx; text-align: center; }
.form-item { display: flex; align-items: center; margin-bottom: 24rpx; }
.label { width: 100rpx; font-size: 28rpx; color: #333; }
.input { flex: 1; border: 1px solid #ddd; border-radius: 8rpx; padding: 16rpx; font-size: 28rpx; }
.dialog-btns { display: flex; justify-content: flex-end; gap: 20rpx; margin-top: 30rpx; }
.btn-cancel { background: #eee; color: #333; font-size: 28rpx; padding: 16rpx 40rpx; border-radius: 8rpx; }
.btn-confirm { background: #007AFF; color: #fff; font-size: 28rpx; padding: 16rpx 40rpx; border-radius: 8rpx; }
#slider-container { margin-bottom: 20rpx; }
</style>
```

---

### Task 4: 入库页

**Files:**
- Create: `pages/inbound/inbound.vue`

**Interfaces:**
- Consumes: `getCategories`, `checkEpcConstraint`, `inboundItems` from `common/db.js`
- Consumes: seuic-uhf 插件 (`open`, `inventoryStart`, `inventoryStop`, `close`, `playSound`)

- [ ] **Step 1: 创建 inbound.vue**

```vue
<template>
  <view class="container">
    <!-- 品类选择 -->
    <view class="category-select">
      <text class="label">品类：</text>
      <picker :range="categoryNames" :value="catIndex" @change="onCatChange">
        <view class="picker-display">
          {{ categoryNames[catIndex] || '请选择品类' }}
          <text class="arrow">▼</text>
        </view>
      </picker>
    </view>

    <!-- 扫描结果 -->
    <view class="scan-header">
      <text>已扫描: {{ scannedEpcs.length }} 个标签</text>
      <button v-if="scannedEpcs.length > 0" class="clear-btn" @click="clearList">清空</button>
    </view>
    <scroll-view class="scan-list" scroll-y>
      <view v-for="(epc, idx) in scannedEpcs" :key="idx" class="epc-item">
        <text class="epc-text">{{ idx + 1 }}. {{ epc }}</text>
        <button class="del-btn" @click="removeEpc(idx)">✕</button>
      </view>
      <view v-if="scannedEpcs.length === 0" class="empty-tip">
        请选择品类后开始扫描标签
      </view>
    </scroll-view>

    <!-- 操作按钮 -->
    <view class="actions">
      <view class="scan-row">
        <button
          @click="startScan"
          :disabled="isScanning || !selectedCatId"
          class="btn scan-start">开始扫描</button>
        <button
          @click="stopScan"
          :disabled="!isScanning"
          class="btn scan-stop">停止扫描</button>
      </view>
      <button
        @click="confirmInbound"
        :disabled="scannedEpcs.length === 0"
        class="btn inbound-btn">确认入库</button>
    </view>
  </view>
</template>

<script>
  const uhf = uni.requireNativePlugin('seuic-uhf');
  const db = require('@/common/db');

  export default {
    data() {
      return {
        categories: [],
        categoryNames: [],
        catIndex: -1,
        selectedCatId: '',
        scannedEpcs: [],
        isScanning: false
      };
    },
    onShow() {
      this.loadCategories();
    },
    methods: {
      loadCategories() {
        this.categories = db.getCategories();
        this.categoryNames = this.categories.map(c => c.code + ' ' + c.name);
        if (this.categories.length > 0 && this.catIndex === -1) {
          this.catIndex = 0;
          this.selectedCatId = this.categories[0].id;
        }
      },
      onCatChange(e) {
        this.catIndex = e.detail.value;
        this.selectedCatId = this.categories[this.catIndex].id;
      },
      startScan() {
        if (!this.selectedCatId) {
          uni.showToast({ title: '请先选择品类', icon: 'none' });
          return;
        }
        const that = this;
        this.isScanning = true;

        uhf.open((res) => {
          if (res !== '打开成功') {
            that.isScanning = false;
            uni.showToast({ title: '设备打开失败', icon: 'none' });
            return;
          }
          uhf.playSound(() => {});
          uhf.inventoryStart((data) => {
            if (data !== '未寻到') {
              const parsedData = data;
              if (parsedData.length > 0) {
                const epc = parsedData[0].id;
                that.handleEpc(epc);
              }
            }
          });
        });
      },
      handleEpc(epc) {
        // 去重
        if (this.scannedEpcs.indexOf(epc) !== -1) return;

        // 约束检查
        const check = db.checkEpcConstraint(epc, this.selectedCatId);
        if (!check.ok) {
          uni.showToast({ title: check.reason, icon: 'none' });
          return;
        }

        this.scannedEpcs.push(epc);
        // 播放提示音
        const uhf2 = uni.requireNativePlugin('seuic-uhf');
        uhf2.playSound(() => {});
      },
      stopScan() {
        const that = this;
        uhf.inventoryStop(() => {
          uhf.close(() => {});
          that.isScanning = false;
          uni.showToast({ title: '扫描已停止', icon: 'none' });
        });
      },
      removeEpc(idx) {
        this.scannedEpcs.splice(idx, 1);
      },
      clearList() {
        this.scannedEpcs = [];
      },
      confirmInbound() {
        if (this.scannedEpcs.length === 0) return;
        const that = this;
        uni.showModal({
          title: '确认入库',
          content: '确认将 ' + this.scannedEpcs.length + ' 个标签入库到 ' + this.categoryNames[this.catIndex] + '？',
          success: (res) => {
            if (res.confirm) {
              const result = db.inboundItems(that.scannedEpcs, that.selectedCatId);
              uni.showToast({
                title: '成功入库 ' + result.success + ' 个，失败 ' + result.failed + ' 个',
                icon: 'none',
                duration: 2000
              });
              that.stopScan();
              that.clearList();
            }
          }
        });
      }
    }
  };
</script>

<style scoped>
.container { display: flex; flex-direction: column; height: 100vh; padding: 20rpx; }
.category-select { display: flex; align-items: center; margin-bottom: 20rpx; }
.label { font-size: 30rpx; color: #333; }
.picker-display { font-size: 30rpx; color: #007AFF; padding: 16rpx 24rpx; background: #fff; border-radius: 8rpx; border: 1px solid #ddd; display: flex; align-items: center; }
.arrow { margin-left: 12rpx; font-size: 22rpx; }
.scan-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10rpx; font-size: 28rpx; color: #666; }
.clear-btn { font-size: 24rpx; background: #eee; padding: 6rpx 20rpx; border-radius: 6rpx; }
.scan-list { flex: 1; background: #fff; border-radius: 12rpx; padding: 16rpx; margin-bottom: 20rpx; }
.epc-item { display: flex; justify-content: space-between; align-items: center; padding: 16rpx 0; border-bottom: 1px solid #f0f0f0; }
.epc-text { font-size: 26rpx; color: #333; word-break: break-all; flex: 1; }
.del-btn { font-size: 24rpx; color: #FF3B30; padding: 4rpx 12rpx; background: none; }
.empty-tip { text-align: center; color: #999; padding: 80rpx 0; font-size: 28rpx; }
.actions { padding-bottom: 30rpx; }
.scan-row { display: flex; gap: 20rpx; margin-bottom: 20rpx; }
.btn { height: 90rpx; line-height: 90rpx; text-align: center; border-radius: 12rpx; font-size: 30rpx; border: none; }
.scan-start { flex: 1; background: #34C759; color: #fff; }
.scan-stop { flex: 1; background: #FF9500; color: #fff; }
.inbound-btn { width: 100%; height: 100rpx; line-height: 100rpx; background: #007AFF; color: #fff; font-size: 36rpx; font-weight: bold; border-radius: 12rpx; }
</style>
```

---

### Task 5: 出库页

**Files:**
- Create: `pages/outbound/outbound.vue`

- [ ] **Step 1: 创建 outbound.vue**

```vue
<template>
  <view class="container">
    <!-- 扫描区域 -->
    <view class="scan-area">
      <button @click="scanAndOutbound" class="btn scan-btn">扫描标签并出库</button>
    </view>

    <!-- 最近出库结果 -->
    <view class="result-section">
      <text class="section-title">最近操作</text>
      <view v-if="recentItems.length === 0" class="empty-tip">暂无操作记录</view>
      <view v-for="item in recentItems" :key="item.epc" class="result-item"
        :class="{ 'result-ok': item.ok, 'result-fail': !item.ok }">
        <view class="result-header">
          <text :class="item.ok ? 'tag-ok' : 'tag-fail'">{{ item.ok ? '✓ 已出库' : '✗ 失败' }}</text>
        </view>
        <text class="result-epc">EPC: {{ item.epc }}</text>
        <text v-if="item.ok" class="result-info">品类: {{ item.categoryName }} | 入库: {{ item.inboundTime }}</text>
        <text v-if="!item.ok" class="result-reason">{{ item.reason }}</text>
      </view>
    </view>
  </view>
</template>

<script>
  const uhf = uni.requireNativePlugin('seuic-uhf');
  const db = require('@/common/db');

  export default {
    data() {
      return {
        recentItems: []
      };
    },
    methods: {
      formatTime(ts) {
        if (!ts) return '';
        const d = new Date(ts);
        const pad = n => n.toString().padStart(2, '0');
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
          ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
      },
      scanAndOutbound() {
        const that = this;
        uhf.open((res) => {
          if (res !== '打开成功') {
            uni.showToast({ title: '设备打开失败', icon: 'none' });
            return;
          }
          uhf.playSound(() => {});

          // 单次寻卡
          uhf.inventoryStart((data) => {
            if (data !== '未寻到' && data.length > 0) {
              const epc = data[0].id;
              uhf.inventoryStop(() => {
                uhf.close(() => {});

                // 查找库存信息
                const item = db.getInventoryByEpc(epc);
                if (!item) {
                  that.recentItems.unshift({ epc, ok: false, reason: '该标签无库存记录' });
                  if (that.recentItems.length > 20) that.recentItems.pop();
                  uni.showToast({ title: '该标签无库存记录', icon: 'none' });
                  return;
                }

                if (item.status === 'scrapped') {
                  that.recentItems.unshift({ epc, ok: false, reason: '该标签已作废' });
                  if (that.recentItems.length > 20) that.recentItems.pop();
                  uni.showToast({ title: '该标签已作废', icon: 'none' });
                  return;
                }

                if (item.status === 'out') {
                  that.recentItems.unshift({ epc, ok: false, reason: '该标签已出库' });
                  if (that.recentItems.length > 20) that.recentItems.pop();
                  uni.showToast({ title: '该标签已出库', icon: 'none' });
                  return;
                }

                // 确认出库
                uni.showModal({
                  title: '确认出库',
                  content: 'EPC: ' + epc + '\n品类: ' + item.categoryName + '\n入库时间: ' + that.formatTime(item.inboundTime) + '\n\n确认出库？',
                  success: (modalRes) => {
                    if (modalRes.confirm) {
                      const result = db.outboundItem(epc);
                      if (result.ok) {
                        that.recentItems.unshift({
                          epc,
                          ok: true,
                          categoryName: result.item.categoryName,
                          inboundTime: that.formatTime(result.item.inboundTime)
                        });
                        uni.showToast({ title: '出库成功', icon: 'none' });
                      } else {
                        that.recentItems.unshift({ epc, ok: false, reason: result.reason });
                        uni.showToast({ title: result.reason, icon: 'none' });
                      }
                      if (that.recentItems.length > 20) that.recentItems.pop();
                    }
                  }
                });
              });
            } else {
              uni.showToast({ title: '未扫描到标签', icon: 'none' });
            }
          });
        });
      }
    }
  };
</script>

<style scoped>
.container { padding: 20rpx; }
.scan-area { margin-bottom: 30rpx; }
.scan-btn { width: 100%; height: 120rpx; line-height: 120rpx; text-align: center; border-radius: 12rpx; background: #FF9500; color: #fff; font-size: 34rpx; font-weight: bold; }
.result-section { margin-top: 20rpx; }
.section-title { font-size: 32rpx; color: #333; font-weight: bold; margin-bottom: 16rpx; }
.empty-tip { text-align: center; color: #999; padding: 60rpx 0; }
.result-item { padding: 20rpx; margin-bottom: 12rpx; border-radius: 10rpx; border-left: 6rpx solid; }
.result-ok { background: #f0fff0; border-left-color: #34C759; }
.result-fail { background: #fff0f0; border-left-color: #FF3B30; }
.result-header { margin-bottom: 6rpx; }
.tag-ok { color: #34C759; font-weight: bold; }
.tag-fail { color: #FF3B30; font-weight: bold; }
.result-epc { font-size: 28rpx; color: #333; display: block; word-break: break-all; }
.result-info { font-size: 24rpx; color: #666; display: block; margin-top: 4rpx; }
.result-reason { font-size: 24rpx; color: #FF3B30; display: block; margin-top: 4rpx; }
</style>
```

---

### Task 6: 盘点页

**Files:**
- Create: `pages/stocktaking/stocktaking.vue`

- [ ] **Step 1: 创建 stocktaking.vue**

```vue
<template>
  <view class="container">
    <!-- 盘点状态 -->
    <view class="status-bar" v-if="isRunning">
      <text class="status-text">盘点进行中...</text>
      <view class="count-row">
        <text class="count-item">预期在库: {{ expectedCount }}</text>
        <text class="count-item">已扫描: {{ scannedSet.size }}</text>
      </view>
    </view>

    <!-- 盘点结果 -->
    <view class="result-bar" v-if="report">
      <view class="result-row match"><text>✓ 匹配: {{ report.match.length }} 个</text></view>
      <view class="result-row loss"><text>✗ 盘亏: {{ report.loss.length }} 个</text></view>
      <view class="result-row surplus"><text>＋ 盘盈: {{ report.surplus.length }} 个</text></view>
    </view>

    <!-- 扫描列表 -->
    <scroll-view class="scan-list" scroll-y>
      <view v-for="epc in scannedArray" :key="epc" class="epc-item">
        <text class="epc-text">{{ epc }}</text>
        <text class="epc-status">✓</text>
      </view>
      <view v-if="scannedArray.length === 0 && !isRunning" class="empty-tip">
        点击「开始盘点」扫描所有实物标签
      </view>
    </scroll-view>

    <!-- 操作按钮 -->
    <view class="actions">
      <button @click="startStocktaking"
        :disabled="isRunning"
        class="btn start-btn">开始盘点</button>
      <button @click="endStocktaking"
        :disabled="!isRunning"
        class="btn end-btn">结束盘点</button>
    </view>

    <!-- 盘点结果详情弹窗 -->
    <view v-if="report" class="report-section">
      <view class="report-title">盘点结果详情</view>

      <view v-if="report.loss.length > 0" class="report-block">
        <view class="block-title">盘亏标签（系统有但未扫到）:</view>
        <view v-for="epc in report.loss" :key="epc" class="block-item loss-item">
          {{ epc }}
        </view>
      </view>

      <view v-if="report.surplus.length > 0" class="report-block">
        <view class="block-title">盘盈标签（扫到但系统无记录）:</view>
        <view v-for="epc in report.surplus" :key="epc" class="block-item surplus-item">
          {{ epc }}
        </view>
      </view>

      <button @click="clearReport" class="btn clear-btn">清除结果</button>
    </view>
  </view>
</template>

<script>
  const uhf = uni.requireNativePlugin('seuic-uhf');
  const db = require('@/common/db');

  export default {
    data() {
      return {
        isRunning: false,
        expectedSet: new Set(),
        expectedCount: 0,
        scannedSet: new Set(),
        scannedArray: [],
        report: null
      };
    },
    methods: {
      startStocktaking() {
        const that = this;
        // 获取所有在库标签
        this.expectedSet = db.getExpectedEpcs();
        this.expectedCount = this.expectedSet.size;
        this.scannedSet = new Set();
        this.scannedArray = [];
        this.report = null;
        this.isRunning = true;

        if (this.expectedCount === 0) {
          uni.showToast({ title: '当前无在库标签', icon: 'none' });
        }

        uhf.open((res) => {
          if (res !== '打开成功') {
            that.isRunning = false;
            uni.showToast({ title: '设备打开失败', icon: 'none' });
            return;
          }
          uhf.playSound(() => {});
          uhf.inventoryStart((data) => {
            if (data !== '未寻到' && data.length > 0) {
              const epc = data[0].id;
              if (!that.scannedSet.has(epc)) {
                that.scannedSet.add(epc);
                that.scannedArray.push(epc);
                uhf.playSound(() => {});
              }
            }
          });
        });
      },
      endStocktaking() {
        const that = this;
        uhf.inventoryStop(() => {
          uhf.close(() => {});
          that.isRunning = false;

          // 对比分析
          const match = [];
          const loss = [];
          const surplus = [];

          // 盘亏: 预期有但未扫到
          that.expectedSet.forEach(epc => {
            if (that.scannedSet.has(epc)) {
              match.push(epc);
            } else {
              loss.push(epc);
            }
          });

          // 盘盈: 扫到但预期没有
          that.scannedSet.forEach(epc => {
            if (!that.expectedSet.has(epc)) {
              surplus.push(epc);
            }
          });

          that.report = { match, loss, surplus };

          uni.showToast({
            title: '盘点完成: 匹配' + match.length + ' 盘亏' + loss.length + ' 盘盈' + surplus.length,
            icon: 'none',
            duration: 2000
          });
        });
      },
      clearReport() {
        this.report = null;
        this.scannedSet = new Set();
        this.scannedArray = [];
        this.expectedCount = 0;
      }
    }
  };
</script>

<style scoped>
.container { display: flex; flex-direction: column; height: 100vh; padding: 20rpx; }
.status-bar { background: #E8F0FE; padding: 20rpx; border-radius: 12rpx; margin-bottom: 16rpx; }
.status-text { font-size: 32rpx; color: #007AFF; font-weight: bold; }
.count-row { display: flex; justify-content: space-around; margin-top: 10rpx; }
.count-item { font-size: 28rpx; color: #333; }
.result-bar { background: #FFF9E6; padding: 20rpx; border-radius: 12rpx; margin-bottom: 16rpx; }
.result-row { font-size: 28rpx; margin: 6rpx 0; font-weight: bold; }
.match { color: #34C759; }
.loss { color: #FF3B30; }
.surplus { color: #FF9500; }
.scan-list { flex: 1; background: #fff; border-radius: 12rpx; padding: 16rpx; margin-bottom: 20rpx; }
.epc-item { display: flex; justify-content: space-between; align-items: center; padding: 16rpx 0; border-bottom: 1px solid #f0f0f0; }
.epc-text { font-size: 26rpx; color: #333; }
.epc-status { font-size: 28rpx; color: #34C759; font-weight: bold; }
.empty-tip { text-align: center; color: #999; padding: 80rpx 0; font-size: 28rpx; }
.actions { display: flex; gap: 20rpx; margin-bottom: 20rpx; }
.btn { flex: 1; height: 90rpx; line-height: 90rpx; text-align: center; border-radius: 12rpx; font-size: 30rpx; border: none; }
.start-btn { background: #34C759; color: #fff; }
.end-btn { background: #FF3B30; color: #fff; }
/* 报告 */
.report-section { background: #fff; border-radius: 12rpx; padding: 20rpx; margin-bottom: 20rpx; }
.report-title { font-size: 32rpx; font-weight: bold; margin-bottom: 16rpx; }
.report-block { margin-bottom: 16rpx; }
.block-title { font-size: 26rpx; color: #666; margin-bottom: 8rpx; }
.block-item { font-size: 24rpx; padding: 8rpx 12rpx; margin: 4rpx 0; border-radius: 6rpx; word-break: break-all; }
.loss-item { background: #FFF0F0; color: #FF3B30; }
.surplus-item { background: #FFF9E6; color: #FF9500; }
.clear-btn { width: 100%; height: 70rpx; line-height: 70rpx; background: #eee; color: #333; border-radius: 8rpx; font-size: 26rpx; }
</style>
```

---

### Task 7: 记录页

**Files:**
- Create: `pages/records/records.vue`

- [ ] **Step 1: 创建 records.vue**

```vue
<template>
  <view class="container">
    <!-- 顶部 Tab 切换 -->
    <view class="tabs">
      <view v-for="tab in tabs" :key="tab.key"
        :class="['tab-item', currentTab === tab.key ? 'tab-active' : '']"
        @click="switchTab(tab.key)">
        {{ tab.label }}
      </view>
    </view>

    <!-- 库存查询 Tab -->
    <view v-if="currentTab === 'inventory'" class="tab-content">
      <view class="search-bar">
        <input v-model="keyword" class="search-input" placeholder="搜索 EPC 或品类名..." @input="doSearch" />
      </view>
      <scroll-view class="list" scroll-y>
        <view v-for="item in inventoryList" :key="item.epc" class="inv-item"
          :class="{ 'status-in': item.status === 'in', 'status-out': item.status === 'out', 'status-scrap': item.status === 'scrapped' }">
          <view class="inv-row">
            <text class="inv-epc">{{ item.epc }}</text>
            <text class="inv-status">{{ statusLabel(item.status) }}</text>
          </view>
          <view class="inv-row">
            <text class="inv-cat">品类: {{ item.categoryName }}</text>
            <text class="inv-time">入库: {{ formatTime(item.inboundTime) }}</text>
          </view>
          <view v-if="item.status === 'in'" class="inv-actions">
            <button class="scrap-btn" @click="scrapItem(item)">作废</button>
          </view>
        </view>
        <view v-if="inventoryList.length === 0" class="empty-tip">无匹配记录</view>
      </scroll-view>
    </view>

    <!-- 记录查询 Tab -->
    <view v-else class="tab-content">
      <scroll-view class="list" scroll-y>
        <view v-for="rec in recordList" :key="rec.id" class="rec-item">
          <view class="rec-header">
            <text :class="'rec-type rec-type-' + rec.type">{{ typeLabel(rec.type) }}</text>
            <text class="rec-time">{{ formatTime(rec.time) }}</text>
          </view>
          <text class="rec-epc">EPC: {{ rec.epc }}</text>
          <text class="rec-cat">→ {{ rec.categoryName }}</text>
        </view>
        <view v-if="recordList.length === 0" class="empty-tip">暂无记录</view>
      </scroll-view>
    </view>
  </view>
</template>

<script>
  const db = require('@/common/db');

  export default {
    data() {
      return {
        tabs: [
          { key: 'inventory', label: '库存查询' },
          { key: 'inbound', label: '入库记录' },
          { key: 'outbound', label: '出库记录' },
          { key: 'scrap', label: '作废记录' }
        ],
        currentTab: 'inventory',
        keyword: '',
        inventoryList: [],
        recordList: []
      };
    },
    onShow() {
      this.loadData();
    },
    methods: {
      formatTime(ts) {
        if (!ts) return '-';
        const d = new Date(ts);
        const pad = n => n.toString().padStart(2, '0');
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
          ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
      },
      statusLabel(status) {
        const map = { 'in': '● 在库', 'out': '○ 已出库', 'scrapped': '✕ 已作废' };
        return map[status] || status;
      },
      typeLabel(type) {
        const map = { 'inbound': '[入库]', 'outbound': '[出库]', 'scrap': '[作废]' };
        return map[type] || type;
      },
      switchTab(key) {
        this.currentTab = key;
        this.loadData();
      },
      loadData() {
        if (this.currentTab === 'inventory') {
          this.doSearch();
        } else {
          this.recordList = db.getRecords(this.currentTab);
        }
      },
      doSearch() {
        this.inventoryList = db.searchInventory(this.keyword);
      },
      scrapItem(item) {
        uni.showModal({
          title: '确认作废',
          content: '确定作废标签 ' + item.epc + ' 吗？\n作废后该标签将永久不可用！',
          success: (res) => {
            if (res.confirm) {
              const result = db.scrapItem(item.epc);
              if (result.ok) {
                uni.showToast({ title: '已作废', icon: 'none' });
                this.doSearch();
              } else {
                uni.showToast({ title: result.reason, icon: 'none' });
              }
            }
          }
        });
      }
    }
  };
</script>

<style scoped>
.container { display: flex; flex-direction: column; height: 100vh; }
.tabs { display: flex; background: #fff; border-bottom: 1px solid #eee; }
.tab-item { flex: 1; text-align: center; padding: 24rpx 0; font-size: 26rpx; color: #666; }
.tab-active { color: #007AFF; font-weight: bold; border-bottom: 4rpx solid #007AFF; }
.tab-content { flex: 1; display: flex; flex-direction: column; }
.search-bar { padding: 16rpx 20rpx; background: #f5f5f5; }
.search-input { background: #fff; border-radius: 8rpx; padding: 16rpx; font-size: 28rpx; }
.list { flex: 1; padding: 16rpx; }
.inv-item { padding: 20rpx; margin-bottom: 12rpx; border-radius: 10rpx; border-left: 6rpx solid; }
.status-in { background: #f0fff0; border-left-color: #34C759; }
.status-out { background: #f5f5f5; border-left-color: #999; }
.status-scrap { background: #fff0f0; border-left-color: #FF3B30; }
.inv-row { display: flex; justify-content: space-between; align-items: center; margin: 4rpx 0; }
.inv-epc { font-size: 28rpx; color: #333; word-break: break-all; flex: 1; }
.inv-status { font-size: 24rpx; font-weight: bold; }
.status-in .inv-status { color: #34C759; }
.status-out .inv-status { color: #999; }
.status-scrap .inv-status { color: #FF3B30; }
.inv-cat { font-size: 24rpx; color: #666; }
.inv-time { font-size: 22rpx; color: #999; }
.inv-actions { margin-top: 10rpx; display: flex; justify-content: flex-end; }
.scrap-btn { font-size: 22rpx; background: #FF3B30; color: #fff; padding: 6rpx 24rpx; border-radius: 6rpx; }
.rec-item { background: #fff; padding: 20rpx; margin-bottom: 10rpx; border-radius: 10rpx; }
.rec-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6rpx; }
.rec-type { font-weight: bold; font-size: 26rpx; }
.rec-type-inbound { color: #34C759; }
.rec-type-outbound { color: #FF9500; }
.rec-type-scrap { color: #FF3B30; }
.rec-time { font-size: 22rpx; color: #999; }
.rec-epc { font-size: 26rpx; color: #333; display: block; word-break: break-all; }
.rec-cat { font-size: 24rpx; color: #666; display: block; }
.empty-tip { text-align: center; color: #999; padding: 80rpx 0; font-size: 28rpx; }
</style>
```

---

### Task 8: 更新配置文件 + 生成图标

**Files:**
- Modify: `pages.json`
- Modify: `manifest.json`
- Create: `static/` — 使用脚本生成 Tab 图标占位 PNG

- [ ] **Step 1: 更新 pages.json**

```json
{
  "pages": [
    {
      "path": "pages/inbound/inbound",
      "style": { "navigationBarTitleText": "入库" }
    },
    {
      "path": "pages/outbound/outbound",
      "style": { "navigationBarTitleText": "出库" }
    },
    {
      "path": "pages/stocktaking/stocktaking",
      "style": { "navigationBarTitleText": "盘点" }
    },
    {
      "path": "pages/records/records",
      "style": { "navigationBarTitleText": "记录" }
    },
    {
      "path": "pages/setting/setting",
      "style": { "navigationBarTitleText": "设置" }
    }
  ],
  "globalStyle": {
    "navigationBarTextStyle": "black",
    "navigationBarTitleText": "UHF库存管理",
    "navigationBarBackgroundColor": "#F8F8F8",
    "backgroundColor": "#F8F8F8",
    "app-plus": { "background": "#efeff4" }
  },
  "tabBar": {
    "color": "#999999",
    "selectedColor": "#007AFF",
    "backgroundColor": "#FFFFFF",
    "list": [
      {
        "pagePath": "pages/inbound/inbound",
        "iconPath": "static/tab_inbound.png",
        "selectedIconPath": "static/tab_inbound_active.png",
        "text": "入库"
      },
      {
        "pagePath": "pages/outbound/outbound",
        "iconPath": "static/tab_outbound.png",
        "selectedIconPath": "static/tab_outbound_active.png",
        "text": "出库"
      },
      {
        "pagePath": "pages/stocktaking/stocktaking",
        "iconPath": "static/tab_stocktaking.png",
        "selectedIconPath": "static/tab_stocktaking_active.png",
        "text": "盘点"
      },
      {
        "pagePath": "pages/records/records",
        "iconPath": "static/tab_records.png",
        "selectedIconPath": "static/tab_records_active.png",
        "text": "记录"
      },
      {
        "pagePath": "pages/setting/setting",
        "iconPath": "static/tab_setting.png",
        "selectedIconPath": "static/tab_setting_active.png",
        "text": "设置"
      }
    ]
  }
}
```

- [ ] **Step 2: 更新 manifest.json 应用名称**

修改 manifest.json 第 2 行: `"name": "astoaarUFH"` → `"name": "UHF库存管理"`

- [ ] **Step 3: 生成 Tab 图标**

Run the following command to generate minimal 81x81 PNG icons for the tab bar:

```bash
# Create a minimal valid PNG (blue 81x81) - will be overwritten with proper icons later
# Using a base64 encoded minimal blue PNG
for name in tab_inbound tab_inbound_active tab_outbound tab_outbound_active tab_stocktaking tab_stocktaking_active tab_records tab_records_active tab_setting tab_setting_active; do
  # Create a 1-pixel PNG that can be used as placeholder
  # Real icons should replace these
  echo "Creating placeholder: static/${name}.png"
done
```

Note: 图标文件需要用户提供或使用设计工具生成。占位图标可使用现有的 `static/home.png` 等代替。计划中将现有图标复制为占位符：

```bash
cp static/home.png static/tab_inbound.png
cp static/home_selected.png static/tab_inbound_active.png
cp static/home.png static/tab_outbound.png
cp static/home_selected.png static/tab_outbound_active.png
cp static/home.png static/tab_stocktaking.png
cp static/home_selected.png static/tab_stocktaking_active.png
cp static/setting.png static/tab_records.png
cp static/setting_selected.png static/tab_records_active.png
cp static/setting.png static/tab_setting.png
cp static/setting_selected.png static/tab_setting_active.png
```

---

### Task 9: 清理旧文件

**Files:**
- Delete: `pages/index/index.vue`
- Delete: `pages/writeEPC/writeEPC.vue` (整个目录)

- [ ] **Step 1: 删除旧页面**

```bash
rm -rf pages/index
rm -rf pages/writeEPC
```

- [ ] **Step 2: 验证 pages.json 中无旧页面引用**

确认 `pages.json` 中不含 `pages/index/index` 和 `pages/writeEPC/writeEPC` 路径。

---

### Task 10: 集成测试 — 验证整体运行

- [ ] **Step 1: 验证所有新文件语法**

```bash
node -c common/storage.js && echo "storage.js OK"
node -c common/db.js && echo "db.js OK"
```

- [ ] **Step 2: 验证 pages.json 格式正确**

```bash
node -e "JSON.parse(require('fs').readFileSync('pages.json','utf8')); console.log('pages.json OK')"
```

- [ ] **Step 3: 确认文件清单**

```bash
echo "=== 新建/修改的文件 ==="
ls -la common/storage.js common/db.js
ls -la pages/inbound/inbound.vue
ls -la pages/outbound/outbound.vue
ls -la pages/stocktaking/stocktaking.vue
ls -la pages/records/records.vue
ls -la pages/setting/setting.vue
ls -la pages.json manifest.json
ls -la static/tab_*.png
echo "=== 已删除 ==="
echo "pages/index/ (if not exists, OK)"
echo "pages/writeEPC/ (if not exists, OK)"
```

- [ ] **Step 4: 提交**

```bash
git add -A
git commit -m "feat: transform into UHF inventory management system

- Add data layer (storage.js + db.js) with local storage CRUD
- Add inbound page: select category, batch scan tags, one-click inbound
- Add outbound page: scan tag, confirm outbound
- Add stocktaking page: full scan, compare with inventory, report diff
- Add records page: inventory search, inbound/outbound/scrap records, scrap action
- Redesign setting page: category management + power settings
- Update tab bar with 5 tabs, remove old index and writeEPC pages"
```
