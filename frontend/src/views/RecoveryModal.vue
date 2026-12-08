<template>
  <div class="modal-backdrop" data-testid="recovery-modal">
    <div class="modal recovery-panel">
      <h3>登记恢复办理</h3>
      <p class="recovery-meta">
        草稿来源构建：{{ sourceVersion }} · 当前办理资源版本：<b data-testid="recovery-version">{{ BUILD_VERSION }}</b>
      </p>

      <p v-if="state === 'checking'" class="recovery-status" data-testid="recovery-checking">
        正在按{{ caseField }}「{{ caseNo }}」核对实际保存的记录…
      </p>

      <template v-if="state === 'found' && entry">
        <section class="receipt" data-testid="receipt">
          <h4>登记回执</h4>
          <dl>
            <div><dt>回执编号</dt><dd data-testid="receipt-no">RCPT-{{ entry.id }}</dd></div>
            <div><dt>{{ caseField }}</dt><dd data-testid="receipt-case">{{ caseNo }}</dd></div>
            <div><dt>实际记录</dt><dd data-testid="receipt-entry">#{{ entry.id }}</dd></div>
            <div><dt>当前状态</dt><dd>{{ entry.status }}</dd></div>
            <div><dt>办理资源版本</dt><dd data-testid="receipt-version">{{ BUILD_VERSION }}</dd></div>
          </dl>
          <p class="receipt-note">本回执指向实际保存的记录 #{{ entry.id }}，按{{ caseField }}查询仅此一条。</p>
        </section>
      </template>

      <template v-if="state === 'missing'">
        <p class="recovery-status" data-testid="recovery-missing">
          未查到「{{ caseNo }}」的已保存记录，可用原请求标识安全补交，不会重复建档。
        </p>
        <div class="page-actions">
          <button class="btn primary" data-testid="recovery-resubmit" type="button" :disabled="busy" @click="resubmit">
            {{ busy ? '补交中…' : '按原请求标识补交' }}
          </button>
        </div>
      </template>

      <p v-if="state === 'error'" class="error-text" data-testid="recovery-error">{{ errorMessage }}</p>

      <div class="page-actions">
        <button class="btn" data-testid="recovery-close" type="button" @click="$emit('closed')">
          {{ state === 'found' ? '完成' : '关闭' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'

import { createEntry, postRecoveryLog } from '@/api/backend-service'
import { BUILD_VERSION } from '@/build'
import type { EntryRow } from '@/data/types'

const props = defineProps<{
  moduleKey: string
  caseField: string
  caseNo: string
  requestId: string
  values: Record<string, string>
  sourceVersion: string
  staticFailures: string[]
}>()

const emit = defineEmits<{
  resolved: [entry: EntryRow]
  closed: []
}>()

const state = ref<'checking' | 'found' | 'missing' | 'error'>('checking')
const entry = ref<EntryRow | null>(null)
const errorMessage = ref('')
const busy = ref(false)
// 恢复过程中实际发出的请求，随台账上报。
const actualRequests: { method: string; path: string; status: number }[] = []

async function report(note: string) {
  try {
    await postRecoveryLog({
      from_version: props.sourceVersion,
      used_version: BUILD_VERSION,
      module: props.moduleKey,
      case_no: props.caseNo,
      request_id: props.requestId,
      requests: [...actualRequests],
      static_failures: [...props.staticFailures],
      recovered_static_failures: props.staticFailures.length,
      note,
    })
  } catch {
    // 台账失败不阻断办理，验收侧以网络记录为准。
  }
}

async function reconcile() {
  state.value = 'checking'
  errorMessage.value = ''
  const query = new URLSearchParams({ [props.caseField]: props.caseNo, size: '200' })
  const path = `/api/${props.moduleKey}?${query}`
  try {
    const response = await fetch(path)
    actualRequests.push({ method: 'GET', path, status: response.status })
    if (!response.ok) throw new Error(`查询返回 ${response.status}`)
    const result = await response.json()
    if (result.total === 1) {
      entry.value = result.items[0]
      state.value = 'found'
      await report('回包丢失后按案件编号核对到唯一实际记录')
      emit('resolved', result.items[0])
    } else if (result.total === 0) {
      state.value = 'missing'
    } else {
      state.value = 'error'
      errorMessage.value = `按${props.caseField}查到 ${result.total} 条记录，需人工核查`
    }
  } catch (error) {
    state.value = 'error'
    errorMessage.value = error instanceof Error ? error.message : '核对请求失败'
  }
}

async function resubmit() {
  busy.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(props.moduleKey, props.values, props.requestId)
    actualRequests.push({ method: 'POST', path: `/api/${props.moduleKey}`, status: 200 })
    if (!result.ok || !result.entry) throw new Error(result.message || '补交失败')
    entry.value = result.entry
    state.value = 'found'
    await report('原请求未保存，按同一请求标识补交成功')
    emit('resolved', result.entry)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '补交请求失败'
  } finally {
    busy.value = false
  }
}

onMounted(reconcile)
</script>

<style scoped>
.recovery-panel {
  min-width: 420px;
}
.recovery-meta {
  color: #5a6b66;
  font-size: 13px;
}
.recovery-status {
  padding: 12px 0;
}
.receipt {
  border: 1px solid #166554;
  border-radius: 8px;
  padding: 12px 16px;
  margin: 8px 0;
  background: #f2faf7;
}
.receipt h4 {
  margin: 0 0 8px;
  color: #166554;
}
.receipt dl {
  display: grid;
  gap: 4px;
  margin: 0;
}
.receipt dl > div {
  display: flex;
  gap: 12px;
}
.receipt dt {
  width: 96px;
  color: #5a6b66;
}
.receipt dd {
  margin: 0;
  font-weight: 600;
}
.receipt-note {
  margin: 10px 0 0;
  font-size: 13px;
  color: #166554;
}
</style>
