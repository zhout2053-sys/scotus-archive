import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'

function copyJsonTree(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) return
  fs.mkdirSync(destDir, { recursive: true })
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name)
    const destPath = path.join(destDir, entry.name)
    if (entry.isDirectory()) {
      copyJsonTree(srcPath, destPath)
    } else if (entry.name.endsWith('.json')) {
      fs.copyFileSync(srcPath, destPath)
    }
  }
}

/**
 * Serves root /data/**\/*.json during dev and copies them into dist/data/ during build,
 * keeping data/cases.json, data/updates.json, and sharded data/pdf_index/*.json as the
 * single source of truth.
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
          const rel = cleanUrl.slice('/data/'.length)
          const resolved = path.resolve(dataDir, rel)
          if (resolved.startsWith(dataDir) && fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.setHeader('Cache-Control', 'no-cache')
            fs.createReadStream(resolved).pipe(res)
            return
          }
        }
        next()
      })
    },
    closeBundle() {
      const outDataDir = path.resolve(__dirname, 'dist', 'data')
      copyJsonTree(dataDir, outDataDir)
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
