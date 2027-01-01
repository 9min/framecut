import { voicePlugin } from './scripts/voice.mjs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [react(), voicePlugin()],
  optimizeDeps: { include: ['fflate', 'zod', 'mediabunny', '@modelcontextprotocol/client'] },
  server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.loop/**'] } },
  worker: { format: 'es' },
})
