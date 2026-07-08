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
