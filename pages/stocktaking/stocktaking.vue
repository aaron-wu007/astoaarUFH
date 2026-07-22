<template>
  <view class="container">
    <!-- 盘点状态 -->
    <view class="status-bar" v-if="isRunning">
      <text class="status-text">盘点进行中...</text>
      <view class="count-row">
        <text class="count-item">预期在库: {{ expectedCount }}</text>
        <text class="count-item">已扫描: {{ scannedArray.length }}</text>
      </view>
    </view>

    <!-- 盘点结果摘要 -->
    <view class="result-bar" v-if="report && !selectedGroup">
      <view class="result-row match"><text>✓ 匹配: {{ report.totalMatch }} 个</text></view>
      <view class="result-row loss"><text>✗ 未扫到: {{ report.totalLoss }} 个</text></view>
      <view class="result-row surplus"><text>＋ 多出来: {{ report.totalSurplus }} 个</text></view>
    </view>

    <!-- 品类汇总列表 / 扫描进度 -->
    <scroll-view v-if="!selectedGroup" class="list" scroll-y>
      <!-- 盘点进行中：显示品类扫描进度 -->
      <view v-if="isRunning || (report && !selectedGroup)">
        <view v-for="group in categoryStats" :key="group.categoryId"
          class="cat-group-item" @click="isRunning ? null : openGroup(group)">
          <view class="cat-group-header">
            <text class="cat-group-name">{{ group.categoryName }}</text>
            <text v-if="!isRunning" class="cat-group-arrow">▶</text>
          </view>
          <view class="cat-group-progress">
            <text class="progress-text">已扫 {{ group.scanned }} / 预期 {{ group.expected }}</text>
            <view class="progress-bar-bg">
              <view class="progress-bar-fill" :class="group.progressClass"
                :style="{ width: group.percent + '%' }"></view>
            </view>
          </view>
          <view v-if="!isRunning" class="cat-group-stats">
            <text class="stat-match">✓ 匹配 {{ group.matchCount }}</text>
            <text v-if="group.lossCount > 0" class="stat-loss">✗ 未扫到 {{ group.lossCount }}</text>
          </view>
        </view>
      </view>

      <!-- 多出来的标签（单独显示） -->
      <view v-if="report && report.surplusItems.length > 0 && !isRunning" class="cat-group-item surplus-group"
        @click="openSurplusGroup">
        <view class="cat-group-header">
          <text class="cat-group-name">多出来的标签</text>
          <text class="cat-group-arrow">▶</text>
        </view>
        <view class="cat-group-stats">
          <text class="stat-surplus">＋ {{ report.surplusItems.length }} 个</text>
        </view>
      </view>

      <view v-if="categoryStats.length === 0 && !isRunning" class="empty-tip">
        点击「开始盘点」扫描所有实物标签
      </view>
    </scroll-view>

    <!-- 品类详情（标签级别钻取） -->
    <scroll-view v-else class="list" scroll-y>
      <view class="detail-header">
        <button class="back-btn" @click="closeGroup">← 返回</button>
        <text class="detail-title">{{ selectedGroup.categoryName }}</text>
        <text class="detail-count">已扫到 {{ selectedGroup.matchCount }} / 未扫到 {{ selectedGroup.lossCount }}</text>
      </view>

      <!-- 匹配的标签 -->
      <view v-if="selectedGroup.matchItems.length > 0" class="detail-block">
        <view class="block-title match-title">✓ 已扫到 ({{ selectedGroup.matchItems.length }})</view>
        <view v-for="epc in selectedGroup.matchItems" :key="epc" class="block-item match-item">
          {{ epc }}
        </view>
      </view>

      <!-- 未扫到的标签 -->
      <view v-if="selectedGroup.lossItems.length > 0" class="detail-block">
        <view class="block-title loss-title">✗ 未扫到 ({{ selectedGroup.lossItems.length }})</view>
        <view v-for="epc in selectedGroup.lossItems" :key="epc" class="block-item loss-item">
          {{ epc }}
        </view>
      </view>

      <!-- 多出来的标签详情 -->
      <view v-if="selectedGroup.isSurplus && selectedGroup.surplusItems" class="detail-block">
        <view class="block-title surplus-title">＋ 多出来的标签（系统无记录）</view>
        <view v-for="epc in selectedGroup.surplusItems" :key="epc" class="block-item surplus-item">
          {{ epc }}
        </view>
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
      <button v-if="report && !isRunning"
        @click="clearReport"
        class="btn clear-btn">清除结果</button>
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
        expectedItems: [],         // 所有在库标签的完整信息
        expectedCount: 0,
        scannedSet: new Set(),
        scannedArray: [],
        categoryStats: [],         // 品类统计（实时更新）
        report: null,
        selectedGroup: null
      };
    },
    methods: {
      async startStocktaking() {
        const that = this;
        // 获取所有在库标签的完整信息
        const inv = await db.getInventory();
        this.expectedItems = inv.filter(item => item.status === 'in');
        this.expectedCount = this.expectedItems.length;
        this.scannedSet = new Set();
        this.scannedArray = [];
        this.report = null;
        this.selectedGroup = null;
        this.isRunning = true;

        // 构建品类统计初始数据
        this.buildCategoryStats();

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
                that.buildCategoryStats();
                uhf.playSound(() => {});
              }
            }
          });
        });
      },
      buildCategoryStats() {
        // 按品类分组统计
        const groups = {};
        // 初始化：按 expectedItems 中的品类
        this.expectedItems.forEach(item => {
          const cid = item.categoryId || '_unknown';
          if (!groups[cid]) {
            groups[cid] = {
              categoryId: cid,
              categoryName: item.categoryName || '未分类',
              expected: 0,
              scanned: 0,
              expectedEpcs: [],
              percent: 0,
              progressClass: ''
            };
          }
          groups[cid].expected++;
          groups[cid].expectedEpcs.push(item.epc);
        });

        // 统计已扫到的
        this.scannedSet.forEach(epc => {
          // 找到该 EPC 属于哪个品类
          const item = this.expectedItems.find(i => i.epc === epc);
          if (item) {
            const cid = item.categoryId || '_unknown';
            if (groups[cid]) {
              groups[cid].scanned++;
            }
          }
        });

        // 计算百分比
        Object.values(groups).forEach(g => {
          g.percent = g.expected > 0 ? Math.round((g.scanned / g.expected) * 100) : 0;
          g.progressClass = g.percent >= 100 ? 'progress-full' : g.percent > 0 ? 'progress-partial' : '';
        });

        this.categoryStats = Object.values(groups);
      },
      endStocktaking() {
        const that = this;
        uhf.inventoryStop(() => {
          uhf.close(() => {});
          that.isRunning = false;

          let totalMatch = 0;
          let totalLoss = 0;

          // 为每个品类生成结果
          that.categoryStats = that.categoryStats.map(g => {
            const matchItems = [];
            const lossItems = [];

            g.expectedEpcs.forEach(epc => {
              if (that.scannedSet.has(epc)) {
                matchItems.push(epc);
              } else {
                lossItems.push(epc);
              }
            });

            g.matchCount = matchItems.length;
            g.lossCount = lossItems.length;
            g.matchItems = matchItems;
            g.lossItems = lossItems;
            totalMatch += matchItems.length;
            totalLoss += lossItems.length;
            return g;
          });

          // 多出来：扫到但不在任何预期中的
          const surplusItems = [];
          that.scannedSet.forEach(epc => {
            const found = that.expectedItems.find(i => i.epc === epc);
            if (!found) {
              surplusItems.push(epc);
            }
          });

          that.report = {
            totalMatch,
            totalLoss,
            totalSurplus: surplusItems.length,
            surplusItems
          };

          uni.showToast({
            title: '盘点完成: 已扫到' + totalMatch + ' 未扫到' + totalLoss + ' 多出来' + surplusItems.length,
            icon: 'none',
            duration: 2500
          });
        });
      },
      openGroup(group) {
        this.selectedGroup = group;
      },
      openSurplusGroup() {
        this.selectedGroup = {
          categoryId: '_surplus',
          categoryName: '多出来的标签',
          isSurplus: true,
          surplusItems: this.report.surplusItems,
          matchCount: 0,
          lossCount: 0
        };
      },
      closeGroup() {
        this.selectedGroup = null;
      },
      clearReport() {
        this.report = null;
        this.selectedGroup = null;
        this.scannedSet = new Set();
        this.scannedArray = [];
        this.expectedCount = 0;
        this.expectedItems = [];
        this.categoryStats = [];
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
.result-bar { background: #FFF9E6; padding: 16rpx 20rpx; border-radius: 12rpx; margin-bottom: 16rpx; }
.result-row { font-size: 26rpx; margin: 4rpx 0; font-weight: bold; }
.match { color: #34C759; }
.loss { color: #FF3B30; }
.surplus { color: #FF9500; }

.list { flex: 1; margin-bottom: 16rpx; }

/* 品类汇总卡片 */
.cat-group-item { background: #fff; padding: 20rpx; margin-bottom: 12rpx; border-radius: 12rpx; border-left: 6rpx solid #007AFF; }
.cat-group-item.surplus-group { border-left-color: #FF9500; }
.cat-group-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10rpx; }
.cat-group-name { font-size: 30rpx; color: #333; font-weight: bold; }
.cat-group-arrow { font-size: 24rpx; color: #999; }
.cat-group-progress { margin-bottom: 6rpx; }
.progress-text { font-size: 24rpx; color: #666; display: block; margin-bottom: 6rpx; }
.progress-bar-bg { height: 10rpx; background: #eee; border-radius: 5rpx; overflow: hidden; }
.progress-bar-fill { height: 100%; border-radius: 5rpx; transition: width 0.3s; }
.progress-partial { background: #007AFF; }
.progress-full { background: #34C759; }
.cat-group-stats { display: flex; gap: 12rpx; margin-top: 8rpx; }
.stat-match { font-size: 24rpx; color: #34C759; background: #f0fff0; padding: 2rpx 12rpx; border-radius: 4rpx; }
.stat-loss { font-size: 24rpx; color: #FF3B30; background: #fff0f0; padding: 2rpx 12rpx; border-radius: 4rpx; }
.stat-surplus { font-size: 24rpx; color: #FF9500; background: #FFF9E6; padding: 2rpx 12rpx; border-radius: 4rpx; }

/* 详情头部 */
.detail-header { background: #fff; padding: 16rpx; margin-bottom: 12rpx; border-radius: 10rpx; display: flex; flex-wrap: wrap; align-items: center; }
.back-btn { font-size: 26rpx; color: #007AFF; background: none; padding: 4rpx 12rpx; border-radius: 6rpx; line-height: 1.5; margin-right: 16rpx; }
.detail-title { font-size: 30rpx; color: #333; font-weight: bold; flex: 1; }
.detail-count { font-size: 24rpx; color: #666; width: 100%; margin-top: 6rpx; }

/* 详情标签列表 */
.detail-block { margin-bottom: 20rpx; }
.block-title { font-size: 26rpx; font-weight: bold; margin-bottom: 10rpx; padding: 8rpx 14rpx; border-radius: 6rpx; }
.match-title { background: #f0fff0; color: #34C759; }
.loss-title { background: #fff0f0; color: #FF3B30; }
.surplus-title { background: #FFF9E6; color: #FF9500; }
.block-item { font-size: 24rpx; padding: 10rpx 14rpx; margin: 4rpx 0; border-radius: 6rpx; word-break: break-all; }
.match-item { background: #f0fff0; color: #333; }
.loss-item { background: #FFF0F0; color: #FF3B30; }
.surplus-item { background: #FFF9E6; color: #FF9500; }

.empty-tip { text-align: center; color: #999; padding: 80rpx 0; font-size: 28rpx; }

.actions { display: flex; gap: 16rpx; padding-bottom: 20rpx; }
.btn { flex: 1; height: 86rpx; line-height: 86rpx; text-align: center; border-radius: 12rpx; font-size: 28rpx; border: none; }
.btn[disabled] { opacity: 0.5; }
.start-btn { background: #34C759; color: #fff; }
.end-btn { background: #FF3B30; color: #fff; }
.clear-btn { background: #eee; color: #333; }
</style>
