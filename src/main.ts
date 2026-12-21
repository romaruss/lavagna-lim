import { createApp } from 'vue'
import { createPinia } from 'pinia'
import LavagnaApp from './LavagnaApp.vue'
import './i18n'
import './style.css'

const app = createApp(LavagnaApp, { mode: 'standalone' })
app.use(createPinia())
app.mount('#app')

if (typeof document !== 'undefined' && 'fonts' in document) {
  void document.fonts.load("600 42px 'Patrick Hand'").catch(() => undefined)
}
