import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'

/**
 * Serves root /data/*.json during dev and copies them into dist/data/ during build,
 * keeping data/cases.json & data/updates.json as the single source of truth.
 */
function scotusDataPlugin() {
  const dataDir = path.resolve(__dirname, 'data')
  return {
    name: 'scotus-data-plugin',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url) return next()
        const cleanUrl = req.url.split('?')[0]
        if (cleanUrl.startsWith('/data/') && cleanUrl.endsWith('.json')) {
          const filename = path.basename(cleanUrl)
          const filePath = path.join(dataDir, filename)
          if (fs.existsSync(filePath)) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.setHeader('Cache-Control', 'no-cache')
            fs.createReadStream(filePath).pipe(res)
            return
          }
        }
        next()
      })
    },
    closeBundle() {
      const outDataDir = path.resolve(__dirname, 'dist', 'data')
      fs.mkdirSync(outDataDir, { recursive: true })
      if (fs.existsSync(dataDir)) {
        for (const file of fs.readdirSync(dataDir)) {
          if (file.endsWith('.json')) {
            fs.copyFileSync(path.join(dataDir, file), path.join(outDataDir, file))
          }
        }
      }
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), scotusDataPlugin()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
  },
})
