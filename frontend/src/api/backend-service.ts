import { request } from './client'
import { moduleMeta } from '@/data/modules'
import type { ActionResult, EntryRow, OverviewResult, PageResult } from '@/data/types'

export { moduleMeta }

export async function listEntries(
  key: string,
  filters: Record<string, string> = {},
): Promise<PageResult> {
  const query = new URLSearchParams(filters)
  query.set('size', '200')
  const items: EntryRow[] = []
  for (let page = 1; ; page++) {
    query.set('page', String(page))
    const response = await request(`/api/${key}?${query}`)
    if (!response.ok) throw new Error('业务数据读取失败')
    const result: PageResult = await response.json()
    items.push(...result.items)
    if (!result.items.length || items.length >= result.total) {
      return { ...result, items, total: items.length }
    }
  }
}

export async function createEntry(
  key: string,
  values: Record<string, string>,
  requestId?: string,
): Promise<ActionResult> {
  // 登记请求携带幂等标识：回包丢失后用同一标识重发或核对，不会重复建档。
  const response = await request(`/api/${key}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(requestId ? { 'Idempotency-Key': requestId } : {}),
    },
    body: JSON.stringify({ values, requestId }),
  })
  return await response.json()
}

export async function runAction(
  key: string,
  id: number,
  action: string,
): Promise<ActionResult> {
  const response = await request(`/api/${key}/${id}/actions`, {
    method: 'POST',
    body: JSON.stringify({ action }),
  })
  return await response.json()
}

export async function downloadEntries(
  key: string,
  filters: Record<string, string> = {},
): Promise<void> {
  const query = new URLSearchParams(filters).toString()
  const response = await request(`/api/${key}/export?${query}`)
  if (!response.ok) throw new Error('业务数据导出失败')
  const url = URL.createObjectURL(await response.blob())
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${key}.csv`
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export async function loadOverview(): Promise<OverviewResult> {
  const response = await request('/api/overview')
  if (!response.ok) throw new Error('运营概览读取失败')
  return await response.json()
}

/** 恢复台账：旧页恢复时使用的资源版本与实际请求，随回执一起上报。 */
export type RecoveryReport = {
  from_version: string
  used_version: string
  module: string
  case_no: string
  request_id: string
  requests: { method: string; path: string; status: number }[]
  static_failures: string[]
  recovered_static_failures: number
  note?: string
}

export async function postRecoveryLog(report: RecoveryReport): Promise<void> {
  const response = await request('/api/ops/recovery-log', {
    method: 'POST',
    body: JSON.stringify(report),
  })
  if (!response.ok) throw new Error('恢复台账写入失败')
}
