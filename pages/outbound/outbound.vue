<template>
  <view class="container">
    <!-- 扫描区域 -->
    <view class="scan-area">
      <button @click="scanAndOutbound" class="btn scan-btn">扫描标签并出库</button>
    </view>

    <!-- 最近出库结果 -->
    <view class="result-section">
      <text class="section-title">最近操作</text>
      <view v-if="recentItems.length === 0" class="empty-tip">暂无操作记录</view>
      <view v-for="(item, idx) in recentItems" :key="idx" class="result-item"
        :class="{ 'result-ok': item.ok, 'result-fail': !item.ok }">
        <view class="result-header">
          <text :class="item.ok ? 'tag-ok' : 'tag-fail'">{{ item.ok ? '✓ 已出库' : '✗ 失败' }}</text>
        </view>
        <text class="result-epc">EPC: {{ item.epc }}</text>
        <text v-if="item.ok" class="result-info">品类: {{ item.categoryName }} | 入库: {{ item.inboundTime }}</text>
        <text v-if="!item.ok" class="result-reason">{{ item.reason }}</text>
      </view>
    </view>
  </view>
</template>

<script>
  const uhf = uni.requireNativePlugin('seuic-uhf');
  const db = require('@/common/db');

  export default {
    data() {
      return {
        recentItems: []
      };
    },
    methods: {
      formatTime(ts) {
        if (!ts) return '-';
        const d = new Date(ts);
        const pad = n => n.toString().padStart(2, '0');
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
          ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
      },
      scanAndOutbound() {
        const that = this;
        uhf.open((res) => {
          if (res !== '打开成功') {
            uni.showToast({ title: '设备打开失败', icon: 'none' });
            return;
          }
          uhf.playSound(() => {});

          // 连续寻卡获取标签
          uhf.inventoryStart((data) => {
            if (data !== '未寻到' && data.length > 0) {
              const epc = data[0].id;

              // 停止扫描
              uhf.inventoryStop(() => {
                uhf.close(() => {});

                // 查找库存信息
                const item = db.getInventoryByEpc(epc);
                if (!item) {
                  that.recentItems.unshift({ epc, ok: false, reason: '该标签无库存记录' });
                  if (that.recentItems.length > 20) that.recentItems.pop();
                  uni.showToast({ title: '该标签无库存记录', icon: 'none' });
                  return;
                }

                if (item.status === 'scrapped') {
                  that.recentItems.unshift({ epc, ok: false, reason: '该标签已作废' });
                  if (that.recentItems.length > 20) that.recentItems.pop();
                  uni.showToast({ title: '该标签已作废', icon: 'none' });
                  return;
                }

                if (item.status === 'out') {
                  that.recentItems.unshift({ epc, ok: false, reason: '该标签已出库' });
                  if (that.recentItems.length > 20) that.recentItems.pop();
                  uni.showToast({ title: '该标签已出库', icon: 'none' });
                  return;
                }

                // 确认出库
                uni.showModal({
                  title: '确认出库',
                  content: 'EPC: ' + epc +
                    '\n品类: ' + item.categoryName +
                    '\n入库时间: ' + that.formatTime(item.inboundTime) +
                    '\n\n确认出库？',
                  success: (modalRes) => {
                    if (modalRes.confirm) {
                      const result = db.outboundItem(epc);
                      if (result.ok) {
                        that.recentItems.unshift({
                          epc: epc,
                          ok: true,
                          categoryName: result.item.categoryName,
                          inboundTime: that.formatTime(result.item.inboundTime)
                        });
                        uni.showToast({ title: '出库成功', icon: 'none' });
                      } else {
                        that.recentItems.unshift({ epc, ok: false, reason: result.reason });
                        uni.showToast({ title: result.reason, icon: 'none' });
                      }
                      if (that.recentItems.length > 20) that.recentItems.pop();
                    }
                  }
                });
              });
            } else {
              uni.showToast({ title: '未扫描到标签', icon: 'none' });
            }
          });
        });
      }
    }
  };
</script>

<style scoped>
.container { padding: 20rpx; }
.scan-area { margin-bottom: 30rpx; }
.scan-btn { width: 100%; height: 120rpx; line-height: 120rpx; text-align: center; border-radius: 12rpx; background: #FF9500; color: #fff; font-size: 34rpx; font-weight: bold; border: none; }
.result-section { margin-top: 20rpx; }
.section-title { font-size: 32rpx; color: #333; font-weight: bold; margin-bottom: 16rpx; display: block; }
.empty-tip { text-align: center; color: #999; padding: 60rpx 0; }
.result-item { padding: 20rpx; margin-bottom: 12rpx; border-radius: 10rpx; border-left: 6rpx solid; }
.result-ok { background: #f0fff0; border-left-color: #34C759; }
.result-fail { background: #fff0f0; border-left-color: #FF3B30; }
.result-header { margin-bottom: 6rpx; }
.tag-ok { color: #34C759; font-weight: bold; }
.tag-fail { color: #FF3B30; font-weight: bold; }
.result-epc { font-size: 28rpx; color: #333; display: block; word-break: break-all; }
.result-info { font-size: 24rpx; color: #666; display: block; margin-top: 4rpx; }
.result-reason { font-size: 24rpx; color: #FF3B30; display: block; margin-top: 4rpx; }
</style>
