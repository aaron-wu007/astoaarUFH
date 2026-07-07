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
 * @param {string} epc - 标签 EPC
 * @param {string} categoryId - 目标品类 ID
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
      return {
        ok: false,
        reason: '该标签原属品类: ' + existing.categoryName + '，不可更改品类',
        existingItem: existing
      };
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
 * @param {string} epc - 标签 EPC
 * @returns {{ ok: boolean, reason?: string, item?: object }}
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
 * @param {string} epc - 标签 EPC
 * @returns {{ ok: boolean, reason?: string, item?: object }}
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
 * @param {string} keyword - 搜索关键词
 * @returns {Array} 匹配的库存项列表
 */
function searchInventory(keyword) {
  const inv = getInventory();
  if (!keyword) return inv.slice().sort((a, b) => b.inboundTime - a.inboundTime);
  const kw = keyword.toLowerCase();
  return inv.filter(item =>
    item.epc.toLowerCase().includes(kw) ||
    item.categoryName.toLowerCase().includes(kw)
  ).sort((a, b) => b.inboundTime - a.inboundTime);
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
    type: type,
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
 * @returns {Set<string>}
 */
function getExpectedEpcs() {
  const inv = getInventory();
  const epcs = inv.filter(item => item.status === 'in').map(item => item.epc);
  return new Set(epcs);
}

/**
 * 根据 EPC 列表查找库存项
 * @param {string[]} epcs
 * @returns {Array}
 */
function getInventoryByEpcs(epcs) {
  const inv = getInventory();
  const map = {};
  inv.forEach(item => { map[item.epc] = item; });
  return epcs.map(epc => map[epc] || { epc, categoryName: '未知', status: 'unknown' });
}

module.exports = {
  getCategories,
  getCategoryById,
  addCategory,
  updateCategory,
  deleteCategory,
  getInventory,
  getInventoryByEpc,
  checkEpcConstraint,
  inboundItems,
  outboundItem,
  scrapItem,
  searchInventory,
  getRecords,
  addRecord,
  getExpectedEpcs,
  getInventoryByEpcs
};
