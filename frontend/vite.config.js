import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig(({ mode }) => {
  const { MOSCOW_EVENTS_API } = loadEnv(mode, process.cwd(), 'MOSCOW_EVENTS_')

  return {
    plugins: [vue()],
    server: {
      proxy: { '/api': MOSCOW_EVENTS_API || 'http://127.0.0.1:8000' },
    },
  }
})
