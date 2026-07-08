// common/backup.test.js
// 纯函数单元测试：node --test common/backup.test.js
var test = require('node:test');
var assert = require('node:assert');
var backup = require('./backup.js');

test('buildExportJson 组装 format/version/counts 与三表', function () {
  var data = { categories: [{ id: 'c1' }], inventory: [{ epc: 'e1' }, { epc: 'e2' }], records: [] };
  var obj = JSON.parse(backup.buildExportJson(data, 123));
  assert.strictEqual(obj.format, 'uhf-backup');
  assert.strictEqual(obj.version, 1);
  assert.strictEqual(obj.exportTime, 123);
  assert.deepStrictEqual(obj.counts, { categories: 1, inventory: 2, records: 0 });
  assert.strictEqual(obj.inventory.length, 2);
});

test('parseBackup 接受合法文件并保证三数组存在', function () {
  var text = JSON.stringify({ format: 'uhf-backup', version: 1, categories: [{ id: 'c1' }] });
  var obj = backup.parseBackup(text);
  assert.strictEqual(obj.categories.length, 1);
  assert.deepStrictEqual(obj.inventory, []);
  assert.deepStrictEqual(obj.records, []);
});

test('parseBackup 拒绝非法 JSON', function () {
  assert.throws(function () { backup.parseBackup('{ not json'); }, /JSON/);
});

test('parseBackup 拒绝错误 format', function () {
  assert.throws(function () { backup.parseBackup(JSON.stringify({ format: 'other' })); }, /格式/);
});

test('computeImportPlan 跳过本地已存在主键', function () {
  var existing = { categoryIds: new Set(['c1']), epcs: new Set(['e1']), recordIds: new Set() };
  var data = {
    categories: [{ id: 'c1' }, { id: 'c2' }],
    inventory: [{ epc: 'e1' }, { epc: 'e2' }, { epc: 'e3' }],
    records: [{ id: 'r1' }]
  };
  var plan = backup.computeImportPlan(existing, data);
  assert.deepStrictEqual({ a: plan.categories.added, s: plan.categories.skipped }, { a: 1, s: 1 });
  assert.deepStrictEqual({ a: plan.inventory.added, s: plan.inventory.skipped }, { a: 2, s: 1 });
  assert.deepStrictEqual({ a: plan.records.added, s: plan.records.skipped }, { a: 1, s: 0 });
  assert.deepStrictEqual(plan.categories.toInsert.map(function (r) { return r.id; }), ['c2']);
});

test('computeImportPlan 处理文件内自身重复', function () {
  var existing = { categoryIds: new Set(), epcs: new Set(), recordIds: new Set() };
  var data = { categories: [], inventory: [{ epc: 'e1' }, { epc: 'e1' }], records: [] };
  var plan = backup.computeImportPlan(existing, data);
  assert.deepStrictEqual({ a: plan.inventory.added, s: plan.inventory.skipped }, { a: 1, s: 1 });
});

test('computeImportPlan 跳过缺失主键的行', function () {
  var existing = { categoryIds: new Set(), epcs: new Set(), recordIds: new Set() };
  var data = { categories: [{ code: 'x' }], inventory: [], records: [] };
  var plan = backup.computeImportPlan(existing, data);
  assert.deepStrictEqual({ a: plan.categories.added, s: plan.categories.skipped }, { a: 0, s: 1 });
});
