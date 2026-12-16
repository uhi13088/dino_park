import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { wildwoodAssets } from './wildwoodAssets';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), wildwoodAssets()],
  resolve: {
    dedupe: ['three'],
    alias: {
      '@wildwood': path.resolve(__dirname, '../../docs/assets/source/clay-3d/wildwood/src'),
      'lod-codec': 'three/addons/libs/meshopt_decoder.module.js',
      '@': path.resolve(__dirname, './src'),
      '@components': path.resolve(__dirname, './src/components'),
      '@features': path.resolve(__dirname, './src/features'),
      '@game': path.resolve(__dirname, './src/game'),
      '@stores': path.resolve(__dirname, './src/stores'),
      '@hooks': path.resolve(__dirname, './src/hooks'),
      '@api': path.resolve(__dirname, './src/api'),
      '@assets': path.resolve(__dirname, './src/assets'),
    },
  },
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
      '/socket.io': {
        target: 'http://localhost:4000',
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    // 청크 크기 경고 한도 (500KB)
    chunkSizeWarningLimit: 500,
    rollupOptions: {
      output: {
        // PixiJS는 WebGL과 WebGPU 렌더러를 필요할 때 따로 불러온다.
        manualChunks(id) {
          if (id.endsWith('/three/build/three.core.js')) return 'three-core';
          if (id.endsWith('/three/build/three.module.js')) return 'three-renderer';
          if (/\/node_modules\/(react|react-dom|react-router-dom)\//.test(id))
            return 'react-vendor';
          if (/\/node_modules\/(zustand|@tanstack\/react-query)\//.test(id)) return 'state-vendor';
          if (/\/node_modules\/(framer-motion|clsx|tailwind-merge)\//.test(id)) return 'ui-vendor';
        },
        // 에셋 파일 정리
        assetFileNames: (assetInfo) => {
          const info = assetInfo.name?.split('.') || [];
          const ext = info[info.length - 1];
          if (/png|jpe?g|svg|gif|tiff|bmp|ico/i.test(ext)) {
            return `assets/images/[name]-[hash][extname]`;
          }
          if (/woff2?|eot|ttf|otf/i.test(ext)) {
            return `assets/fonts/[name]-[hash][extname]`;
          }
          return `assets/[name]-[hash][extname]`;
        },
        chunkFileNames: 'js/[name]-[hash].js',
        entryFileNames: 'js/[name]-[hash].js',
      },
    },
    // 압축 최적화
    minify: 'terser',
    terserOptions: {
      compress: {
        drop_console: true,
        drop_debugger: true,
      },
    },
  },
  // 개발 모드 최적화
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'zustand',
      'pixi.js',
      'three',
      'three/addons/loaders/GLTFLoader.js',
      'three/addons/geometries/RoundedBoxGeometry.js',
      'three/addons/utils/SkeletonUtils.js',
      'three/addons/libs/meshopt_decoder.module.js',
      'three/addons/libs/fflate.module.js',
    ],
  },
});
