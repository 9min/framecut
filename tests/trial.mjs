import { createServer } from 'vite'
const name = process.argv[2]
if (
  ![
    'large',
    'dense-markers',
    'dense-selection',
    'sequence-bin',
    'mask-rate',
    'gestures',
    'multicam-dense',
    'retained',
    'paused',
    'stepping',
    'live',
    'live-cuts',
    'inspect-cache',
    'live-mix',
    'many-captions',
    'proxy',
    'frame-index',
    'layers',
    'output-load',
    'proxy-warm',
  ].includes(name)
)
  throw Error('검사 이름을 확인하세요.')
const server = await createServer({
  cacheDir: 'node_modules/.bench-vite',
  server: { hmr: false, watch: null, host: '127.0.0.1', port: 5194, strictPort: true },
  optimizeDeps: {
    noDiscovery: true,
    include: [
      'react',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'idb',
      'lucide-react',
      'mediabunny',
    ],
  },
})
await server.listen()
try {
  await import('./' + name + '.mjs')
} finally {
  await server.close()
}
