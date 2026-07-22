<template>
  <view class="container">
    <!-- 扫描列表 -->
    <view class="scan-header">
      <text>已扫描: {{ scannedList.length }} 个标签</text>
      <text v-if="scannedList.length > 0" style="color:#34C759;">在库 {{ inStockCount() }}</text>
      <button v-if="scannedList.length > 0" class="clear-btn" @click="clearList">清空</button>
    </view>
    <scroll-view class="scan-list" scroll-y>
      <view v-for="(item, idx) in scannedList" :key="idx" class="epc-item"
        :class="{
          'status-in': item.status === 'in',
          'status-out': item.status === 'out',
          'status-scrap': item.status === 'scrapped',
          'status-unknown': item.status === 'unknown'
        }">
        <text class="epc-index">{{ idx + 1 }}.</text>
        <view class="epc-content">
          <text class="epc-text">{{ item.epc }}</text>
          <text v-if="item.status === 'in' && item.categoryName" class="epc-cat">{{ item.categoryName }}</text>
        </view>
        <text class="epc-status">{{ item.statusLabel }}</text>
        <button class="del-btn" @click="removeEpc(idx)">✕</button>
      </view>
      <view v-if="scannedList.length === 0" class="empty-tip">
        点击「开始扫描」批量扫描标签
      </view>
    </scroll-view>

    <!-- 操作按钮 -->
    <view class="actions">
      <view class="scan-row">
        <button @click="startScan" :disabled="isScanning" class="btn scan-start">开始扫描</button>
        <button @click="stopScan" :disabled="!isScanning" class="btn scan-stop">停止扫描</button>
      </view>
      <button @click="confirmOutbound" :disabled="scannedList.length === 0" class="btn outbound-btn">确认批量出库</button>
    </view>
  </view>
</template>

<script>
  const uhf = uni.requireNativePlugin('seuic-uhf');
  const db = require('@/common/db');

  export default {
    data() {
      return {
        scannedList: [],     // [{epc, status, statusLabel, categoryName}]
        isScanning: false,
        statusMap: { in: '● 在库', out: '○ 已出库', scrapped: '✕ 已作废', unknown: '？无记录' }
      };
    },
    methods: {
      async handleEpc(epc) {
        if (this.scannedList.some(x => x.epc === epc)) return;
        var status = 'unknown';
        var statusLabel = this.statusMap['unknown'];
        var categoryName = '';
        try {
          var item = await db.getInventoryByEpc(epc);
          if (item) {
            status = item.status;
            statusLabel = this.statusMap[item.status] || item.status;
            categoryName = item.categoryName || '';
          }
        } catch (e) { /* use unknown */ }
        this.scannedList.push({ epc, status, statusLabel, categoryName });
        // 播放提示音
        try {
          var uhf2 = uni.requireNativePlugin('seuic-uhf');
          uhf2.playSound(function () {});
        } catch (e) { /* ignore */ }
      },

      startScan() {
        var that = this;
        this.isScanning = true;
        uhf.open(function (res) {
          if (res !== '打开成功') {
            that.isScanning = false;
            uni.showToast({ title: '设备打开失败', icon: 'none' });
            return;
          }
          uhf.playSound(function () {});
          uhf.inventoryStart(function (data) {
            if (data !== '未寻到' && data.length > 0) {
              that.handleEpc(data[0].id);
            }
          });
        });
      },

      stopScan() {
        var that = this;
        this.isScanning = false;
        uhf.inventoryStop(function () {
          uhf.close(function () {});
          uni.showToast({ title: '扫描已停止', icon: 'none' });
        });
      },

      removeEpc(idx) {
        this.scannedList.splice(idx, 1);
      },

      clearList() {
        this.scannedList = [];
      },

      inStockCount() {
        return this.scannedList.filter(function (x) { return x.status === 'in'; }).length;
      },

      async confirmOutbound() {
        if (this.scannedList.length === 0) return;
        if (this.isScanning) {
          this.stopScan();
        }
        var that = this;
        var inStock = this.inStockCount();
        var total = this.scannedList.length;
        var skipped = total - inStock;
        var content = '确认将 ' + inStock + ' 个在库标签出库？';
        if (skipped > 0) {
          content += '\n\n另有 ' + skipped + ' 个标签状态不可出库（已出库/已作废/无记录），将跳过。';
        }
        uni.showModal({
          title: '确认批量出库',
          content: content,
          success: async function (res) {
            if (res.confirm) {
              var epcs = that.scannedList.map(function (x) { return x.epc; });
              var result = await db.outboundItems(epcs);
              if (result.error) {
                uni.showToast({ title: result.error, icon: 'none' });
                return;
              }
              uni.showToast({
                title: '成功出库 ' + result.success + ' 个，跳过 ' + result.failed + ' 个',
                icon: 'none',
                duration: 2000
              });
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
.scan-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10rpx; font-size: 28rpx; color: #666; }
.clear-btn { font-size: 24rpx; background: #eee; padding: 6rpx 20rpx; border-radius: 6rpx; line-height: 1.5; }
.scan-list { flex: 1; background: #fff; border-radius: 12rpx; padding: 16rpx; margin-bottom: 20rpx; }
.epc-item { display: flex; align-items: center; padding: 16rpx 0; border-bottom: 1px solid #f0f0f0; border-left: 6rpx solid transparent; padding-left: 14rpx; }
.epc-item.status-in { border-left-color: #34C759; background: #f0fff0; }
.epc-item.status-out { border-left-color: #999; background: #f5f5f5; }
.epc-item.status-scrap { border-left-color: #FF3B30; background: #fff0f0; }
.epc-item.status-unknown { border-left-color: #FF9500; background: #FFF9E6; }
.epc-index { font-size: 26rpx; color: #999; width: 50rpx; flex-shrink: 0; }
.epc-content { flex: 1; display: flex; flex-direction: column; }
.epc-text { font-size: 26rpx; color: #333; word-break: break-all; }
.epc-cat { font-size: 22rpx; color: #666; margin-top: 2rpx; }
.epc-status { font-size: 24rpx; font-weight: bold; margin-left: 8rpx; flex-shrink: 0; }
.status-in .epc-status { color: #34C759; }
.status-out .epc-status { color: #999; }
.status-scrap .epc-status { color: #FF3B30; }
.status-unknown .epc-status { color: #FF9500; }
.del-btn { font-size: 24rpx; color: #FF3B30; padding: 4rpx 12rpx; background: none; line-height: 1.5; margin-left: 10rpx; }
.empty-tip { text-align: center; color: #999; padding: 80rpx 0; font-size: 28rpx; }
.actions { padding-bottom: 30rpx; }
.scan-row { display: flex; gap: 20rpx; margin-bottom: 20rpx; }
.btn { height: 90rpx; line-height: 90rpx; text-align: center; border-radius: 12rpx; font-size: 30rpx; border: none; }
.btn[disabled] { opacity: 0.5; }
.scan-start { flex: 1; background: #34C759; color: #fff; }
.scan-stop { flex: 1; background: #FF9500; color: #fff; }
.outbound-btn { width: 100%; height: 100rpx; line-height: 100rpx; background: #FF9500; color: #fff; font-size: 36rpx; font-weight: bold; border-radius: 12rpx; }
</style>
