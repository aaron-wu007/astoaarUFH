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
          </view>
          <view class="inv-row">
            <text class="inv-time">入库: {{ formatTime(item.inboundTime) }}</text>
            <text v-if="item.status === 'out'" class="inv-time">出库: {{ formatTime(item.outboundTime) }}</text>
            <text v-if="item.status === 'scrapped'" class="inv-time">作废: {{ formatTime(item.scrapTime) }}</text>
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
          content: '确定作废标签 ' + item.epc + ' 吗？\n\n作废后该标签将永久不可用！',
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
.scrap-btn { font-size: 22rpx; background: #FF3B30; color: #fff; padding: 6rpx 24rpx; border-radius: 6rpx; line-height: 1.5; }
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
