import { voicePlugin } from './scripts/voice.mjs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [react(), voicePlugin()],
  // Keep React's URL stable across editor-only updates. Leave lazy tools and
  // codec workers on their own loading paths.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react-runtime',
              priority: 10,
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
            },
            { name: 'editor', test: /[\\/]index\.html$/ },
          ],
        },
      },
    },
  },
  optimizeDeps: { include: ['fflate', 'zod', 'mediabunny', '@modelcontextprotocol/client'] },
  server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.loop/**'] } },
  worker: { format: 'es' },
})
