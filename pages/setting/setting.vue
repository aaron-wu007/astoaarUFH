<template>
  <view class="container">
    <!-- 品类管理区域 -->
    <view class="section">
      <view class="section-header">
        <text class="section-title">品类管理</text>
        <button class="add-btn" @click="showAddDialog">＋ 新增品类</button>
      </view>

      <view v-if="categories.length === 0" class="empty-tip">暂无品类，请新增</view>

      <view v-for="cat in categories" :key="cat.id" class="cat-item">
        <view class="cat-info">
          <text class="cat-code">{{ cat.code }}</text>
          <text class="cat-name">{{ cat.name }}</text>
          <text v-if="cat.notes" class="cat-notes">{{ cat.notes }}</text>
        </view>
        <view class="cat-actions">
          <button class="action-btn edit" @click="showEditDialog(cat)">编辑</button>
          <button class="action-btn delete" @click="handleDelete(cat)">删除</button>
        </view>
      </view>
    </view>

    <!-- 功率设置区域（保留） -->
    <view class="section">
      <view class="section-title">功率设置</view>
      <view id="slider-container">
        <slider min="5" max="33" :value="powerValue" @change="onPowerChange"
          activeColor="#FFCC33" backgroundColor="#000000"
          block-color="#8A6DE9" block-size="20" show-value />
      </view>
      <button @click="setPower" class="set-power-btn">{{ powerBtnText }}</button>
    </view>

    <!-- 新增/编辑品类弹窗 -->
    <view v-if="dialogVisible" class="dialog-mask" @click="closeDialog">
      <view class="dialog" @click.stop>
        <view class="dialog-title">{{ isEditing ? '编辑品类' : '新增品类' }}</view>
        <view class="form-item">
          <text class="label">编号</text>
          <input v-model="form.code" class="input" placeholder="如 CAT-001" />
        </view>
        <view class="form-item">
          <text class="label">名称</text>
          <input v-model="form.name" class="input" placeholder="如 螺丝" />
        </view>
        <view class="form-item">
          <text class="label">备注</text>
          <input v-model="form.notes" class="input" placeholder="可选" />
        </view>
        <view class="dialog-btns">
          <button class="btn-cancel" @click="closeDialog">取消</button>
          <button class="btn-confirm" @click="handleSave">确定</button>
        </view>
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
        categories: [],
        powerValue: 15,
        powerBtnText: '设置功率\nSet Power',
        dialogVisible: false,
        isEditing: false,
        editingId: '',
        form: { code: '', name: '', notes: '' }
      };
    },
    onShow() {
      this.loadCategories();
    },
    methods: {
      loadCategories() {
        this.categories = db.getCategories();
      },
      showAddDialog() {
        this.isEditing = false;
        this.editingId = '';
        const nextNum = this.categories.length + 1;
        this.form = {
          code: 'CAT-' + nextNum.toString().padStart(3, '0'),
          name: '',
          notes: ''
        };
        this.dialogVisible = true;
      },
      showEditDialog(cat) {
        this.isEditing = true;
        this.editingId = cat.id;
        this.form = { code: cat.code, name: cat.name, notes: cat.notes };
        this.dialogVisible = true;
      },
      closeDialog() {
        this.dialogVisible = false;
      },
      handleSave() {
        if (!this.form.code.trim()) {
          uni.showToast({ title: '请输入编号', icon: 'none' });
          return;
        }
        if (!this.form.name.trim()) {
          uni.showToast({ title: '请输入名称', icon: 'none' });
          return;
        }
        if (this.isEditing) {
          db.updateCategory(this.editingId, {
            code: this.form.code.trim(),
            name: this.form.name.trim(),
            notes: this.form.notes.trim()
          });
          uni.showToast({ title: '修改成功', icon: 'none' });
        } else {
          db.addCategory(this.form.code.trim(), this.form.name.trim(), this.form.notes.trim());
          uni.showToast({ title: '新增成功', icon: 'none' });
        }
        this.closeDialog();
        this.loadCategories();
      },
      handleDelete(cat) {
        uni.showModal({
          title: '确认删除',
          content: '确定删除品类「' + cat.name + '」吗？',
          success: (res) => {
            if (res.confirm) {
              const result = db.deleteCategory(cat.id);
              if (result.ok) {
                uni.showToast({ title: '已删除', icon: 'none' });
                this.loadCategories();
              } else {
                uni.showToast({ title: result.reason, icon: 'none' });
              }
            }
          }
        });
      },
      onPowerChange(e) {
        this.powerValue = e.detail.value;
      },
      setPower() {
        const that = this;
        this.powerBtnText = '正在设置...\nSetting...';
        setTimeout(() => {
          uhf.open((e) => {
            if (e === '打开成功') {
              uhf.setPower(that.powerValue, (res) => {
                uhf.playSound(() => {});
                if (res === '设置成功') {
                  uni.showToast({ title: '功率已设置为 ' + that.powerValue, icon: 'none' });
                }
                uhf.close(() => {});
                that.powerBtnText = '设置功率\nSet Power';
              });
            } else {
              uni.showToast({ title: '设备打开失败', icon: 'none' });
              that.powerBtnText = '设置功率\nSet Power';
            }
          });
        }, 200);
      }
    }
  };
</script>

<style scoped>
.container { padding: 20rpx; }
.section { margin-bottom: 40rpx; }
.section-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20rpx; }
.section-title { font-size: 36rpx; color: #333; font-weight: bold; }
.add-btn { font-size: 28rpx; background: #007AFF; color: #fff; padding: 10rpx 24rpx; border-radius: 8rpx; line-height: 1.5; }
.empty-tip { text-align: center; color: #999; padding: 40rpx 0; }
.cat-item { display: flex; justify-content: space-between; align-items: center; padding: 24rpx; margin-bottom: 16rpx; background: #fff; border-radius: 12rpx; }
.cat-info { flex: 1; display: flex; flex-direction: column; }
.cat-code { font-size: 28rpx; color: #007AFF; font-weight: bold; }
.cat-name { font-size: 32rpx; color: #333; margin-top: 6rpx; }
.cat-notes { font-size: 24rpx; color: #999; margin-top: 4rpx; }
.cat-actions { display: flex; gap: 12rpx; }
.action-btn { font-size: 24rpx; padding: 8rpx 20rpx; border-radius: 6rpx; line-height: 1.5; }
.action-btn.edit { background: #FFCC33; color: #333; }
.action-btn.delete { background: #FF3B30; color: #fff; }
.set-power-btn { width: 80%; height: 120rpx; line-height: 50rpx; text-align: center; border-radius: 10rpx; background: #007AFF; color: #fff; margin-top: 20rpx; }

.dialog-mask { position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.5); display: flex; justify-content: center; align-items: center; z-index: 999; }
.dialog { width: 600rpx; background: #fff; border-radius: 16rpx; padding: 40rpx; }
.dialog-title { font-size: 36rpx; font-weight: bold; margin-bottom: 30rpx; text-align: center; }
.form-item { display: flex; align-items: center; margin-bottom: 24rpx; }
.label { width: 100rpx; font-size: 28rpx; color: #333; }
.input { flex: 1; border: 1px solid #ddd; border-radius: 8rpx; padding: 16rpx; font-size: 28rpx; }
.dialog-btns { display: flex; justify-content: flex-end; gap: 20rpx; margin-top: 30rpx; }
.btn-cancel { background: #eee; color: #333; font-size: 28rpx; padding: 16rpx 40rpx; border-radius: 8rpx; line-height: 1.5; }
.btn-confirm { background: #007AFF; color: #fff; font-size: 28rpx; padding: 16rpx 40rpx; border-radius: 8rpx; line-height: 1.5; }
#slider-container { margin-bottom: 20rpx; }
</style>
