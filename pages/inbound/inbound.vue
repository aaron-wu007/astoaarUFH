<template>
  <view class="container">
    <!-- 品类选择 -->
    <view class="category-select">
      <text class="label">品类：</text>
      <picker :range="categoryNames" :value="catIndex" @change="onCatChange">
        <view class="picker-display">
          {{ categoryNames[catIndex] || '请选择品类' }}
          <text class="arrow">▼</text>
        </view>
      </picker>
    </view>

    <!-- 扫描结果 -->
    <view class="scan-header">
      <text>已扫描: {{ scannedEpcs.length }} 个标签</text>
      <button v-if="scannedEpcs.length > 0" class="clear-btn" @click="clearList">清空</button>
    </view>
    <scroll-view class="scan-list" scroll-y>
      <view v-for="(epc, idx) in scannedEpcs" :key="idx" class="epc-item">
        <text class="epc-index">{{ idx + 1 }}.</text>
        <text class="epc-text">{{ epc }}</text>
        <button class="del-btn" @click="removeEpc(idx)">✕</button>
      </view>
      <view v-if="scannedEpcs.length === 0" class="empty-tip">
        请选择品类后开始扫描标签
      </view>
    </scroll-view>

    <!-- 操作按钮 -->
    <view class="actions">
      <view class="scan-row">
        <button
          @click="startScan"
          :disabled="isScanning || !selectedCatId"
          class="btn scan-start">开始扫描</button>
        <button
          @click="stopScan"
          :disabled="!isScanning"
          class="btn scan-stop">停止扫描</button>
      </view>
      <button
        @click="confirmInbound"
        :disabled="scannedEpcs.length === 0"
        class="btn inbound-btn">确认入库</button>
    </view>
  </view>
</template>

<script>
  const uhf = uni.requireNativePlugin('seuic-uhf');
  const db = require('@/common/db');

  export default {
    data() {
      return {
        categories: [],
        categoryNames: [],
        catIndex: -1,
        selectedCatId: '',
        scannedEpcs: [],
        isScanning: false
      };
    },
    onShow() {
      this.loadCategories();
    },
    methods: {
      async loadCategories() {
        this.categories = await db.getCategories();
        this.categoryNames = this.categories.map(c => c.code + ' ' + c.name);
        if (this.categories.length > 0 && this.catIndex === -1) {
          this.catIndex = 0;
          this.selectedCatId = this.categories[0].id;
        }
        if (this.categories.length === 0) {
          this.catIndex = -1;
          this.selectedCatId = '';
        }
      },
      onCatChange(e) {
        this.catIndex = e.detail.value;
        this.selectedCatId = this.categories[this.catIndex].id;
      },
      startScan() {
        if (!this.selectedCatId) {
          uni.showToast({ title: '请先选择品类', icon: 'none' });
          return;
        }
        const that = this;
        this.isScanning = true;

        uhf.open((res) => {
          if (res !== '打开成功') {
            that.isScanning = false;
            uni.showToast({ title: '设备打开失败', icon: 'none' });
            return;
          }
          uhf.playSound(() => {});
          uhf.inventoryStart((data) => {
            if (data !== '未寻到') {
              const parsedData = data;
              if (parsedData.length > 0) {
                const epc = parsedData[0].id;
                that.handleEpc(epc);
              }
            }
          });
        });
      },
      async handleEpc(epc) {
        // 去重
        if (this.scannedEpcs.indexOf(epc) !== -1) return;

        // 约束检查
        const check = await db.checkEpcConstraint(epc, this.selectedCatId);
        if (!check.ok) {
          uni.showToast({ title: check.reason, icon: 'none' });
          return;
        }

        this.scannedEpcs.push(epc);
        // 播放提示音
        const uhf2 = uni.requireNativePlugin('seuic-uhf');
        uhf2.playSound(() => {});
      },
      stopScan() {
        const that = this;
        this.isScanning = false;
        uhf.inventoryStop(() => {
          uhf.close(() => {});
          uni.showToast({ title: '扫描已停止', icon: 'none' });
        });
      },
      removeEpc(idx) {
        this.scannedEpcs.splice(idx, 1);
      },
      clearList() {
        this.scannedEpcs = [];
      },
      async confirmInbound() {
        if (this.scannedEpcs.length === 0) return;
        if (this.isScanning) {
          this.stopScan();
        }
        const that = this;
        const catName = this.categoryNames[this.catIndex] || '未知品类';
        uni.showModal({
          title: '确认入库',
          content: '确认将 ' + this.scannedEpcs.length + ' 个标签入库到「' + catName + '」？',
          success: async (res) => {
            if (res.confirm) {
              const result = await db.inboundItems(that.scannedEpcs, that.selectedCatId);
              if (result.error) {
                uni.showToast({ title: result.error, icon: 'none' });
                return;
              }
              uni.showToast({
                title: '成功入库 ' + result.success + ' 个，失败 ' + result.failed + ' 个',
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
.category-select { display: flex; align-items: center; margin-bottom: 20rpx; }
.label { font-size: 30rpx; color: #333; white-space: nowrap; }
.picker-display { font-size: 30rpx; color: #007AFF; padding: 16rpx 24rpx; background: #fff; border-radius: 8rpx; border: 1px solid #ddd; display: flex; align-items: center; min-width: 300rpx; }
.arrow { margin-left: 12rpx; font-size: 22rpx; }
.scan-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10rpx; font-size: 28rpx; color: #666; }
.clear-btn { font-size: 24rpx; background: #eee; padding: 6rpx 20rpx; border-radius: 6rpx; line-height: 1.5; }
.scan-list { flex: 1; background: #fff; border-radius: 12rpx; padding: 16rpx; margin-bottom: 20rpx; }
.epc-item { display: flex; align-items: center; padding: 16rpx 0; border-bottom: 1px solid #f0f0f0; }
.epc-index { font-size: 26rpx; color: #999; width: 50rpx; flex-shrink: 0; }
.epc-text { font-size: 26rpx; color: #333; word-break: break-all; flex: 1; }
.del-btn { font-size: 24rpx; color: #FF3B30; padding: 4rpx 12rpx; background: none; line-height: 1.5; margin-left: 10rpx; }
.empty-tip { text-align: center; color: #999; padding: 80rpx 0; font-size: 28rpx; }
.actions { padding-bottom: 30rpx; }
.scan-row { display: flex; gap: 20rpx; margin-bottom: 20rpx; }
.btn { height: 90rpx; line-height: 90rpx; text-align: center; border-radius: 12rpx; font-size: 30rpx; border: none; }
.btn[disabled] { opacity: 0.5; }
.scan-start { flex: 1; background: #34C759; color: #fff; }
.scan-stop { flex: 1; background: #FF9500; color: #fff; }
.inbound-btn { width: 100%; height: 100rpx; line-height: 100rpx; background: #007AFF; color: #fff; font-size: 36rpx; font-weight: bold; border-radius: 12rpx; }
</style>
