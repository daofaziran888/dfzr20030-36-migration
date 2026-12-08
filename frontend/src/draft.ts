/** 登记草稿与版本交接的本地持久化。
 *
 * 草稿随输入即时保存，并记录生成它的构建版本与提交状态：
 * - editing：还在填写，尚未提交；
 * - sent：提交请求已发出但回包未确认（可能已保存）；
 * - acked：已核对到实际记录。
 * 旧版本资源不可用时，新版本整页接管后凭草稿继续办理，绝不混用两版代码。
 */
import { BUILD_VERSION } from './build'

export type SubmitState = 'editing' | 'sent' | 'acked'

export type RegistrationDraft = {
  moduleKey: string
  values: Record<string, string>
  requestId: string
  submitState: SubmitState
  /** 创建草稿的构建版本，交接恢复时据此记录来源版本。 */
  sourceVersion: string
  updatedAt: number
  sentAt?: number
  /** 恢复过程中遇到的静态资源失败（旧版本资源 URL）。 */
  staticFailures: string[]
}

const KEY_PREFIX = 'workbench-draft:'

export function loadDraft(moduleKey: string): RegistrationDraft | null {
  try {
    const raw = localStorage.getItem(KEY_PREFIX + moduleKey)
    if (!raw) return null
    const parsed = JSON.parse(raw) as RegistrationDraft
    if (!parsed || typeof parsed !== 'object' || !parsed.requestId) return null
    if (!Array.isArray(parsed.staticFailures)) parsed.staticFailures = []
    return parsed
  } catch {
    return null
  }
}

export function saveDraft(draft: RegistrationDraft): void {
  localStorage.setItem(
    KEY_PREFIX + draft.moduleKey,
    JSON.stringify({ ...draft, updatedAt: Date.now() }),
  )
}

export function clearDraft(moduleKey: string): void {
  localStorage.removeItem(KEY_PREFIX + moduleKey)
}

export function newRequestId(): string {
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function createDraft(
  moduleKey: string,
  values: Record<string, string>,
): RegistrationDraft {
  return {
    moduleKey,
    values: { ...values },
    requestId: newRequestId(),
    submitState: 'editing',
    sourceVersion: BUILD_VERSION,
    updatedAt: Date.now(),
    staticFailures: [],
  }
}
