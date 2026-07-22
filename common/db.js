// common/db.js
// SQLite 持久化层 —— 替代 uni.setStorageSync/getStorageSync
// 数据库文件位于 _doc/uhf.db（App 私有文档目录，不随卸载保留？注意：_doc 目录会保留）

const DB_NAME = 'uhf';
var backup = require('./backup.js');

// ========== SQLite Promise 封装 ==========

/**
 * 打开/创建数据库
 */
function openDb() {
  return new Promise((resolve, reject) => {
    plus.sqlite.openDatabase({
      name: DB_NAME,
      path: '_doc/uhf.db',
      success: function () { resolve(); },
      fail: function (e) {
        // code -1402「Same Name Already Open」：数据库已打开，视为成功（防止重复 open 报错）
        if (e && (e.code === -1402 || (e.message && e.message.indexOf('Same Name Already Open') !== -1))) {
          resolve();
        } else {
          reject(e);
        }
      }
    });
  });
}

/**
 * 执行非查询 SQL（CREATE/INSERT/UPDATE/DELETE）
 */
function executeSql(sql, params) {
  // plus.sqlite.executeSql 不支持参数化，将 params 拼接到 SQL 中
  var finalSql = params ? bindParams(sql, params) : sql;
  return new Promise(function (resolve, reject) {
    plus.sqlite.executeSql({
      name: DB_NAME,
      sql: finalSql,
      success: function () { resolve(); },
      fail: function (e) { reject(e); }
    });
  });
}

/**
 * 执行查询 SQL（SELECT），返回行数组
 */
function selectSql(sql, params) {
  var finalSql = params ? bindParams(sql, params) : sql;
  return new Promise(function (resolve, reject) {
    plus.sqlite.selectSql({
      name: DB_NAME,
      sql: finalSql,
      success: function (rows) { resolve(rows || []); },
      fail: function (e) { reject(e); }
    });
  });
}

/**
 * 简易参数绑定：将 ? 占位符替换为转义后的值
 */
function bindParams(sql, params) {
  var idx = 0;
  return sql.replace(/\?/g, function () {
    var val = params[idx++];
    if (val === null || val === undefined) return 'NULL';
    if (typeof val === 'number') return String(val);
    // 字符串：转义单引号并加引号
    return "'" + String(val).replace(/'/g, "''") + "'";
  });
}

// ========== ID 生成 ==========

function generateId(prefix) {
  return prefix + '_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
}

// ========== 初始化 & 迁移 ==========

var _initialized = false;
var _initPromise = null;

/**
 * 确保数据库已初始化（幂等）
 */
function ensureInit() {
  if (_initialized) return Promise.resolve();
  if (_initPromise) return _initPromise;
  _initPromise = initDatabase().then(function () {
    _initialized = true;
  }).catch(function (e) {
    // 初始化失败不要永久缓存被拒绝的 promise，清空以便下次重试
    _initPromise = null;
    throw e;
  });
  return _initPromise;
}

/**
 * 初始化数据库：建表、建索引、迁移旧数据
 */
async function initDatabase() {
  try {
    await openDb();

    // 建表
    await executeSql(
      'CREATE TABLE IF NOT EXISTS categories (' +
      'id TEXT PRIMARY KEY, ' +
      'code TEXT NOT NULL, ' +
      'name TEXT NOT NULL, ' +
      'notes TEXT DEFAULT \'\', ' +
      'create_time INTEGER NOT NULL)'
    );

    await executeSql(
      'CREATE TABLE IF NOT EXISTS inventory (' +
      'epc TEXT PRIMARY KEY, ' +
      'category_id TEXT NOT NULL, ' +
      'category_name TEXT NOT NULL, ' +
      'status TEXT NOT NULL DEFAULT \'in\', ' +
      'inbound_time INTEGER NOT NULL, ' +
      'outbound_time INTEGER, ' +
      'scrap_time INTEGER)'
    );

    await executeSql(
      'CREATE TABLE IF NOT EXISTS records (' +
      'id TEXT PRIMARY KEY, ' +
      'type TEXT NOT NULL, ' +
      'epc TEXT NOT NULL, ' +
      'category_id TEXT NOT NULL, ' +
      'category_name TEXT NOT NULL, ' +
      'time INTEGER NOT NULL)'
    );

    // 建索引
    await executeSql('CREATE INDEX IF NOT EXISTS idx_inventory_status ON inventory(status)');
    await executeSql('CREATE INDEX IF NOT EXISTS idx_inventory_category ON inventory(category_id)');
    await executeSql('CREATE INDEX IF NOT EXISTS idx_records_time ON records(time)');
    await executeSql('CREATE INDEX IF NOT EXISTS idx_records_type ON records(type)');

    // 迁移旧数据（仅当 SQLite 为空时）
    await migrateOldData();

    console.log('[db] SQLite 初始化成功');
  } catch (e) {
    console.error('[db] 初始化失败:', e);
    throw e;
  }
}

/**
 * 从旧 StorageSync 迁移数据到 SQLite
 */
async function migrateOldData() {
  try {
    // 检查是否已有数据
    var rows = await selectSql('SELECT COUNT(*) AS cnt FROM categories');
    if (rows.length > 0 && rows[0].cnt > 0) {
      console.log('[db] SQLite 已有数据，跳过迁移');
      return;
    }

    // 尝试读取旧数据
    var oldCategories = readOldData('uhf_categories');
    var oldInventory = readOldData('uhf_inventory');
    var oldRecords = readOldData('uhf_records');

    if (oldCategories.length === 0 && oldInventory.length === 0 && oldRecords.length === 0) {
      console.log('[db] 无旧数据需要迁移');
      return;
    }

    console.log('[db] 开始迁移旧数据: 品类' + oldCategories.length + '条, 库存' + oldInventory.length + '条, 记录' + oldRecords.length + '条');

    await executeSql('BEGIN TRANSACTION');

    // 迁移品类
    for (var i = 0; i < oldCategories.length; i++) {
      var c = oldCategories[i];
      await executeSql(
        'INSERT OR IGNORE INTO categories (id, code, name, notes, create_time) VALUES (?, ?, ?, ?, ?)',
        [c.id, c.code, c.name, c.notes || '', c.createTime || Date.now()]
      );
    }

    // 迁移库存
    for (var j = 0; j < oldInventory.length; j++) {
      var inv = oldInventory[j];
      await executeSql(
        'INSERT OR IGNORE INTO inventory (epc, category_id, category_name, status, inbound_time, outbound_time, scrap_time) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [inv.epc, inv.categoryId, inv.categoryName, inv.status, inv.inboundTime, inv.outboundTime || null, inv.scrapTime || null]
      );
    }

    // 迁移记录
    for (var k = 0; k < oldRecords.length; k++) {
      var r = oldRecords[k];
      await executeSql(
        'INSERT OR IGNORE INTO records (id, type, epc, category_id, category_name, time) VALUES (?, ?, ?, ?, ?, ?)',
        [r.id, r.type, r.epc, r.categoryId, r.categoryName, r.time]
      );
    }

    await executeSql('COMMIT');
    console.log('[db] 迁移完成');
  } catch (e) {
    console.error('[db] 迁移失败:', e);
    try { await executeSql('ROLLBACK'); } catch (rb) { /* ignore */ }
  }
}

/**
 * 从 StorageSync 读取旧数据
 */
function readOldData(key) {
  try {
    var data = uni.getStorageSync(key);
    return data ? JSON.parse(data) : [];
  } catch (e) {
    return [];
  }
}

// ========== 品类操作 ==========

async function getCategories() {
  await ensureInit();
  var rows = await selectSql('SELECT id, code, name, notes, create_time AS createTime FROM categories ORDER BY create_time ASC');
  return rows;
}

async function getCategoryById(id) {
  await ensureInit();
  var rows = await selectSql('SELECT id, code, name, notes, create_time AS createTime FROM categories WHERE id = ?', [id]);
  return rows.length > 0 ? rows[0] : null;
}

async function addCategory(code, name, notes) {
  await ensureInit();
  var id = generateId('c');
  var now = Date.now();
  await executeSql(
    'INSERT INTO categories (id, code, name, notes, create_time) VALUES (?, ?, ?, ?, ?)',
    [id, code, name, notes || '', now]
  );
  return { id: id, code: code, name: name, notes: notes || '', createTime: now };
}

async function updateCategory(id, updates) {
  await ensureInit();
  var existing = await getCategoryById(id);
  if (!existing) return false;

  var code = updates.code !== undefined ? updates.code : existing.code;
  var name = updates.name !== undefined ? updates.name : existing.name;
  var notes = updates.notes !== undefined ? updates.notes : existing.notes;

  await executeSql(
    'UPDATE categories SET code = ?, name = ?, notes = ? WHERE id = ?',
    [code, name, notes, id]
  );
  return true;
}

async function deleteCategory(id) {
  await ensureInit();
  // 检查该品类下是否有在库标签
  var rows = await selectSql(
    'SELECT COUNT(*) AS cnt FROM inventory WHERE category_id = ? AND status = \'in\'',
    [id]
  );
  if (rows.length > 0 && rows[0].cnt > 0) {
    return { ok: false, reason: '该品类下还有在库标签，无法删除' };
  }

  await executeSql('DELETE FROM categories WHERE id = ?', [id]);
  return { ok: true };
}

// ========== 库存操作 ==========

async function getInventory() {
  await ensureInit();
  var rows = await selectSql(
    'SELECT epc, category_id AS categoryId, category_name AS categoryName, ' +
    'status, inbound_time AS inboundTime, outbound_time AS outboundTime, ' +
    'scrap_time AS scrapTime FROM inventory ORDER BY inbound_time DESC'
  );
  return rows;
}

async function getInventoryByEpc(epc) {
  await ensureInit();
  var rows = await selectSql(
    'SELECT epc, category_id AS categoryId, category_name AS categoryName, ' +
    'status, inbound_time AS inboundTime, outbound_time AS outboundTime, ' +
    'scrap_time AS scrapTime FROM inventory WHERE epc = ?',
    [epc]
  );
  return rows.length > 0 ? rows[0] : null;
}

/**
 * 检查 EPC 是否可以入库
 */
async function checkEpcConstraint(epc, categoryId) {
  await ensureInit();
  var existing = await getInventoryByEpc(epc);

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
 */
async function inboundItems(epcs, categoryId) {
  await ensureInit();
  var category = await getCategoryById(categoryId);
  if (!category) return { success: 0, failed: epcs.length, details: [], error: '品类不存在' };

  var now = Date.now();
  var success = 0;
  var failed = 0;
  var details = [];

  await executeSql('BEGIN TRANSACTION');

  try {
    for (var i = 0; i < epcs.length; i++) {
      var epc = epcs[i];
      var existing = await getInventoryByEpc(epc);

      if (!existing) {
        // 新标签
        await executeSql(
          'INSERT INTO inventory (epc, category_id, category_name, status, inbound_time) VALUES (?, ?, ?, \'in\', ?)',
          [epc, categoryId, category.name, now]
        );
        success++;
        details.push({ epc: epc, ok: true });
        await addRecordInternal('inbound', epc, categoryId, category.name, now);
      } else if (existing.status === 'out' && existing.categoryId === categoryId) {
        // 已出库的标签再入库
        await executeSql(
          'UPDATE inventory SET status = \'in\', inbound_time = ?, outbound_time = NULL WHERE epc = ?',
          [now, epc]
        );
        success++;
        details.push({ epc: epc, ok: true });
        await addRecordInternal('inbound', epc, categoryId, existing.categoryName, now);
      } else if (existing.status === 'scrapped') {
        failed++;
        details.push({ epc: epc, ok: false, reason: '已作废' });
      } else if (existing.status === 'in') {
        failed++;
        details.push({ epc: epc, ok: false, reason: '已在库中' });
      } else {
        failed++;
        details.push({ epc: epc, ok: false, reason: '品类不匹配' });
      }
    }

    await executeSql('COMMIT');
  } catch (e) {
    try { await executeSql('ROLLBACK'); } catch (rb) { /* ignore */ }
    console.error('[db] 批量入库失败:', e);
    return { success: 0, failed: epcs.length, details: [], error: '数据库操作失败' };
  }

  return { success: success, failed: failed, details: details };
}

/**
 * 出库单个标签
 */
async function outboundItem(epc) {
  await ensureInit();
  var item = await getInventoryByEpc(epc);

  if (!item) return { ok: false, reason: '该标签无库存记录' };
  if (item.status === 'scrapped') return { ok: false, reason: '该标签已作废，不可出库' };
  if (item.status === 'out') return { ok: false, reason: '该标签已出库' };

  var now = Date.now();
  await executeSql(
    'UPDATE inventory SET status = \'out\', outbound_time = ? WHERE epc = ?',
    [now, epc]
  );

  await addRecordInternal('outbound', epc, item.categoryId, item.categoryName, now);

  item.status = 'out';
  item.outboundTime = now;
  return { ok: true, item: item };
}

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

/**
 * 作废标签（永久）
 */
async function scrapItem(epc) {
  await ensureInit();
  var item = await getInventoryByEpc(epc);

  if (!item) return { ok: false, reason: '该标签无库存记录' };
  if (item.status === 'scrapped') return { ok: false, reason: '该标签已作废' };

  var now = Date.now();
  await executeSql(
    'UPDATE inventory SET status = \'scrapped\', scrap_time = ? WHERE epc = ?',
    [now, epc]
  );

  await addRecordInternal('scrap', epc, item.categoryId, item.categoryName, now);

  item.status = 'scrapped';
  item.scrapTime = now;
  return { ok: true, item: item };
}

/**
 * 搜索库存（按 EPC 或品类名模糊匹配）
 */
async function searchInventory(keyword) {
  await ensureInit();
  var rows;
  if (!keyword) {
    rows = await selectSql(
      'SELECT epc, category_id AS categoryId, category_name AS categoryName, ' +
      'status, inbound_time AS inboundTime, outbound_time AS outboundTime, ' +
      'scrap_time AS scrapTime FROM inventory ORDER BY inbound_time DESC'
    );
  } else {
    var kw = '%' + keyword + '%';
    rows = await selectSql(
      'SELECT epc, category_id AS categoryId, category_name AS categoryName, ' +
      'status, inbound_time AS inboundTime, outbound_time AS outboundTime, ' +
      'scrap_time AS scrapTime FROM inventory ' +
      'WHERE epc LIKE ? OR category_name LIKE ? ORDER BY inbound_time DESC',
      [kw, kw]
    );
  }
  return rows;
}

// ========== 记录操作 ==========

async function getRecords(type) {
  await ensureInit();
  var rows;
  if (!type) {
    rows = await selectSql(
      'SELECT id, type, epc, category_id AS categoryId, category_name AS categoryName, time FROM records ORDER BY time DESC'
    );
  } else {
    rows = await selectSql(
      'SELECT id, type, epc, category_id AS categoryId, category_name AS categoryName, time FROM records WHERE type = ? ORDER BY time DESC',
      [type]
    );
  }
  return rows;
}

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

/**
 * 内部用：在已有事务中追加记录（不复用 ensureInit，不开启新事务）
 */
async function addRecordInternal(type, epc, categoryId, categoryName, time) {
  var id = generateId('r');
  await executeSql(
    'INSERT INTO records (id, type, epc, category_id, category_name, time) VALUES (?, ?, ?, ?, ?, ?)',
    [id, type, epc, categoryId, categoryName, time]
  );
}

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

// ========== 盘点辅助 ==========

/**
 * 获取所有在库标签的 EPC 集合
 */
async function getExpectedEpcs() {
  await ensureInit();
  var rows = await selectSql('SELECT epc FROM inventory WHERE status = \'in\'');
  var epcs = new Set();
  rows.forEach(function (r) { epcs.add(r.epc); });
  return epcs;
}

/**
 * 根据 EPC 列表查找库存项
 */
async function getInventoryByEpcs(epcs) {
  await ensureInit();
  var result = [];
  for (var i = 0; i < epcs.length; i++) {
    var item = await getInventoryByEpc(epcs[i]);
    if (item) {
      result.push(item);
    } else {
      result.push({ epc: epcs[i], categoryName: '未知', status: 'unknown' });
    }
  }
  return result;
}

module.exports = {
  // 初始化（App.vue onLaunch 中调用）
  initDatabase: initDatabase,
  ensureInit: ensureInit,

  // 品类
  getCategories: getCategories,
  getCategoryById: getCategoryById,
  addCategory: addCategory,
  updateCategory: updateCategory,
  deleteCategory: deleteCategory,

  // 库存
  getInventory: getInventory,
  getInventoryByEpc: getInventoryByEpc,
  checkEpcConstraint: checkEpcConstraint,
  inboundItems: inboundItems,
  outboundItem: outboundItem,
  outboundItems: outboundItems,
  scrapItem: scrapItem,
  searchInventory: searchInventory,

  // 记录
  getRecords: getRecords,
  getRecordsPage: getRecordsPage,

  // 导出/导入
  exportAllData: exportAllData,
  importData: importData,

  // 盘点辅助
  getExpectedEpcs: getExpectedEpcs,
  getInventoryByEpcs: getInventoryByEpcs
};
