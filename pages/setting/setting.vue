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

    <!-- 数据备份区域 -->
    <view class="section">
      <view class="section-title">数据备份</view>
      <view class="backup-btns">
        <button class="backup-btn export" @click="doExport">导出备份</button>
        <button class="backup-btn import" @click="openImportList">导入备份</button>
      </view>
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

    <!-- 导出结果弹窗 -->
    <view v-if="exportDialogVisible" class="dialog-mask" @click="exportDialogVisible = false">
      <view class="dialog" @click.stop>
        <view class="dialog-title">导出成功</view>
        <view class="backup-counts">
          <text>品类：{{ exportResult.counts.categories }} 条</text>
          <text>库存：{{ exportResult.counts.inventory }} 条</text>
          <text>记录：{{ exportResult.counts.records }} 条</text>
        </view>
        <view class="backup-path-label">文件路径：</view>
        <view class="backup-path">{{ exportResult.path }}</view>
        <view class="dialog-btns">
          <button class="btn-confirm" @click="exportDialogVisible = false">关闭</button>
        </view>
      </view>
    </view>

    <!-- 备份文件列表弹窗 -->
    <view v-if="backupListVisible" class="dialog-mask" @click="backupListVisible = false">
      <view class="dialog" @click.stop>
        <view class="dialog-title">选择备份文件</view>
        <scroll-view class="backup-file-list" scroll-y>
          <view v-for="f in backupFiles" :key="f.url" class="backup-file-item" @click="selectBackupFile(f)">
            <text class="backup-file-name">{{ f.name }}</text>
            <text class="backup-file-meta">{{ formatBytes(f.size) }} · {{ formatTime(f.mtime) }}</text>
          </view>
          <view v-if="backupFiles.length === 0" class="empty-tip">暂无备份文件</view>
        </scroll-view>
        <view class="dialog-btns">
          <button class="btn-cancel" @click="backupListVisible = false">取消</button>
        </view>
      </view>
    </view>

    <!-- 导入确认弹窗 -->
    <view v-if="importConfirmVisible" class="dialog-mask" @click="importConfirmVisible = false">
      <view class="dialog" @click.stop>
        <view class="dialog-title">确认导入</view>
        <view class="backup-counts">
          <text>品类：{{ importPreview.counts.categories }} 条</text>
          <text>库存：{{ importPreview.counts.inventory }} 条</text>
          <text>记录：{{ importPreview.counts.records }} 条</text>
        </view>
        <view class="backup-path-label">已存在的记录会自动跳过</view>
        <view class="dialog-btns">
          <button class="btn-cancel" @click="importConfirmVisible = false">取消</button>
          <button class="btn-confirm" @click="confirmImport">确认导入</button>
        </view>
      </view>
    </view>
  </view>
</template>

<script>
  const uhf = uni.requireNativePlugin('seuic-uhf');
  const db = require('@/common/db');
  const backup = require('@/common/backup');

  export default {
    data() {
      return {
        categories: [],
        powerValue: 15,
        powerBtnText: '设置功率\nSet Power',
        dialogVisible: false,
        isEditing: false,
        editingId: '',
        form: { code: '', name: '', notes: '' },
        // 数据备份
        exportDialogVisible: false,
        exportResult: null,        // { path, counts:{categories,inventory,records} }
        backupListVisible: false,
        backupFiles: [],           // [{name,url,path,size,mtime}]
        importConfirmVisible: false,
        importPreview: null,       // { file, data, counts }
        importing: false
      };
    },
    onShow() {
      this.loadCategories();
    },
    methods: {
      async loadCategories() {
        this.categories = await db.getCategories();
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
      async handleSave() {
        if (!this.form.code.trim()) {
          uni.showToast({ title: '请输入编号', icon: 'none' });
          return;
        }
        if (!this.form.name.trim()) {
          uni.showToast({ title: '请输入名称', icon: 'none' });
          return;
        }
        if (this.isEditing) {
          await db.updateCategory(this.editingId, {
            code: this.form.code.trim(),
            name: this.form.name.trim(),
            notes: this.form.notes.trim()
          });
          uni.showToast({ title: '修改成功', icon: 'none' });
        } else {
          await db.addCategory(this.form.code.trim(), this.form.name.trim(), this.form.notes.trim());
          uni.showToast({ title: '新增成功', icon: 'none' });
        }
        this.closeDialog();
        this.loadCategories();
      },
      handleDelete(cat) {
        uni.showModal({
          title: '确认删除',
          content: '确定删除品类「' + cat.name + '」吗？',
          success: async (res) => {
            if (res.confirm) {
              const result = await db.deleteCategory(cat.id);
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
      },
      // ===== 数据备份 =====
      tsForName(ts) {
        const d = new Date(ts);
        const pad = n => n.toString().padStart(2, '0');
        return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '_' +
          pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
      },
      formatBytes(n) {
        if (!n && n !== 0) return '-';
        if (n < 1024) return n + ' B';
        if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
        return (n / 1024 / 1024).toFixed(1) + ' MB';
      },
      formatTime(ts) {
        if (!ts) return '-';
        const d = new Date(ts);
        const pad = n => n.toString().padStart(2, '0');
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
          ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
      },
      async doExport() {
        try {
          uni.showLoading({ title: '导出中...' });
          const data = await db.exportAllData();
          const now = Date.now();
          const json = backup.buildExportJson(data, now);
          const filename = 'uhf_backup_' + this.tsForName(now) + '.json';
          const path = await backup.writeBackupFile(filename, json);
          uni.hideLoading();
          this.exportResult = {
            path: path,
            counts: {
              categories: data.categories.length,
              inventory: data.inventory.length,
              records: data.records.length
            }
          };
          this.exportDialogVisible = true;
        } catch (e) {
          uni.hideLoading();
          uni.showToast({ title: '导出失败', icon: 'none' });
          console.error('[backup] 导出失败', e);
        }
      },
      async openImportList() {
        try {
          this.backupFiles = await backup.listBackupFiles();
          this.backupListVisible = true;
        } catch (e) {
          uni.showToast({ title: '读取备份目录失败', icon: 'none' });
          console.error('[backup] 列目录失败', e);
        }
      },
      async selectBackupFile(f) {
        try {
          const text = await backup.readBackupFile(f.url);
          const data = backup.parseBackup(text);
          this.importPreview = {
            file: f,
            data: data,
            counts: {
              categories: data.categories.length,
              inventory: data.inventory.length,
              records: data.records.length
            }
          };
          this.backupListVisible = false;
          this.importConfirmVisible = true;
        } catch (e) {
          uni.showToast({ title: '文件无效或已损坏', icon: 'none' });
          console.error('[backup] 读取/解析失败', e);
        }
      },
      async confirmImport() {
        if (this.importing) return;
        this.importing = true;
        try {
          uni.showLoading({ title: '导入中...' });
          const result = await db.importData(this.importPreview.data);
          uni.hideLoading();
          this.importConfirmVisible = false;
          const msg =
            '品类 新增' + result.categories.added + ' / 跳过' + result.categories.skipped + '\n' +
            '库存 新增' + result.inventory.added + ' / 跳过' + result.inventory.skipped + '\n' +
            '记录 新增' + result.records.added + ' / 跳过' + result.records.skipped;
          uni.showModal({ title: '导入完成', content: msg, showCancel: false });
          this.loadCategories();
        } catch (e) {
          uni.hideLoading();
          uni.showToast({ title: '导入失败', icon: 'none' });
          console.error('[backup] 导入失败', e);
        } finally {
          this.importing = false;
        }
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

.backup-btns { display: flex; gap: 20rpx; }
.backup-btn { flex: 1; height: 88rpx; line-height: 88rpx; text-align: center; border-radius: 10rpx; color: #fff; font-size: 28rpx; }
.backup-btn.export { background: #007AFF; }
.backup-btn.import { background: #34C759; }
.backup-counts { display: flex; flex-direction: column; gap: 8rpx; margin-bottom: 20rpx; font-size: 28rpx; color: #333; }
.backup-path-label { font-size: 24rpx; color: #999; margin-bottom: 6rpx; }
.backup-path { font-size: 24rpx; color: #007AFF; word-break: break-all; background: #f5f5f5; padding: 12rpx; border-radius: 8rpx; margin-bottom: 20rpx; }
.backup-file-list { max-height: 600rpx; margin-bottom: 20rpx; }
.backup-file-item { padding: 20rpx; border-bottom: 1px solid #eee; }
.backup-file-item:active { background: #f0f0f0; }
.backup-file-name { font-size: 28rpx; color: #333; display: block; word-break: break-all; }
.backup-file-meta { font-size: 22rpx; color: #999; display: block; margin-top: 6rpx; }
</style>
