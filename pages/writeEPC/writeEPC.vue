<template>
  <view class="container">
    <!-- 顶部按钮 -->
    <view class="top-buttons">
      <button @click="scanLabel" :disabled="isScanButtonDisabled" class="scan-button">扫描需要复制的芯片<br>Scan the chip</button>
    </view>
	
	<view style="padding: 30rpx 0;">需要复制的内容(Results)：</view>
	
	<view class="input-row">
		<!-- 多行文本框 -->
		<textarea v-model="dataText" class="read-data" placeholder="尚未读到数据(The data has not been read)" disabled />
		<!-- 新增的 L/R 控件 -->
		<view :class="['lr-indicator', lrIndicator === 'L' ? 'bg-light-blue' : 'bg-yellow']">
		  {{ lrIndicator }}
		</view>
	</view>
	
	<!--<textarea v-model="countText" class="count-data" placeholder="已成功拷贝 0 张芯片" disabled />-->
	
	<view class="buttom-buttons">
	  <button @click="writeLabel" :disabled="isCopyButtonDisabled" class="scan-button" style="margin-top: 40rpx;">复制芯片数据写入<br>Write It To Another</button>
	  <button @click="stopScanLabel" class="scan-button" style="margin-top: 40rpx;">停止扫描<br>Stop Scanning</button>
	</view>

  </view>
</template>

<script>
	let andoridModule = uni.requireNativePlugin('seuic-uhf');
	export default {
		data() {
			return {
				dataText: '',
				//countText: '',
				currentTab: 0,
				copyNum: 0,
				type: '',
				result: '',
				lrIndicator: '', // 默认值为 ''
				isScanButtonDisabled: false, // 控制 "连续寻卡" 按钮的状态
				isCopyButtonDisabled: false, // 控制 "连续寻卡" 按钮的状态
				epcData:'',//保存扫描到的epc数据
			}
		},
		methods: {
			changeTab(e) {
			  this.currentTab = e.index;
			},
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
			stopScanLabel()
			{
				this.isScanButtonDisabled = false;
				this.isCopyButtonDisabled = false;

				andoridModule.inventoryStop((e) => {
					uni.showToast({
					  title: '停止扫描标签'+JSON.stringify(e),
					  icon: 'none'
					});
					andoridModule.close((e) => {
					});
				});
			
			},
			// stopwrite()
			// {
			// 	this.dataText='';
			// 	this.lrIndicator='';
			// 	this.countText='';
			// 	this.isCopyButtonDisabled=false;
			// 	andoridModule.inventoryStop(() => {
			// 		console.log('扫描已停止');
			// 		this.isScanButtonDisabled=false;
			// 	});
			// },
			writeLabel()
			{
				//this.dataText='';
				//this.lrIndicator='';
				//this.isCopyButtonDisabled=true;
				//扫描到芯片并写入
				let that = this
				//let num = 0;
				
				if(that.epcData.length==0)
				{
					uni.showToast({
					  title: `没有复制数据(No data to copy)`,
					  icon: 'none'
					});
					return;
				}
				
				andoridModule.open((e) => {
					if(e=="打开成功")
					{
						andoridModule.playSound((e) => {});
						//调试用
						// andoridModule.writeTagData('45554330315244433530303931340001','440045554330315244433530303931340008','1','2','18','00000000', (e) => {
						// 	console.log("写入："+e)
						// });
						// andoridModule.readTagData('45554330315244433530303931340008', '1','2', '10', '00000000', (e) => {
						// 	console.log("读取："+e)
						// });
						// andoridModule.inventoryStart((e) => {
						// 	if (e != '未寻到') {
						// 		let parsedData = e;
						// 		var epc = parsedData[0].id
						// 		let len = that.epcData.length/2
						// 		console.log("EPC:"+epc)
						// 		console.log("DATA:"+that.epcData)
						// 		//console.log("length:"+len)
						// 		//that.writeTagData(epc,that.epcData,'1','4',len,'00000000');
						// 		andoridModule.writeTagData(epc,that.epcData,'1','4',len,'00000000', (e) => {
						// 			console.log("写返回："+e)
						// 			if(e=='写入成功')
						// 			{
						// 				num++;
						// 				that.countText='已成功拷贝 '+num+' 张芯片';
						// 			}
						// 		});
						// 		andoridModule.playSound((e) => {});
						// 	} else {
						// 		console.info("寻卡：" + e)
						// 	}
						// });

						andoridModule.inventoryOnce(800, (e) => {
							//	this.templedata =  e
							if (e != '未寻到') {
								var data = JSON.parse(JSON.stringify(e))
								var epc = data.id
								let len = (that.epcData.length/2)+2;
								let tmp='4400'+that.epcData;
								console.log("EPC:"+epc)
								console.log("DATA:"+tmp)
								//console.log("length:"+len)
								that.writeTagData(epc,tmp,'1','2',len,'00000000');
								andoridModule.playSound((e) => {});
							} else {
								uni.showToast({
								  title: "寻卡异常: "+JSON.stringify(e),
								  icon: 'none'
								});
								//console.info("单次寻卡：" + e)
							}
						});
					}
					else{
						uni.showToast({
						  title: `扫描异常：设备打开失败(The device failed to turn on)`,
						  icon: 'none'
						});
					}
				});
			},
			/* 写标签 */
			writeTagData(oldwrite, newwrite, bank, address, lenth, password) {
				andoridModule.writeTagData(oldwrite, newwrite, bank, address, lenth, password, (e) => {
					if(e=='写入成功')
					{
						this.copyNum++;
					}
					uni.showToast({
					  title: JSON.stringify(e)+"\n拷贝次数："+this.copyNum,
					  icon: 'none'
					});
				});
			},
			scanLabel() {
				this.isScanButtonDisabled=true;
				//this.isCopyButtonDisabled=false;
				//this.countText='';
				this.dataText='';
				this.lrIndicator='';
				this.copyNum=0;
				andoridModule.inventoryStop(() => {
					console.log('扫描已停止');
				});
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
								var data = JSON.stringify(parsedData[0])
								console.log("读到的数据："+data)
								
								// 存储转换后的 ASCII 字符串
								let asciiIds = "";

								//只取第一个数据
								if (parsedData.length > 0) {
									// 获取并转换第一个元素的 id 为 ASCII 字符串
									that.epcData=parsedData[0].id;
									let asciiId = that.hexToAscii(parsedData[0].id);
									asciiIds+=asciiId+"\n";
									// 输出结果
									this.dataText = asciiIds;
									
									 // 停止扫描
									andoridModule.inventoryStop(() => {
										console.log('扫描已停止');
										this.isScanButtonDisabled=false;
									});
								} else {
									asciiIds="未扫描到数据！！"
								}
								
								//this.dataText=JSON.stringify(e)
								andoridModule.playSound((e) => {});
							} else {
								//that.templedata = e
								that.dataText='';
								that.lrIndicator='';
								//that.countText='';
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
						//this.countText='';
						uni.showToast({
						  title: `扫描异常：设备打开失败(The device failed to turn on)`,
						  icon: 'none'
						});
					}
				});
			  
			},
		}
	}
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
