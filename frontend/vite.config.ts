import { loadEnv } from 'vite'
import { version } from './package.json'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

const release = loadEnv('production', '.', 'CLOUDTUNE_RELEASE').CLOUDTUNE_RELEASE
const builtAt = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium',
}).format(new Date())

export default defineConfig({
  define: {
    'import.meta.env.CLOUDTUNE_VERSION': JSON.stringify(release || version),
    'import.meta.env.CLOUDTUNE_RELEASE': JSON.stringify(Boolean(release)),
    'import.meta.env.CLOUDTUNE_BUILT_AT': JSON.stringify(builtAt),
  },
  plugins: [vue()],
  resolve: {
    preserveSymlinks: true,
  },
  server: {
    proxy: {
      '/access/': 'http://127.0.0.1:5000',
      '^/(song|search|playlist|album|artist|toplist|download|health|stats|api/info)(\\?.*)?$': {
        target: 'http://127.0.0.1:5000',
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
    setupFiles: ['./src/test/setup.ts'],
  },
})
