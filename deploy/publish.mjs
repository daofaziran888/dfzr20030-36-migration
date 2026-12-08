/** 发布指定版本：校验产物完整后，原子切换 current 指针。
 * 用法: node deploy/publish.mjs <版本>
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { releaseComplete, releasesDir } from './lib/releases.mjs'

const deployDir = path.dirname(fileURLToPath(import.meta.url))
const version = process.argv[2]
if (!version) {
  console.error('用法: node deploy/publish.mjs <版本>')
  process.exit(1)
}

if (!releaseComplete(version)) {
  console.error(`版本 ${version} 产物不完整，拒绝发布（目录：${path.join(releasesDir, version)}）`)
  process.exit(1)
}

// 先写临时文件再改名，切换对正在服务的进程是原子的。
const pointer = path.join(deployDir, 'current.json')
const tmp = `${pointer}.tmp`
fs.writeFileSync(tmp, JSON.stringify({ version, publishedAt: new Date().toISOString() }, null, 2))
fs.renameSync(tmp, pointer)
console.log(`已发布 ${version}，current -> ${version}`)
