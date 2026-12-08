/** 版本完整性校验：index.html、资源清单及清单内每个文件都在，才算完整可服务。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const libDir = path.dirname(fileURLToPath(import.meta.url))
export const releasesDir = path.resolve(libDir, '../../frontend/dist/releases')

export function releaseComplete(version) {
  const dir = path.join(releasesDir, version)
  try {
    if (!fs.existsSync(path.join(dir, 'index.html'))) return false
    const manifestPath = path.join(dir, '.vite', 'manifest.json')
    if (!fs.existsSync(manifestPath)) return false
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    for (const chunk of Object.values(manifest)) {
      if (chunk.file && !fs.existsSync(path.join(dir, chunk.file))) return false
      for (const css of chunk.css ?? []) {
        if (!fs.existsSync(path.join(dir, css))) return false
      }
      for (const asset of chunk.assets ?? []) {
        if (!fs.existsSync(path.join(dir, asset))) return false
      }
    }
    return true
  } catch {
    return false
  }
}
