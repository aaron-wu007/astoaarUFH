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

      <!-- 品类汇总列表 -->
      <scroll-view v-if="!selectedCategory" class="list" scroll-y>
        <view v-for="group in categoryGroups" :key="group.categoryId"
          class="cat-group-item" @click="openCategory(group)">
          <view class="cat-group-header">
            <text class="cat-group-name">{{ group.categoryName || '未分类' }}</text>
            <text class="cat-group-arrow">▶</text>
          </view>
          <view class="cat-group-stats">
            <text class="stat-in">在库: {{ group.inCount }}</text>
            <text class="stat-out">已出: {{ group.outCount }}</text>
            <text class="stat-scrap">作废: {{ group.scrapCount }}</text>
            <text class="stat-total">合计: {{ group.total }}</text>
          </view>
        </view>
        <view v-if="categoryGroups.length === 0" class="empty-tip">无匹配记录</view>
      </scroll-view>

      <!-- 品类详情（标签列表） -->
      <scroll-view v-else class="list" scroll-y>
        <view class="detail-header">
          <button class="back-btn" @click="closeCategory">← 返回</button>
          <text class="detail-title">{{ selectedCategory.categoryName }}</text>
          <text class="detail-count">在库 {{ selectedCategory.inCount }} / 合计 {{ selectedCategory.total }}</text>
        </view>
        <view v-for="item in selectedItems" :key="item.epc" class="inv-item"
          :class="{ 'status-in': item.status === 'in', 'status-out': item.status === 'out', 'status-scrap': item.status === 'scrapped' }">
          <view class="inv-row">
            <text class="inv-epc">{{ item.epc }}</text>
            <text class="inv-status">{{ statusLabel(item.status) }}</text>
          </view>
          <view class="inv-row">
            <text class="inv-time">入库: {{ formatTime(item.inboundTime) }}</text>
          </view>
          <view v-if="item.status === 'out'" class="inv-row">
            <text class="inv-time">出库: {{ formatTime(item.outboundTime) }}</text>
          </view>
          <view v-if="item.status === 'scrapped'" class="inv-row">
            <text class="inv-time">作废: {{ formatTime(item.scrapTime) }}</text>
          </view>
          <view v-if="item.status === 'in'" class="inv-actions">
            <button class="scrap-btn" @click="scrapItem(item)">作废</button>
          </view>
        </view>
        <view v-if="selectedItems.length === 0" class="empty-tip">该品类下无标签</view>
      </scroll-view>
    </view>

    <!-- 记录查询 Tab -->
    <view v-else class="tab-content">
      <!-- 日期预设（仅流水 tab） -->
      <view v-if="currentTab !== 'inventory'" class="date-filter">
        <view v-for="f in dateFilters" :key="f.key"
          :class="['date-item', dateFilter === f.key ? 'date-active' : '']"
          @click="onDateFilterChange(f.key)">
          {{ f.label }}
        </view>
      </view>
      <scroll-view v-if="currentTab !== 'inventory'" class="list" scroll-y @scrolltolower="loadMoreRecords">
        <view v-for="rec in recordList" :key="rec.id" class="rec-item">
          <view class="rec-header">
            <text :class="'rec-type rec-type-' + rec.type">{{ typeLabel(rec.type) }}</text>
            <text class="rec-time">{{ formatTime(rec.time) }}</text>
          </view>
          <text class="rec-epc">EPC: {{ rec.epc }}</text>
          <text class="rec-cat">→ {{ rec.categoryName }}</text>
        </view>
        <view v-if="currentTab !== 'inventory' && recordList.length > 0" class="load-more-tip">
          {{ recordLoading ? '加载中...' : recordHasMore ? '上滑加载更多' : '没有更多了' }}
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
        categoryGroups: [],
        selectedCategory: null,
        recordList: [],
        dateFilter: 'all',       // 'all' | 'today' | '7d' | '30d'
        recordOffset: 0,
        recordHasMore: true,
        recordLoading: false,
        PAGE_SIZE: 50,
        dateFilters: [
          { key: 'all', label: '全部' },
          { key: 'today', label: '今天' },
          { key: '7d', label: '近7天' },
          { key: '30d', label: '近30天' }
        ]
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
        this.dateFilter = 'all';
        if (key === 'inventory') {
          this.selectedCategory = null;
          this.doSearch();
        } else {
          this.loadRecords();
        }
      },
      async loadData() {
        if (this.currentTab === 'inventory') {
          this.selectedCategory = null;
          this.doSearch();
        } else {
          this.loadRecords();
        }
      },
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
      onDateFilterChange(filter) {
        if (this.dateFilter === filter) return;
        this.dateFilter = filter;
        this.loadRecords();
      },
      async doSearch() {
        this.inventoryList = await db.searchInventory(this.keyword);
        this.buildCategoryGroups();
      },
      buildCategoryGroups() {
        // 按品类分组统计
        const groups = {};
        this.inventoryList.forEach(item => {
          const cid = item.categoryId || '_unknown';
          if (!groups[cid]) {
            groups[cid] = {
              categoryId: cid,
              categoryName: item.categoryName || '未分类',
              inCount: 0,
              outCount: 0,
              scrapCount: 0,
              total: 0
            };
          }
          groups[cid].total++;
          if (item.status === 'in') groups[cid].inCount++;
          else if (item.status === 'out') groups[cid].outCount++;
          else if (item.status === 'scrapped') groups[cid].scrapCount++;
        });
        this.categoryGroups = Object.values(groups);
      },
      openCategory(group) {
        this.selectedCategory = group;
      },
      closeCategory() {
        this.selectedCategory = null;
      },
      async scrapItem(item) {
        uni.showModal({
          title: '确认作废',
          content: '确定作废标签 ' + item.epc + ' 吗？\n\n作废后该标签将永久不可用！',
          success: async (res) => {
            if (res.confirm) {
              const result = await db.scrapItem(item.epc);
              if (result.ok) {
                uni.showToast({ title: '已作废', icon: 'none' });
                if (this.currentTab !== 'inventory') {
                  this.loadRecords();
                }
                this.inventoryList = await db.searchInventory(this.keyword);
                this.buildCategoryGroups();
                // 更新当前选中品类的统计数据
                if (this.selectedCategory) {
                  const updated = this.categoryGroups.find(g => g.categoryId === this.selectedCategory.categoryId);
                  if (updated) this.selectedCategory = updated;
                }
              } else {
                uni.showToast({ title: result.reason, icon: 'none' });
              }
            }
          }
        });
      }
    },
    computed: {
      selectedItems() {
        if (!this.selectedCategory) return [];
        return this.inventoryList.filter(item =>
          (item.categoryId || '_unknown') === this.selectedCategory.categoryId
        );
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

/* 品类汇总卡片 */
.cat-group-item { background: #fff; padding: 24rpx; margin-bottom: 14rpx; border-radius: 12rpx; border-left: 6rpx solid #007AFF; }
.cat-group-item:active { background: #f0f0f0; }
.cat-group-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12rpx; }
.cat-group-name { font-size: 32rpx; color: #333; font-weight: bold; }
.cat-group-arrow { font-size: 24rpx; color: #999; }
.cat-group-stats { display: flex; flex-wrap: wrap; gap: 12rpx; }
.stat-in { font-size: 24rpx; color: #34C759; background: #f0fff0; padding: 4rpx 14rpx; border-radius: 4rpx; }
.stat-out { font-size: 24rpx; color: #999; background: #f5f5f5; padding: 4rpx 14rpx; border-radius: 4rpx; }
.stat-scrap { font-size: 24rpx; color: #FF3B30; background: #fff0f0; padding: 4rpx 14rpx; border-radius: 4rpx; }
.stat-total { font-size: 24rpx; color: #007AFF; background: #E8F0FE; padding: 4rpx 14rpx; border-radius: 4rpx; }

/* 品类详情头部 */
.detail-header { background: #fff; padding: 16rpx; margin-bottom: 12rpx; border-radius: 10rpx; display: flex; flex-wrap: wrap; align-items: center; }
.back-btn { font-size: 26rpx; color: #007AFF; background: none; padding: 4rpx 12rpx; border-radius: 6rpx; line-height: 1.5; margin-right: 16rpx; }
.detail-title { font-size: 30rpx; color: #333; font-weight: bold; flex: 1; }
.detail-count { font-size: 24rpx; color: #666; width: 100%; margin-top: 8rpx; }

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
.date-filter { display: flex; padding: 16rpx 20rpx; background: #fff; border-bottom: 1px solid #eee; gap: 16rpx; }
.date-item { font-size: 26rpx; color: #666; padding: 10rpx 24rpx; border-radius: 30rpx; background: #f5f5f5; }
.date-active { color: #fff; background: #007AFF; font-weight: bold; }
.load-more-tip { text-align: center; color: #999; padding: 30rpx 0; font-size: 24rpx; }
</style>
