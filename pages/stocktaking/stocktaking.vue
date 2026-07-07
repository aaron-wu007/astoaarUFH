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
    <view class="result-bar" v-if="report">
      <view class="result-row match"><text>✓ 匹配: {{ report.match.length }} 个</text></view>
      <view class="result-row loss"><text>✗ 盘亏: {{ report.loss.length }} 个</text></view>
      <view class="result-row surplus"><text>＋ 盘盈: {{ report.surplus.length }} 个</text></view>
    </view>

    <!-- 扫描列表 -->
    <scroll-view class="scan-list" scroll-y>
      <view v-for="(epc, idx) in scannedArray" :key="idx" class="epc-item">
        <text class="epc-index">{{ idx + 1 }}.</text>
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

    <!-- 盘点结果详情 -->
    <view v-if="report" class="report-section">
      <view class="report-title">盘点结果详情</view>

      <view v-if="report.loss.length > 0" class="report-block">
        <view class="block-title">盘亏标签（{{ report.loss.length }}个，系统有但未扫到）:</view>
        <view v-for="epc in report.loss" :key="epc" class="block-item loss-item">
          {{ epc }}
        </view>
      </view>

      <view v-if="report.surplus.length > 0" class="report-block">
        <view class="block-title">盘盈标签（{{ report.surplus.length }}个，扫到但系统无记录）:</view>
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
            duration: 2500
          });
        });
      },
      clearReport() {
        this.report = null;
        this.scannedSet = new Set();
        this.scannedArray = [];
        this.expectedCount = 0;
        this.expectedSet = new Set();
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
.epc-item { display: flex; align-items: center; padding: 16rpx 0; border-bottom: 1px solid #f0f0f0; }
.epc-index { font-size: 26rpx; color: #999; width: 50rpx; flex-shrink: 0; }
.epc-text { font-size: 26rpx; color: #333; flex: 1; word-break: break-all; }
.epc-status { font-size: 28rpx; color: #34C759; font-weight: bold; }
.empty-tip { text-align: center; color: #999; padding: 80rpx 0; font-size: 28rpx; }
.actions { display: flex; gap: 20rpx; margin-bottom: 20rpx; }
.btn { flex: 1; height: 90rpx; line-height: 90rpx; text-align: center; border-radius: 12rpx; font-size: 30rpx; border: none; }
.btn[disabled] { opacity: 0.5; }
.start-btn { background: #34C759; color: #fff; }
.end-btn { background: #FF3B30; color: #fff; }
.report-section { background: #fff; border-radius: 12rpx; padding: 20rpx; margin-bottom: 20rpx; }
.report-title { font-size: 32rpx; font-weight: bold; margin-bottom: 16rpx; }
.report-block { margin-bottom: 16rpx; }
.block-title { font-size: 26rpx; color: #666; margin-bottom: 8rpx; }
.block-item { font-size: 24rpx; padding: 8rpx 12rpx; margin: 4rpx 0; border-radius: 6rpx; word-break: break-all; }
.loss-item { background: #FFF0F0; color: #FF3B30; }
.surplus-item { background: #FFF9E6; color: #FF9500; }
.clear-btn { width: 100%; height: 70rpx; line-height: 70rpx; background: #eee; color: #333; border-radius: 8rpx; font-size: 26rpx; }
</style>
