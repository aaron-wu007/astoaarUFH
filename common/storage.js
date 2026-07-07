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
 * @returns {string} 如 'c_1700000000001_abc123'
 */
function generateId(prefix) {
  return prefix + '_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
}

module.exports = {
  getData: getData,
  setData: setData,
  generateId: generateId
};
