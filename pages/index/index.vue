<template>
  <view class="container">
    <!-- 顶部按钮 -->
    <view class="top-buttons">
      <button @click="scanBarcode" class="scan-button">扫描条码<br>Scan BarCode</button>
      <!--<button @click="scanLabel" class="scan-button">连续寻卡</button>
	  <button @click="stopScanLabel" class="scan-button">停止扫描</button>-->
    </view>
	
	<view style="padding: 30rpx 0;">扫描结果(Results)：</view>
	
	<view class="input-row">
		<!-- 多行文本框 -->
		<textarea v-model="dataText" class="read-data" placeholder="尚未读到数据(The data has not been read)" disabled />
		<!-- 新增的 L/R 控件 -->
		<view :class="['lr-indicator', lrIndicator === 'L' ? 'bg-light-blue' : 'bg-yellow']">
		  {{ lrIndicator }}
		</view>
	</view>
	
	<view class="buttom-buttons">
	  <button @click="scanLabel" :disabled="isScanButtonDisabled" class="scan-button" style="margin-top: 40rpx;">RFID扫描<br>Start RFID Scanning</button>
	  <button @click="stopScanLabel" class="scan-button" style="margin-top: 40rpx;">停止扫描<br>Stop Scanning</button>
	</view>

  </view>
</template>

<script>
	// 引入插件
	let andoridModule = uni.requireNativePlugin('seuic-uhf');
export default {
  data() {
    return {
      dataText: '',
      currentTab: 0,
	  type: '',
	  result: '',
	  lrIndicator: '', // 默认值为 'L'
	  isScanButtonDisabled: false, // 控制 "连续寻卡" 按钮的状态
    };
  },
  methods: {
	  // 辅助函数：将十六进制字符串转换为 ASCII 字符串
	hexToAscii(hexString) {
		let asciiString = '';
	    for (let i = 0; i < hexString.length-2; i += 2) {
	      const hex = hexString.substr(i, 2);
	      const decimal = parseInt(hex, 16);
	      asciiString += String.fromCharCode(decimal);
	    }
		const last_hex = hexString.substr(hexString.length-2, 2);
		const last_decimal = parseInt(last_hex, 16);
		if(last_decimal<5)
		{
			//asciiString+="L"
			this.lrIndicator="L"
		}
		else{
			//asciiString+="R"
			this.lrIndicator="R"
		}
	    return asciiString;
	},
    scanBarcode() {
		//先停止扫描，万一没有停止。
		andoridModule.inventoryStop((e) => {andoridModule.close((e) => {});});
		this.isScanButtonDisabled = false;
		// 允许从相机和相册扫码
		let that = this;
		uni.scanCode({
			scanType:['barCode'],
			success: function (res) {
				that.dataText=res.result;
				//console.log('条码类型：' + res.scanType);
				//console.log('条码内容：' + res.result);
			}
		});
    },
	stopScanLabel()
	{
		this.isScanButtonDisabled = false;
		this.dataText='';
		this.lrIndicator='';
		andoridModule.inventoryStop((e) => {
			this.templedata = e
			uni.showToast({
			  title: '停止扫描标签'+JSON.stringify(e),
			  icon: 'none'
			});
			andoridModule.close((e) => {
				this.templedata = e
			});
		});

	},
    scanLabel() {
		this.isScanButtonDisabled = true;
		let that = this
			  
		andoridModule.open((e) => {
			this.templedata = e
			if(e=="打开成功")
			{
				andoridModule.playSound((e) => {});
				andoridModule.inventoryStart((e) => {
					if (e != '未寻到') {
						// 解析 e 的值
					 	let parsedData = e;
						
						// 存储转换后的 ASCII 字符串
						let asciiIds = "";
					
						// 遍历解析后的数据
					// 	parsedData.forEach(item => {
					// 	  // 将十六进制 id 转换为 ASCII 字符串
					// 	  let asciiId = that.hexToAscii(item.id);
					
					// 	  // 将转换后的 ASCII 字符串添加到数组中
					// 	  asciiIds+=asciiId+"\n";
					// 	  //asciiIds.push(asciiId);
					// 	});
						//只取第一个数据
						if (parsedData.length > 0) {
							// 获取并转换第一个元素的 id 为 ASCII 字符串
							let asciiId = that.hexToAscii(parsedData[0].id);
							asciiIds+=asciiId+"\n";
						} else {
							asciiIds="未扫描到数据！！"
						}
					
						// 输出结果
						//this.dataText = JSON.stringify(asciiIds);
						this.dataText = asciiIds;
							
						//this.dataText=JSON.stringify(e)
						andoridModule.playSound((e) => {});
						// uni.showToast({
						//   title: '扫描结果：'+ JSON.stringify(e),
						//   icon: 'none'
						// });
						//console.info("连续寻卡：" + JSON.stringify(e))
					} else {
						that.templedata = e
						that.dataText='';
						that.lrIndicator='';
						uni.showToast({
						  title: '扫描异常(Scan Failed)：'+ JSON.stringify(e),
						  icon: 'none'
						});
					}
				});
			}
			else{
				this.dataText='';
				this.lrIndicator='';
				uni.showToast({
				  title: `扫描异常：设备打开失败(The device failed to turn on)`,
				  icon: 'none'
				});
			}
		});
  
    },
    changeTab(e) {
      this.currentTab = e.index;
    }
  }
};
</script>

<style scoped>
.container {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.top-buttons {
  display: flex;
  justify-content: space-around;
  padding: 20rpx;
  background-color: #f5f5f5;
}

.scan-button {
  width: 60%;
  height: 120rpx;
  line-height: 60rpx;
  text-align: center;
  border-radius: 10rpx;
  background-color: #007aff;
  color: white;
  margin-top: 40rpx;
}
.input-row {
  display: flex;
  align-items: center;
  width: 100%;
}
.read-data {
  flex-grow: 1;
  padding: 10rpx;
  font-size: 60rpx;
  color: #333;
  resize: none;
  word-break: break-all; /* 自动换行 */
  white-space: pre-wrap; /* 保持换行和空格 */
  overflow-y: auto; /* 允许滚动 */
}
.lr-indicator {
  width: 100rpx;
  height: 100rpx;
  display: flex;
  justify-content: center;
  align-items: center;
  color: black;
  font-weight: bold;
  font-size: 70rpx;
  margin-left: 20rpx;
}

.bg-light-blue {
  background-color: lightblue;
}

.bg-yellow {
  background-color: yellow;
}
</style>