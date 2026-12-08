/** 发布静态服务 + API 反向代理（Node 标准库，无额外依赖）。
 *
 * 路由约定：
 * - /api/*                 代理到后端（默认 http://127.0.0.1:8000）
 * - /releases/<版本>/*     该版本的静态资源，不可变长缓存；缺失一律 404，
 *                          绝不把别的版本的文件顶替过来（不同版本代码不可混用）
 * - /desk/*                当前发布版本里的独立研判工作台
 * - 其余导航路径（/、/accident、/lawlib …）  返回解析后版本的 index.html
 *
 * 版本解析：导航可用 ?v=<版本> 指定；只有完整无缺的版本才会按指定提供，
 * 否则回落到 current 指针指向的当前发布版本。
 */
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { releaseComplete, releasesDir } from './lib/releases.mjs'

const deployDir = path.dirname(fileURLToPath(import.meta.url))
const currentFile = path.join(deployDir, 'current.json')
const backendOrigin = process.env.BACKEND_ORIGIN ?? 'http://127.0.0.1:8000'
const port = Number(process.env.PORT ?? 5173)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
}

function currentVersion() {
  try {
    return JSON.parse(fs.readFileSync(currentFile, 'utf8')).version ?? null
  } catch {
    return null
  }
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, headers)
  res.end(body)
}

function sendFile(res, filePath, headers = {}) {
  const type = MIME[path.extname(filePath)] ?? 'application/octet-stream'
  res.writeHead(200, { 'Content-Type': type, ...headers })
  fs.createReadStream(filePath).pipe(res)
}

/** 安全拼接：拒绝越出根目录的路径。 */
function safeJoin(root, rel) {
  const target = path.normalize(path.join(root, rel))
  return target.startsWith(root + path.sep) || target === root ? target : null
}

function serveReleaseAsset(res, pathname) {
  const rel = pathname.slice('/releases/'.length)
  const target = safeJoin(releasesDir, rel)
  if (!target || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
    // 静态资源缺失就是 404：绝不用其他版本的同名文件顶替。
    return send(res, 404, 'release asset not found', { 'Content-Type': 'text/plain; charset=utf-8' })
  }
  sendFile(res, target, { 'Cache-Control': 'public, max-age=31536000, immutable' })
}

function serveDesk(res, pathname) {
  const version = currentVersion()
  if (!version) return send(res, 503, 'no release published')
  const rel = pathname === '/desk' || pathname === '/desk/' ? 'desk/index.html' : pathname.slice(1)
  const target = safeJoin(path.join(releasesDir, version), rel)
  if (!target || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
    return send(res, 404, 'desk asset not found', { 'Content-Type': 'text/plain; charset=utf-8' })
  }
  sendFile(res, target, { 'Cache-Control': 'no-cache' })
}

function serveNavigation(res, url) {
  const pinned = url.searchParams.get('v')
  const current = currentVersion()
  // 指定版本只在完整时提供；不完整（例如旧资源被清理）就整版回落到当前版本，
  // 保证一个页面只运行同一版本的代码。
  const version = (pinned && releaseComplete(pinned)) ? pinned : current
  if (!version) return send(res, 503, 'no release published')
  const index = path.join(releasesDir, version, 'index.html')
  if (!fs.existsSync(index)) return send(res, 503, `release ${version} has no index.html`)
  sendFile(res, index, { 'Cache-Control': 'no-cache' })
}

function proxyApi(req, res) {
  const target = new URL(req.url, backendOrigin)
  const proxyReq = http.request(
    {
      hostname: target.hostname,
      port: target.port,
      path: target.pathname + target.search,
      method: req.method,
      headers: { ...req.headers, host: target.host },
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers)
      proxyRes.pipe(res)
    },
  )
  proxyReq.on('error', () => send(res, 502, 'backend unavailable', { 'Content-Type': 'text/plain; charset=utf-8' }))
  req.pipe(proxyReq)
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
  const pathname = url.pathname
  if (pathname === '/deploy/health') {
    return send(res, 200, JSON.stringify({ ok: true, current: currentVersion() }), { 'Content-Type': 'application/json; charset=utf-8' })
  }
  if (pathname.startsWith('/api/')) return proxyApi(req, res)
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(res, 405, 'method not allowed', { 'Content-Type': 'text/plain; charset=utf-8' })
  }
  if (pathname.startsWith('/releases/')) return serveReleaseAsset(res, pathname)
  if (pathname === '/desk' || pathname.startsWith('/desk/')) return serveDesk(res, pathname)
  // 导航与 SPA 回退：不带扩展名的路径都交给解析后的版本。
  return serveNavigation(res, url)
})

server.listen(port, '127.0.0.1', () => {
  console.log(`发布服务已监听 http://127.0.0.1:${port}（当前版本：${currentVersion() ?? '未发布'}）`)
})
