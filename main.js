
// #ifndef VUE3
import Vue from 'vue'
import App from './App'

Vue.config.productionTip = false
Vue.prototype.ScanAudio = function() {
    var music = null;
    music = uni.createInnerAudioContext(); //创建播放器对象
    music.src = "static/scan.ogg";
    music.play(); //执行执行播放
    music.onEnded(() => {
        //音频播放结束
        music = null;
    });}
App.mpType = 'app'

const app = new Vue({
    ...App
})
app.$mount()
// #endif

// #ifdef VUE3
import { createSSRApp } from 'vue'
import App from './App.vue'
export function createApp() {
  const app = createSSRApp(App)
  return {
    app
  }
}
// #endif