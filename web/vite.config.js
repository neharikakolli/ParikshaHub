import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 5173,

    proxy: {
        '/api/3005': {
            target: 'http://results:3000',
            changeOrigin: true,
            rewrite: path => path.replace(/^\/api\/3005/, '')
        },
      '/api/3001': {
        target: 'http://application:3000',
        changeOrigin: true,
        rewrite: path => path.replace(/^\/api\/3001/, '')
      },

      '/api/3002': {
        target: 'http://allocation:3000',
        changeOrigin: true,
        rewrite: path => path.replace(/^\/api\/3002/, '')
      },

      '/api/3003': {
        target: 'http://scoring:3000',
        changeOrigin: true,
        rewrite: path => path.replace(/^\/api\/3003/, '')
      },

      '/api/3004': {
        target: 'http://simulator:3000',
        changeOrigin: true,
        rewrite: path => path.replace(/^\/api\/3004/, '')
      }
    }
  }
});
