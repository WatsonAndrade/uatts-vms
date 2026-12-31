import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: './',
  server: { port: 5273, strictPort: true },
  // Usadas só no faceWorker: sem isto o Vite as descobre no primeiro movimento e recarrega a página.
  optimizeDeps: {
    include: ['@tensorflow/tfjs', 'upscaler'],
    exclude: ['onnxruntime-web'], // já vem pronta, e o Vite perderia o caminho do .wasm
  },
  build: { outDir: 'dist' },
})
