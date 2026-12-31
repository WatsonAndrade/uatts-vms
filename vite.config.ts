import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: './',
  server: { port: 5273, strictPort: true },
  optimizeDeps: {
    exclude: ['onnxruntime-web'], // já vem pronta, e o Vite perderia o caminho do .wasm
  },
  build: { outDir: 'dist' },
})
