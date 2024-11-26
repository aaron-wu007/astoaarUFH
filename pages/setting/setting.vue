<template>
  <view class="container">
    <!-- 标题 -->
    <view class="title">功率设置</view>

    <!-- 拖动条 -->
	<view id="slider-container">
		<slider min="5" max="33" :value="powerValue" @change="onChange" activeColor="#FFCC33" backgroundColor="#000000" block-color="#8A6DE9" block-size="20" show-value />
	</view>

    <!-- 设置功率按钮 -->
    <button @click="setPower" class="set-power-button" style="margin-top: 20rpx;">{{ buttonText1 }}<br>{{ buttonText2 }}</button>
  </view>
</template>

<script>
	let andoridModule = uni.requireNativePlugin('seuic-uhf');
export default {
  data() {
    return {
		templedata: '',
		powerValue: 15 ,// 初始功率值
		isButtonDisabled: false,
		buttonText1: '设置功率',
		buttonText2: 'Set Power'
    };
  },
  methods: {
    onChange(e) {
      this.powerValue = e.detail.value;
    },
    setPower() {
		let that = this
		// 禁用按钮
	    this.isButtonDisabled = true;
	    this.buttonText1 = '正在设置...';
		this.buttonText2 = 'Setting...';
		setTimeout(() => {
		andoridModule.open((e) => {
			this.templedata = e
			if(e=="打开成功")
			{
				andoridModule.setPower(that.powerValue, (e) => {
					that.templedata = e
					andoridModule.playSound((e) => {});

					if(e=="设置成功")
					{
						uni.showToast({
						  title: `功率已设置为(The Power is) ${that.powerValue}`,
						  icon: 'none'
						});
						andoridModule.close((e) => {
							that.templedata = e
						});
						// 无论成功或失败，最终都需要启用按钮
						that.isButtonDisabled = false;
						that.buttonText1 = '设置功率';
						that.buttonText2 = 'Set Power';
					}
				});
			}
			else{
				uni.showToast({
				  title: `设置失败(The setup failed)`,
				  icon: 'none'
				});
				// 无论成功或失败，最终都需要启用按钮
				that.isButtonDisabled = false;
				that.buttonText1 = '设置功率';
				that.buttonText2 = 'Set Power';
			}
		});
		}, 200);
    }
  }
};
</script>

<style scoped>
.container {
  display: flex;
  width: 90%;
  flex-direction: column;
  padding: 20rpx;
} 

.title {
  font-size: 36rpx;
  margin-bottom: 20rpx;
  color: #333;
}

.set-power-button {
  width: 80%;
  height: 120rpx;
  line-height: 50rpx;
  text-align: center;
  border-radius: 10rpx;
  background-color: #007AFF;
  color: white;
  margin-top: 20rpx;
}
</style>