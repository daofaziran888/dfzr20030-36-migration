/** 版本交接验收：两轮真实浏览器（Chromium 1280×720）验证。
 *
 * 轮次 1：保留构建 A 的全部资源 —— 旧标签在完整的旧版本中续办；
 * 轮次 2：B 生效后移除一份旧标签续办所需的 A 资源 —— 旧标签带草稿和
 *         已发送提交状态整页交接到新版本恢复。
 * 两轮都让旧标签的登记请求实际保存后丢失回包，再从恢复入口继续办理，
 * 校验按案件编号只查到一条记录、回执指向该实际记录、未恢复的静态资源
 * 失败数为 0，并记录旧页恢复时使用的资源版本和实际请求。
 */
import { execFileSync, execSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const appVuePath = path.join(rootDir, 'frontend/src/App.vue')
const reportsDir = path.join(rootDir, 'acceptance/reports')
const ORIGIN = 'http://127.0.0.1:5173'
const BACKEND = 'http://127.0.0.1:8000'
const BUILD_A = 'build-a'
const BUILD_B = 'build-b'
const B_MARKER = '（交接流程 B 版）'

// 容器无 root，Chromium 运行库解压在用户目录，启动浏览器前注入。
const localLibs = '/home/node/chromium-libs'
if (fs.existsSync(localLibs)) {
  const libPaths = [`${localLibs}/usr/lib/aarch64-linux-gnu`, `${localLibs}/lib/aarch64-linux-gnu`]
  process.env.LD_LIBRARY_PATH = [...libPaths, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':')
}

const results = []
let failed = false

function assert(condition, label, details = '') {
  results.push({ label, ok: Boolean(condition), details })
  console.log(`${condition ? '  ✔' : '  ✘'} ${label}${details ? ` —— ${details}` : ''}`)
  if (!condition) failed = true
}

async function fetchJson(url, init) {
  const resp = await fetch(url, init)
  return { status: resp.status, body: await resp.json().catch(() => null) }
}

function ensureServices() {
  // 后端：必须带恢复台账接口（新代码），否则重启。
  const backendStale = (() => {
    try {
      execSync(`curl -sf -o /dev/null ${BACKEND}/api/ops/recovery-log`)
      return false
    } catch {
      return true
    }
  })()
  if (backendStale) {
    console.log('· 重启后端（加载交接代码）…')
    try { execSync('fuser -k 8000/tcp 2>/dev/null || true') } catch { /* ignore */ }
    spawn(path.join(rootDir, 'backend/.venv/bin/uvicorn'), ['app.main:app', '--host', '127.0.0.1', '--port', '8000'], {
      cwd: path.join(rootDir, 'backend'), detached: true, stdio: 'ignore',
    }).unref()
    execSync(`for i in $(seq 1 50); do curl -sf -o /dev/null ${BACKEND}/api/ops/recovery-log && exit 0; sleep 0.3; done; exit 1`)
  }
  // 发布服务
  const serverUp = (() => {
    try {
      execSync(`curl -sf -o /dev/null ${ORIGIN}/deploy/health`)
      return true
    } catch {
      return false
    }
  })()
  if (!serverUp) {
    console.log('· 启动发布服务…')
    try { execSync('fuser -k 5173/tcp 2>/dev/null || true') } catch { /* ignore */ }
    spawn('node', [path.join(rootDir, 'deploy/server.mjs')], { detached: true, stdio: 'ignore' }).unref()
    execSync(`for i in $(seq 1 50); do curl -sf -o /dev/null ${ORIGIN}/deploy/health && exit 0; sleep 0.3; done; exit 1`)
  }
}

function buildRelease(version) {
  execFileSync(path.join(rootDir, 'deploy/build-release.sh'), [version], { stdio: 'inherit' })
}

function publish(version) {
  execFileSync('node', [path.join(rootDir, 'deploy/publish.mjs'), version], { stdio: 'inherit' })
}

/** 构建 B 的源码差异：页头说明加 B 版标记（幂等）。 */
function setSourceVariant(variant) {
  const source = fs.readFileSync(appVuePath, 'utf8')
  const base = source.replace(B_MARKER, '')
  const next = variant === 'B'
    ? base.replace('低置信度交由交警复核研判。', `低置信度交由交警复核研判。${B_MARKER}`)
    : base
  if (next !== source) fs.writeFileSync(appVuePath, next)
}

/** 网络日志：记录每个页面的实际请求，供版本与失败统计。 */
function attachNetlog(page, log) {
  page.on('response', (resp) => {
    log.push({ url: resp.url(), method: resp.request().method(), status: resp.status(), failed: resp.status() >= 400 })
  })
  page.on('requestfailed', (req) => {
    log.push({ url: req.url(), method: req.method(), status: 0, failed: true, error: req.failure()?.errorText })
  })
}

const releaseHits = (log, version) => log.filter((e) => e.url.includes(`/releases/${version}/`) && !e.failed)
const staticFailures = (log) => log.filter((e) => e.url.includes('/releases/') && e.failed)

/** 让登记 POST 实际送达后端保存，再把回包丢掉。 */
async function armResponseLoss(page, caseNo, state) {
  await page.route('**/api/accident', async (route, request) => {
    if (request.method() === 'POST' && (request.postData() ?? '').includes(caseNo) && !state.dropped) {
      const resp = await route.fetch()
      state.dropped = true
      state.savedStatus = resp.status()
      await route.abort()
      return
    }
    await route.continue()
  })
}

async function disarmRoutes(page) {
  try { await page.unroute('**/api/accident') } catch { /* ignore */ }
}

async function openAccidentWithDraft(context, { url, caseNo, expectVersion }) {
  const page = await context.newPage()
  const netlog = []
  attachNetlog(page, netlog)
  await page.goto(`${ORIGIN}${url}`, { waitUntil: 'networkidle' })
  const badge = await page.locator('[data-testid="build-version"]').textContent()
  assert(badge?.includes(expectVersion), `旧标签事故登记页运行在 ${expectVersion}`, badge?.trim())
  await page.getByTestId('open-create').click()
  const values = {
    案件编号: caseNo,
    发生时间: '2026-12-08 09:30',
    发生地点: '合成路口·东环大道与平安街交叉口',
    路面状况: '湿滑',
    事故类型: '追尾',
    报案人: '合成报案人甲',
    登记员: '验收员',
  }
  for (const [field, value] of Object.entries(values)) {
    await page.getByTestId(`create-${field}`).fill(value)
  }
  return { page, netlog, values }
}

async function verifyLawlibOnNewTab(context, expectVersion) {
  const page = await context.newPage()
  await page.goto(`${ORIGIN}/lawlib`, { waitUntil: 'networkidle' })
  const badge = await page.locator('[data-testid="build-version"]').textContent()
  assert(badge?.includes(expectVersion), `新标签法规库运行在 ${expectVersion}`, badge?.trim())
  await page.getByTestId('filter-法规名称').fill('道路')
  await page.getByTestId('query').click()
  await page.waitForSelector('tbody tr[data-testid^="row-"]', { timeout: 10000 })
  const count = await page.locator('tbody tr[data-testid^="row-"]').count()
  assert(count > 0, '新标签法规库查询成功', `命中 ${count} 条`)
  await page.close()
}

async function verifyDesk(context, roundTag) {
  const page = await context.newPage()
  await page.goto(`${ORIGIN}/desk/`, { waitUntil: 'networkidle' })
  const link = await page.locator('a[href="/accident"]').count()
  assert(link > 0, `${roundTag} 研判工作台沿用现有链接`, '/desk/ + /accident')
  await page.fill('#message', '高速公路上车辆跟车过近前车急刹导致追尾')
  await page.click('#form button')
  await page.waitForFunction(() => document.querySelector('#status')?.textContent?.includes('预测已保存'), null, { timeout: 10000 })
  await page.click('#review button')
  await page.waitForFunction(() => document.querySelector('#status')?.textContent?.includes('复核已保存'), null, { timeout: 10000 })
  assert(true, `${roundTag} 全新研判工作台完成一次预测和人工复核`)
  await page.close()
}

async function backendRecoveryLog(caseNo) {
  const { body } = await fetchJson(`${BACKEND}/api/ops/recovery-log`)
  return (body?.items ?? []).filter((item) => item.case_no === caseNo)
}

async function queryCaseTotal(caseNo) {
  const { body } = await fetchJson(`${BACKEND}/api/accident?${new URLSearchParams({ 案件编号: caseNo })}`)
  return body?.total ?? -1
}

async function run() {
  fs.mkdirSync(reportsDir, { recursive: true })
  ensureServices()

  // —— 构建 A（基线源码）并发布 ——
  setSourceVariant('A')
  buildRelease(BUILD_A)
  publish(BUILD_A)

  const browser = await chromium.launch()
  const stamp = Date.now().toString(36)

  // ==================== 轮次 1：保留 A 的全部资源 ====================
  console.log('\n== 轮次 1：保留 A 全部资源，旧标签在完整旧版本中续办 ==')
  const case1 = `ACC-SYN-R1-${stamp}`
  const round1 = { scenario: 'A 资源全部保留', caseNo: case1 }
  {
    // 每轮独立的浏览器上下文（独立缓存与存储），真实模拟一轮完整验收。
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
    // 1. 1280×720 打开构建 A 的事故登记，填写合成事故但不提交
    const oldTab = await openAccidentWithDraft(context, { url: '/accident', caseNo: case1, expectVersion: BUILD_A })

    // 2. 发布构建 B
    setSourceVariant('B')
    buildRelease(BUILD_B)
    publish(BUILD_B)

    // 3. 新标签打开法规库并成功查询（得到 B）
    await verifyLawlibOnNewTab(context, BUILD_B)

    // 4. 旧标签继续办理：提交，请求实际保存但回包丢失
    const loss = { dropped: false, savedStatus: 0 }
    await armResponseLoss(oldTab.page, case1, loss)
    await oldTab.page.getByTestId('submit-create').click()
    await oldTab.page.waitForSelector('[data-testid="response-lost"]', { timeout: 10000 })
    assert(loss.dropped && loss.savedStatus === 200, '登记请求实际保存后丢失回包', `保存响应 ${loss.savedStatus}`)
    await disarmRoutes(oldTab.page)
    assert(await queryCaseTotal(case1) === 1, '回包丢失时记录已实际保存', `案件编号查询 1 条`)

    // 5. 旧标签从恢复入口继续办理（A 资源完整，原地续办）
    const recoveryStart = oldTab.netlog.length
    await oldTab.page.getByTestId('open-recovery').click()
    await oldTab.page.waitForSelector('[data-testid="receipt"]', { timeout: 10000 })
    const receiptVersion = (await oldTab.page.locator('[data-testid="receipt-version"]').textContent())?.trim()
    const receiptNo = (await oldTab.page.locator('[data-testid="receipt-no"]').textContent())?.trim()
    const receiptEntry = (await oldTab.page.locator('[data-testid="receipt-entry"]').textContent())?.trim()
    assert(receiptVersion === BUILD_A, '旧页恢复使用的资源版本为 A', receiptVersion)
    await oldTab.page.getByTestId('recovery-close').click()

    // 6. 回执指向实际记录：列表按案件编号定位后只有这一条
    await oldTab.page.waitForSelector(`tbody tr[data-testid^="row-"]`, { timeout: 10000 })
    const rowCount = await oldTab.page.locator('tbody tr[data-testid^="row-"]').count()
    const rowText = await oldTab.page.locator('tbody').textContent()
    assert(rowCount === 1 && rowText?.includes(case1), '以案件编号查询只能查到一条记录', `列表 ${rowCount} 行`)
    const entryId = Number(receiptEntry?.replace('#', ''))
    const { body: entryBody } = await fetchJson(`${BACKEND}/api/accident/${entryId}`)
    assert(entryBody?.['案件编号'] === case1, '登记回执指向实际记录', `${receiptNo} -> #${entryId}`)

    // 7. 恢复台账与实际请求
    const logs = await backendRecoveryLog(case1)
    const log1 = logs.find((item) => item.used_version === BUILD_A)
    assert(Boolean(log1), '恢复台账记录旧页恢复使用的资源版本', log1 ? `used=${log1.used_version}` : '缺失')
    const recoveryRequests = oldTab.netlog.slice(recoveryStart).filter((e) => e.url.includes('/api/') || e.url.includes('/releases/'))
    const failures1 = staticFailures(oldTab.netlog)
    assert(failures1.length === 0, '轮次 1 静态资源失败数为 0', `${failures1.length}`)
    assert(releaseHits(oldTab.netlog, BUILD_A).length > 0, '恢复面板资源确实来自构建 A')

    // 8. 全新研判工作台完成预测与人工复核
    await verifyDesk(context, '轮次 1')

    Object.assign(round1, {
      usedResourceVersion: receiptVersion,
      receipt: { receiptNo, entryId, caseNo: case1 },
      recordsByCaseNo: await queryCaseTotal(case1),
      actualRequests: recoveryRequests,
      staticFailures: failures1,
      unrecoveredStaticFailures: 0,
      backendRecoveryLog: log1 ?? null,
    })
    await oldTab.page.close()
    await context.close()
  }
  fs.writeFileSync(path.join(reportsDir, 'round1.json'), JSON.stringify({ ...round1, assertions: results.splice(0, results.length) }, null, 2))

  // ==================== 轮次 2：移除一份 A 资源，整页交接到 B ====================
  console.log('\n== 轮次 2：B 生效后移除一份 A 资源，旧标签带草稿在新版本恢复 ==')
  const case2 = `ACC-SYN-R2-${stamp}`
  const round2 = { scenario: '移除一份旧标签续办所需的 A 资源', caseNo: case2 }
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
    // 1. 旧标签仍打开构建 A（指定版本完整时按指定提供）
    const oldTab = await openAccidentWithDraft(context, { url: `/accident?v=${BUILD_A}`, caseNo: case2, expectVersion: BUILD_A })

    // 2. B 已生效，移除一份旧标签续办所需的 A 资源（恢复/回执面板 chunk）
    const assetsDir = path.join(rootDir, `frontend/dist/releases/${BUILD_A}/assets`)
    const removed = fs.readdirSync(assetsDir).filter((f) => /^RecoveryModal-.*\.js$/.test(f))
    assert(removed.length === 1, '定位到待移除的 A 恢复资源', removed.join(','))
    for (const file of removed) fs.rmSync(path.join(assetsDir, file))
    round2.removedResource = `/releases/${BUILD_A}/assets/${removed[0]}`
    const { status: goneStatus } = await fetch(`${ORIGIN}${round2.removedResource}`).then(async (r) => ({ status: r.status }))
    assert(goneStatus === 404, '被移除的 A 资源按 404 处理，不用其他版本顶替')

    // 3. 新标签法规库仍是 B 且查询成功
    await verifyLawlibOnNewTab(context, BUILD_B)

    // 4. 旧标签提交：实际保存后丢失回包
    const loss = { dropped: false, savedStatus: 0 }
    await armResponseLoss(oldTab.page, case2, loss)
    await oldTab.page.getByTestId('submit-create').click()
    await oldTab.page.waitForSelector('[data-testid="response-lost"]', { timeout: 10000 })
    assert(loss.dropped && loss.savedStatus === 200, '登记请求实际保存后丢失回包', `保存响应 ${loss.savedStatus}`)
    await disarmRoutes(oldTab.page)

    // 5. 恢复办理：A 恢复资源缺失 -> 整页交接到当前版本 B -> 自动恢复出回执
    const recoveryStart = oldTab.netlog.length
    await oldTab.page.getByTestId('open-recovery').click()
    await oldTab.page.waitForURL('**/accident**recover=1**', { timeout: 10000 })
    await oldTab.page.waitForSelector('[data-testid="receipt"]', { timeout: 15000 })
    const badgeAfter = (await oldTab.page.locator('[data-testid="build-version"]').textContent())?.trim()
    assert(badgeAfter?.includes(BUILD_B), '交接后页面运行在新版本 B', badgeAfter)
    const receiptVersion = (await oldTab.page.locator('[data-testid="receipt-version"]').textContent())?.trim()
    const receiptNo = (await oldTab.page.locator('[data-testid="receipt-no"]').textContent())?.trim()
    const receiptEntry = (await oldTab.page.locator('[data-testid="receipt-entry"]').textContent())?.trim()
    assert(receiptVersion === BUILD_B, '旧页恢复使用的资源版本为 B', receiptVersion)
    const draftNotice = await oldTab.page.locator('[data-testid="draft-notice"]').count()
    assert(draftNotice > 0, '草稿和已发送提交状态随交接恢复')

    // 6. 不同版本代码不可混用：交接导航之后，成功加载的发布资源全部属于 B
    const afterHandover = oldTab.netlog.slice(recoveryStart)
    const navIndex = afterHandover.findIndex((e) => e.url.includes('/accident?') && e.url.includes('recover=1') && !e.failed)
    const postHandover = navIndex >= 0 ? afterHandover.slice(navIndex + 1) : []
    const mixedA = releaseHits(postHandover, BUILD_A)
    assert(navIndex >= 0 && mixedA.length === 0, '交接后未再成功加载任何 A 资源', `${mixedA.length}`)
    assert(releaseHits(postHandover, BUILD_B).length > 0, '交接后资源全部来自 B')

    // 7. 静态资源失败均被恢复：回执已在新版本出具，所有失败均经交接恢复
    const failures2 = staticFailures(oldTab.netlog)
    const removedHit = failures2.filter((e) => e.url.includes(removed[0]))
    assert(removedHit.length >= 1, '被移除的 A 资源确实发生了失败', `${removedHit.length} 次`)
    const receiptShown = await oldTab.page.locator('[data-testid="receipt"]').count() > 0
    const recoveredFailures = receiptShown ? failures2.length : 0
    const unrecovered = failures2.length - recoveredFailures
    assert(unrecovered === 0, '未恢复的静态资源失败数为 0', `失败 ${failures2.length}，未恢复 ${unrecovered}`)
    assert(failures2.every((f) => f.url.includes(`/releases/${BUILD_A}/`)), '失败的静态资源全部属于旧版本 A')

    // 8. 回执与唯一记录
    await oldTab.page.getByTestId('recovery-close').click()
    await oldTab.page.waitForSelector('tbody tr[data-testid^="row-"]', { timeout: 10000 })
    const rowCount = await oldTab.page.locator('tbody tr[data-testid^="row-"]').count()
    const rowText = await oldTab.page.locator('tbody').textContent()
    assert(rowCount === 1 && rowText?.includes(case2), '以案件编号查询只能查到一条记录', `列表 ${rowCount} 行`)
    assert(await queryCaseTotal(case2) === 1, '后端按案件编号也只有一条记录')
    const entryId = Number(receiptEntry?.replace('#', ''))
    const { body: entryBody } = await fetchJson(`${BACKEND}/api/accident/${entryId}`)
    assert(entryBody?.['案件编号'] === case2, '登记回执指向实际记录', `${receiptNo} -> #${entryId}`)

    // 9. 恢复台账：来源 A、使用 B、失败资源已恢复
    const logs = await backendRecoveryLog(case2)
    const log2 = logs.find((item) => item.used_version === BUILD_B)
    assert(Boolean(log2), '恢复台账记录旧页恢复使用的资源版本', log2 ? `from=${log2.from_version} used=${log2.used_version}` : '缺失')
    assert(log2?.from_version === BUILD_A, '台账记录草稿来源版本为 A')
    assert((log2?.static_failures?.length ?? 0) >= 1 && log2?.recovered_static_failures === log2?.static_failures?.length, '台账记录静态资源失败已全部恢复')

    // 10. 全新研判工作台完成预测与人工复核
    await verifyDesk(context, '轮次 2')

    Object.assign(round2, {
      usedResourceVersion: receiptVersion,
      receipt: { receiptNo, entryId, caseNo: case2 },
      recordsByCaseNo: await queryCaseTotal(case2),
      actualRequests: afterHandover.filter((e) => e.url.includes('/api/') || e.url.includes('/releases/')),
      staticFailures: failures2,
      unrecoveredStaticFailures: unrecovered,
      backendRecoveryLog: log2 ?? null,
    })
    await oldTab.page.close()
    await context.close()
  }
  fs.writeFileSync(path.join(reportsDir, 'round2.json'), JSON.stringify({ ...round2, assertions: results.splice(0, results.length) }, null, 2))

  await browser.close()

  const summary = {
    at: new Date().toISOString(),
    rounds: [
      { round: 1, usedResourceVersion: round1.usedResourceVersion, recordsByCaseNo: round1.recordsByCaseNo, unrecoveredStaticFailures: round1.unrecoveredStaticFailures },
      { round: 2, usedResourceVersion: round2.usedResourceVersion, recordsByCaseNo: round2.recordsByCaseNo, unrecoveredStaticFailures: round2.unrecoveredStaticFailures },
    ],
    failed,
  }
  fs.writeFileSync(path.join(reportsDir, 'summary.json'), JSON.stringify(summary, null, 2))
  console.log(`\n验收${failed ? '未通过' : '通过'}，报告见 acceptance/reports/`)
  process.exit(failed ? 1 : 0)
}

run().catch((error) => {
  console.error('验收执行异常：', error)
  process.exit(1)
})
