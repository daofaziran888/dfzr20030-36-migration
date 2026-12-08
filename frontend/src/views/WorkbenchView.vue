<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <p v-if="draftNotice" class="draft-notice" data-testid="draft-notice">{{ draftNotice }}</p>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div v-if="responseLost" class="lost-banner" data-testid="response-lost">
          <span>登记请求已发出但回包丢失，记录可能已保存。请点「恢复办理」按{{ meta.fields[0] }}核对实际记录，不要重复提交。</span>
          <button class="btn primary" data-testid="open-recovery" type="button" @click="openRecovery">
            恢复办理
          </button>
        </div>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <component
      :is="recoveryComponent"
      v-if="showRecovery && recoveryComponent"
      v-bind="recoveryProps"
      @resolved="onRecoveryResolved"
      @closed="onRecoveryClosed"
    />

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch, type Component } from 'vue'

import {
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
} from '@/api/backend-service'
import { BUILD_VERSION } from '@/build'
import {
  clearDraft,
  createDraft,
  loadDraft,
  saveDraft,
  type RegistrationDraft,
} from '@/draft'
import type { EntryRow } from '@/data/types'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const responseLost = ref(false)
const draftNotice = ref('')

// 登记草稿：随输入保存，跨版本交接时凭它续办。
const draft = ref<RegistrationDraft | null>(null)
// 恢复/回执面板按需加载：它是每个构建版本独立的异步资源，
// 旧版本该资源被清理时，加载失败会触发整页交接，绝不混用两版代码。
const recoveryComponent = shallowRef<Component | null>(null)
const showRecovery = ref(false)
const recoveryProps = ref<Record<string, unknown>>({})

const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

function ensureDraft(): RegistrationDraft {
  if (!draft.value) draft.value = createDraft(meta.key, createValues.value)
  return draft.value
}

// 表单内容变化即保存草稿，提交状态保持不变。
watch(createValues, (values) => {
  if (!showCreate.value) return
  const current = ensureDraft()
  if (current.submitState === 'acked') return
  current.values = { ...values }
  saveDraft(current)
}, { deep: true })

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function restoreFromDraft(saved: RegistrationDraft) {
  draft.value = saved
  createValues.value = { ...createValues.value, ...saved.values }
  draftNotice.value = `已恢复未完成的登记草稿（来自构建 ${saved.sourceVersion}，请求标识 ${saved.requestId}）`
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  responseLost.value = false
  draftNotice.value = ''
  const saved = loadDraft(meta.key)
  if (saved && saved.submitState !== 'acked') restoreFromDraft(saved)
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  responseLost.value = false
  // 先落草稿再发请求：回包丢失后凭 sent 状态恢复，请求标识保证幂等。
  const current = ensureDraft()
  current.values = { ...createValues.value }
  current.submitState = 'sent'
  current.sentAt = Date.now()
  saveDraft(current)
  try {
    const result = await createEntry(meta.key, current.values, current.requestId)
    if (!result.ok) {
      // 业务校验未通过：记录未保存，草稿回到编辑态可修正后重提。
      current.submitState = 'editing'
      saveDraft(current)
      throw new Error(result.message)
    }
    showCreate.value = false
    await reload()
    // 回执统一走恢复面板：按案件编号核对实际记录后出回执。
    await openRecovery()
  } catch (error) {
    if (current.submitState === 'sent') {
      // 网络层失败：请求可能已保存但回包丢失，提供恢复入口。
      responseLost.value = true
      errorMessage.value = `${error instanceof Error ? error.message : '登记失败'}（可通过恢复办理核对实际记录）`
    } else {
      errorMessage.value = error instanceof Error ? error.message : '登记失败'
    }
  } finally {
    creating.value = false
  }
}

async function openRecovery() {
  const current = ensureDraft()
  recoveryProps.value = {
    moduleKey: meta.key,
    caseField: meta.fields[0],
    caseNo: String(current.values[meta.fields[0]] ?? ''),
    requestId: current.requestId,
    values: { ...current.values },
    sourceVersion: current.sourceVersion,
    staticFailures: [...current.staticFailures],
  }
  try {
    // 按需加载恢复面板：旧版本资源完整时旧标签原地续办；
    // 资源缺失时 import 抛错，进入整页交接。
    const loaded = await import('./RecoveryModal.vue')
    recoveryComponent.value = loaded.default
    showRecovery.value = true
  } catch (error) {
    handoverToCurrentRelease(error)
  }
}

function handoverToCurrentRelease(error: unknown) {
  const current = ensureDraft()
  const detail = error instanceof Error ? error.message : String(error)
  const match = detail.match(/https?:\/\/\S+/)
  const failedUrl = match ? match[0] : `RecoveryModal chunk (build ${BUILD_VERSION})`
  if (!current.staticFailures.includes(failedUrl)) current.staticFailures.push(failedUrl)
  saveDraft(current)
  // 整页交接到本版本（发布服务在校验完整性后决定是否回落到当前版本），
  // 绝不在旧页面里混入新版本的代码。
  location.assign(`/${meta.key}?recover=1&v=${BUILD_VERSION}`)
}

async function onRecoveryResolved(entry: EntryRow) {
  const current = ensureDraft()
  current.submitState = 'acked'
  saveDraft(current)
  responseLost.value = false
  // 回执指向实际记录：列表按案件编号定位到这条记录。
  filters.value = { [meta.fields[0]]: String(entry[meta.fields[0]] ?? '') }
  await reload()
}

function onRecoveryClosed() {
  showRecovery.value = false
  showCreate.value = false
  responseLost.value = false
  if (draft.value?.submitState === 'acked') {
    clearDraft(meta.key)
    draft.value = null
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

onMounted(async () => {
  await reload()
  const params = new URLSearchParams(location.search)
  const saved = loadDraft(meta.key)
  if (!saved) return
  if (saved.submitState === 'acked') {
    clearDraft(meta.key)
    return
  }
  if (saved.submitState === 'sent') {
    // 已发送未确认：无论整页交接过来还是刷新，都直接恢复办理。
    createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
    restoreFromDraft(saved)
    showCreate.value = true
    responseLost.value = true
    await openRecovery()
    return
  }
  if (params.get('recover') === '1') {
    // 带着未提交的草稿跨版本恢复。
    createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
    restoreFromDraft(saved)
    showCreate.value = true
  }
})
</script>
