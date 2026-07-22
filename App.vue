<script>
	export default {
		onLaunch: function() {
			console.log('App Launch')
			// 初始化 SQLite 数据库（含建表 + 旧数据迁移）；走 ensureInit 保证只初始化一次
			const db = require('@/common/db');
			db.ensureInit().then(function () {
				console.log('App Launch: SQLite 初始化完成');
			}).catch(function (e) {
				console.error('App Launch: SQLite 初始化失败', e);
			});
		},
		onShow: function() {
			
			console.log('App Show')
		},
		onHide: function() {
			console.log('App Hide')
		}
	}
</script>

<style lang="scss">
	/*每个页面公共css */
	@import '@/uni_modules/uni-scss/index.scss';
	/* #ifndef APP-NVUE */
	@import '@/static/customicons.css';
	// 设置整个项目的背景色
	page {
		background-color: #f5f5f5;
	}

	/* #endif */
	.example-info {
		font-size: 14px;
		color: #333;
		padding: 10px;
	}
</style>
