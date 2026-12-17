<script setup>
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue'

const props = defineProps({
  darkMode: { type: Boolean, default: false },
})

const config = useRuntimeConfig()
const endpoint = config.public.apiUrl

// ─── TABS ─────────────────────────────────────────────────────────────
const activeTab = ref('sessions') // 'sessions' | 'replied' | 'resolved' | 'irrelevant' | 'archived' | 'faqs' | 'stats'
const isSessionTab = computed(() => ['sessions', 'replied', 'resolved', 'irrelevant', 'archived'].includes(activeTab.value))

// ─── STATS ────────────────────────────────────────────────────────────
const stats = ref(null)
const statsLoading = ref(false)

// Human-readable label for the active AI model shown in Stats panel
const AI_MODEL_DISPLAY = 'Gemini 1.5 Flash (google-genai)'

const fetchStats = async () => {
  statsLoading.value = true
  try {
    stats.value = await $fetch(`${endpoint}/api/lsuanimoaichat/admin/stats/`)
  } catch { stats.value = null }
  finally { statsLoading.value = false }
}

// ─── TOAST NOTIFICATIONS (v-if Toaster) ────────────────────────────────
const toast = ref({
  show: false,
  message: '',
  title: '',
  type: 'info', // 'success' | 'error' | 'warning' | 'info'
  timeoutId: null,
})

const showToast = (message, type = 'info', title = '') => {
  if (toast.value.timeoutId) clearTimeout(toast.value.timeoutId)
  const defaultTitle =
    type === 'error'
      ? 'Error'
      : type === 'success'
      ? 'Success'
      : type === 'warning'
      ? 'Warning'
      : 'Notice'

  toast.value = {
    show: true,
    message,
    title: title || defaultTitle,
    type,
    timeoutId: setTimeout(() => {
      toast.value.show = false
    }, 4000),
  }
}

const closeToast = () => {
  if (toast.value.timeoutId) clearTimeout(toast.value.timeoutId)
  toast.value.show = false
}

// ─── CONFIRM MODAL (v-if Confirm Modal, replaces browser confirm()) ────
const confirmModal = ref({
  show: false,
  title: 'Confirm Action',
  message: '',
  confirmText: 'Confirm',
  cancelText: 'Cancel',
  type: 'danger',
  resolve: null,
})

const showConfirm = (message, { title = 'Confirm Action', confirmText = 'Confirm', cancelText = 'Cancel', type = 'danger' } = {}) => {
  return new Promise((resolve) => {
    confirmModal.value = {
      show: true,
      title,
      message,
      confirmText,
      cancelText,
      type,
      resolve,
    }
  })
}

const handleConfirmOk = () => {
  if (confirmModal.value.resolve) confirmModal.value.resolve(true)
  confirmModal.value.show = false
}

const handleConfirmCancel = () => {
  if (confirmModal.value.resolve) confirmModal.value.resolve(false)
  confirmModal.value.show = false
}

// ─── SESSIONS ─────────────────────────────────────────────────────────
const sessions = ref([])
const sessionsLoading = ref(false)
const sessionsError = ref('')
const sessionSearch = ref('')
const escalatedFilter = ref('')
const sessionPage = ref(1)
const sessionPageSize = ref(500)
const sessionSortColumn = ref('')
const sessionSortDirection = ref('asc')
const sessionColumns = [
  { key: 'visitor_name', label: 'Visitor' },
  { key: 'visitor_email', label: 'Email' },
  { key: 'status', label: 'Status' },
  { key: 'message_count', label: 'Messages' },
  { key: 'last_activity', label: 'Last Activity' },
]
const sortSessionsBy = (column) => {
  if (sessionSortColumn.value === column) {
    sessionSortDirection.value = sessionSortDirection.value === 'asc' ? 'desc' : 'asc'
  } else {
    sessionSortColumn.value = column
    sessionSortDirection.value = ['message_count', 'last_activity'].includes(column) ? 'desc' : 'asc'
  }
  sessionPage.value = 1
}
const sessionSortValue = (session, column) => {
  if (column === 'visitor_name') return session.visitor_name || 'Anonymous'
  if (column === 'visitor_email') return session.visitor_email || '—'
  if (column === 'status') return sessionStatusLabel(session)
  if (column === 'message_count') return Number(session.message_count) || 0
  return Date.parse(session[column]) || 0
}

const selectedSessionIds = ref([])
const exportingSessions = ref(false)
let exportFrame = null
let exportCleanupTimer = null
let exportRequestId = 0

const clearSessionExport = () => {
  if (exportCleanupTimer) clearTimeout(exportCleanupTimer)
  exportCleanupTimer = null
  exportFrame?.remove()
  exportFrame = null
}

const exportEscape = (value) => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]))

const buildSessionExportHtml = (rows) => {
  let queryCount = 0
  const sections = rows.map((session, index) => {
    const queries = session.messages.filter(message => message.sender === 'user')
    const start = queryCount + 1
    queryCount += queries.length
    const items = queries.map(message => `<li><div class="query">${exportEscape(message.message)}</div>
      <div class="timestamp">${exportEscape(message.created_at_formatted || '')}</div></li>`).join('')
    return `<section><h2>${index + 1}. ${exportEscape(session.visitor_name || 'Anonymous')}</h2>
      <p class="meta">Session: ${exportEscape(session.session_id)}<br>
      Started: ${exportEscape(session.started_at_formatted || '')} &middot; ${queries.length} queries</p>
      ${queries.length ? `<ol start="${start}">${items}</ol>` : '<p>No visitor questions or queries in this conversation.</p>'}</section>`
  }).join('')
  const generated = new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila' })
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <title>LSU-Animo-AI-Questions-${new Date().toISOString().slice(0, 10)}</title>
    <style>
      @page { size: A4; margin: 18mm; }
      body { font: 11pt/1.6 Arial, sans-serif; color: #17251c; }
      h1 { font-size: 20pt; margin: 0; color: #166534; }
      h2 { font-size: 13pt; margin: 0 0 4pt; break-after: avoid; }
      header { border-bottom: 2pt solid #166534; padding-bottom: 12pt; margin-bottom: 18pt; }
      header p { margin: 4pt 0; }
      section { margin-bottom: 20pt; }
      .meta, .timestamp { color: #52685c; font-size: 9pt; }
      .meta { margin: 0 0 10pt; break-after: avoid; overflow-wrap: anywhere; }
      ol { margin: 0; padding-left: 24pt; }
      li { padding-left: 4pt; margin-bottom: 12pt; }
      .query { white-space: pre-wrap; overflow-wrap: anywhere; }
    </style></head><body><header><h1>LSU Animo AI</h1>
    <p>Questions and queries</p><p>${rows.length} conversations &middot; ${queryCount} queries</p>
    <p class="meta">Exported: ${exportEscape(generated)} (Asia/Manila)</p></header>${sections}</body></html>`
}

const exportSelectedSessions = async () => {
  if (!selectedSessionIds.value.length || exportingSessions.value || workflowSaving.value) return
  const ids = [...selectedSessionIds.value]
  // Retain the table's order and fetch complete histories, never truncated list previews.
  const selectedIds = new Set(ids)
  const orderedIds = filteredSessions.value.filter(session => selectedIds.has(session.id)).map(session => session.id)
  if (orderedIds.length !== ids.length) {
    showToast('Refresh the list and select the conversations to export.', 'error')
    return
  }
  exportingSessions.value = true
  const requestId = ++exportRequestId
  try {
    const rows = []
    // Limit simultaneous requests when many conversations are selected.
    for (let offset = 0; offset < orderedIds.length; offset += 5) {
      const batch = orderedIds.slice(offset, offset + 5)
      const details = await Promise.all(batch.map(async id => {
        const detail = await $fetch(`${endpoint}/api/lsuanimoaichat/admin/sessions/${id}/`)
        if (detail?.id !== id || !Array.isArray(detail.messages)) throw new Error('Incomplete conversation')
        return detail
      }))
      rows.push(...details)
    }
    if (requestId !== exportRequestId) return
    if (!rows.some(session => session.messages.some(message => message.sender === 'user'))) {
      showToast('The selected conversations have no visitor questions or queries to export.', 'warning')
      return
    }
    clearSessionExport()
    const frame = document.createElement('iframe')
    frame.title = 'Selected conversation questions PDF'
    frame.setAttribute('aria-hidden', 'true')
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0;'
    frame.onload = () => {
      // Ignore a late load if a newer export replaced this frame.
      if (exportFrame !== frame) return
      frame.onload = null
      try {
        frame.contentWindow.addEventListener('afterprint', () => {
          if (exportFrame === frame) clearSessionExport()
        }, { once: true })
        frame.contentWindow.focus()
        frame.contentWindow.print()
      } catch {
        clearSessionExport()
        showToast('Could not open the PDF dialog. Please try again.', 'error')
      }
    }
    frame.srcdoc = buildSessionExportHtml(rows)
    exportFrame = frame
    document.body.appendChild(frame)
    // Fallback cleanup for browsers that do not fire afterprint.
    exportCleanupTimer = setTimeout(clearSessionExport, 300000)
    showToast('Choose Save as PDF in the print dialog to save the selected questions.', 'info')
  } catch {
    showToast('Could not export all selected conversations. Refresh the list and try again.', 'error')
  } finally {
    exportingSessions.value = false
  }
}

const bulkDeletingSessions = ref(false)
const bulkMovingSessions = ref(false)
const bulkMoveDestination = ref('')
const bulkMoveError = ref('')
const bulkMoveDestinations = [
  { value: 'sessions', label: 'Chat Sessions' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'irrelevant', label: 'Irrelevant queries' },
  { value: 'archived', label: 'Archived' },
]
watch([selectedSessionIds, bulkMoveDestination], () => { bulkMoveError.value = '' }, { deep: true })

// Selected session detail
const detailSession = ref(null)
const detailLoading = ref(false)
const showDetail = ref(false)
const detailDialog = ref(null)
const detailMessages = ref(null)
const followingLatest = ref(true)
const detailRect = ref(null)
const detailExpanded = ref(false)
const detailInteraction = ref('')
let detailRestoreRect = null
let detailPointer = null
const detailPanelStyle = computed(() => detailRect.value ? {
  position: 'fixed', left: `${detailRect.value.left}px`, top: `${detailRect.value.top}px`,
  width: `${detailRect.value.width}px`, height: `${detailRect.value.height}px`,
} : {})
const detailViewport = () => ({
  width: window.visualViewport?.width || window.innerWidth,
  height: window.visualViewport?.height || window.innerHeight,
})
const fitDetailRect = (rect) => {
  const viewport = detailViewport()
  const maxWidth = Math.max(1, viewport.width - 16), maxHeight = Math.max(1, viewport.height - 16)
  const width = Math.min(maxWidth, Math.max(Math.min(320, maxWidth), rect.width))
  const height = Math.min(maxHeight, Math.max(Math.min(480, maxHeight), rect.height))
  return { width, height,
    left: Math.max(8, Math.min(rect.left, viewport.width - width - 8)),
    top: Math.max(8, Math.min(rect.top, viewport.height - height - 8)),
  }
}
const currentDetailRect = () => detailRect.value || detailDialog.value?.getBoundingClientRect()
const resizedDetailRect = (rect, dx, dy) => {
  const viewport = detailViewport()
  return fitDetailRect({ ...rect,
    width: Math.min(viewport.width - rect.left - 8, rect.width + dx),
    height: Math.min(viewport.height - rect.top - 8, rect.height + dy),
  })
}
const finishDetailInteraction = () => {
  if (!detailPointer) return
  const pointer = detailPointer
  detailPointer = null
  detailInteraction.value = ''
  window.removeEventListener('pointermove', onDetailPointerMove)
  window.removeEventListener('pointerup', onDetailPointerUp)
  window.removeEventListener('pointercancel', onDetailPointerUp)
  try { pointer.target.releasePointerCapture?.(pointer.id) } catch {}
  if (pointer.followLatest) scrollDetailToLatest({ behavior: 'auto' })
}
const onDetailPointerMove = (event) => {
  const pointer = detailPointer
  if (!pointer || event.pointerId !== pointer.id) return
  event.preventDefault()
  const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y
  detailRect.value = pointer.mode === 'move'
    ? fitDetailRect({ ...pointer.rect, left: pointer.rect.left + dx, top: pointer.rect.top + dy })
    : resizedDetailRect(pointer.rect, dx, dy)
  if (pointer.mode === 'resize' && pointer.followLatest) scrollDetailToLatest({ behavior: 'auto' })
}
const onDetailPointerUp = (event) => {
  if (event.pointerId === detailPointer?.id) finishDetailInteraction()
}
const beginDetailInteraction = (event, mode) => {
  if (detailExpanded.value || event.button !== 0 || event.isPrimary === false || typeof window === 'undefined') return
  const rect = currentDetailRect()
  if (!rect) return
  event.preventDefault()
  finishDetailInteraction()
  detailRect.value = fitDetailRect(rect)
  detailPointer = { mode, id: event.pointerId, x: event.clientX, y: event.clientY,
    rect: { ...detailRect.value }, target: event.currentTarget, followLatest: followingLatest.value }
  detailInteraction.value = mode
  try { event.currentTarget.setPointerCapture?.(event.pointerId) } catch {}
  window.addEventListener('pointermove', onDetailPointerMove, { passive: false })
  window.addEventListener('pointerup', onDetailPointerUp)
  window.addEventListener('pointercancel', onDetailPointerUp)
}
const startDetailMove = (event) => {
  if (event.target.closest('button, a, input, textarea, select') && !event.target.closest('[data-detail-drag-handle]')) return
  beginDetailInteraction(event, 'move')
}
const adjustDetailWithKeys = (event, mode) => {
  if (detailExpanded.value || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
  const rect = currentDetailRect()
  if (!rect) return
  event.preventDefault()
  const step = event.shiftKey ? 50 : 20
  const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
  const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
  const follow = followingLatest.value
  detailRect.value = mode === 'move' ? fitDetailRect({ ...rect, left: rect.left + dx, top: rect.top + dy }) : resizedDetailRect(rect, dx, dy)
  if (follow) scrollDetailToLatest({ behavior: 'auto' })
}
const toggleDetailExpanded = async () => {
  finishDetailInteraction()
  const follow = followingLatest.value
  if (!detailExpanded.value) {
    detailRestoreRect = detailRect.value ? { ...detailRect.value } : null
    const viewport = detailViewport()
    detailRect.value = fitDetailRect({ left: 8, top: 8, width: viewport.width - 16, height: viewport.height - 16 })
    detailExpanded.value = true
  } else {
    detailExpanded.value = false
    detailRect.value = detailRestoreRect ? fitDetailRect(detailRestoreRect) : null
    detailRestoreRect = null
  }
  if (follow) await scrollDetailToLatest({ behavior: 'auto' })
}
const onDetailViewportResize = () => {
  if (!showDetail.value) return
  finishDetailInteraction()
  if (detailExpanded.value) {
    const viewport = detailViewport()
    detailRect.value = fitDetailRect({ left: 8, top: 8, width: viewport.width - 16, height: viewport.height - 16 })
  } else if (detailRect.value) detailRect.value = fitDetailRect(detailRect.value)
  if (followingLatest.value) scrollDetailToLatest({ behavior: 'auto' })
}
let restoreDetailPage = null
const closeDetail = () => {
  showDetail.value = false
  detailRequestId++
}
const scrollDetailToLatest = async ({ behavior = 'smooth' } = {}) => {
  await nextTick()
  const container = detailMessages.value
  if (!showDetail.value || detailLoading.value || !container) return
  followingLatest.value = true
  const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (typeof container.scrollTo === 'function') {
    container.scrollTo({ top: container.scrollHeight, behavior: reducedMotion ? 'auto' : behavior })
  } else container.scrollTop = container.scrollHeight
}
const onDetailMessagesScroll = () => {
  const container = detailMessages.value
  if (container) followingLatest.value = container.scrollHeight - container.scrollTop - container.clientHeight < 80
}
const onDetailModalEntered = () => {
  if (typeof document !== 'undefined' && detailDialog.value && !detailDialog.value.contains(document.activeElement)) {
    detailDialog.value.focus({ preventScroll: true })
  }
  scrollDetailToLatest()
}
const handleDetailKeydown = (event) => {
  if (event.key === 'Escape') {
    event.preventDefault()
    closeDetail()
  } else if (event.key === 'Tab' && detailDialog.value && typeof document !== 'undefined') {
    const controls = [...detailDialog.value.querySelectorAll('button:not([disabled]), a[href], textarea:not([disabled]), [tabindex="0"]')]
      .filter(control => control.getClientRects().length)
    const first = controls[0], last = controls.at(-1)
    if (!first) {
      event.preventDefault()
      detailDialog.value.focus()
    } else if (event.shiftKey && (document.activeElement === first || document.activeElement === detailDialog.value)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === detailDialog.value)) {
      event.preventDefault()
      first.focus()
    }
  }
}
watch(showDetail, async (visible) => {
  finishDetailInteraction()
  if (visible) {
    detailRect.value = null
    detailExpanded.value = false
    detailRestoreRect = null
  }
  if (typeof document === 'undefined') return
  if (visible) {
    const body = document.body, overflow = body.style.overflow, previousFocus = document.activeElement
    body.style.overflow = 'hidden'
    restoreDetailPage = () => {
      body.style.overflow = overflow
      if (previousFocus?.isConnected) previousFocus.focus?.({ preventScroll: true })
    }
    await nextTick()
    if (showDetail.value) detailDialog.value?.focus({ preventScroll: true })
  } else {
    restoreDetailPage?.()
    restoreDetailPage = null
  }
}, { flush: 'post' })
watch(() => [showDetail.value, detailLoading.value, detailSession.value?.id,
  detailSession.value?.messages?.at(-1)?.id, detailSession.value?.messages?.length], (current, previous) => {
  if (!current[0] || current[1]) return
  const opened = !previous?.[0] || previous?.[1] || current[2] !== previous?.[2]
  const newMessages = current[3] !== previous?.[3] || current[4] !== previous?.[4]
  if (opened || (newMessages && followingLatest.value)) scrollDetailToLatest()
}, { flush: 'post' })
let detailRequestId = 0
let sessionsRequestId = 0
let sessionMutationVersion = 0

const fetchSessions = async ({ silent = false } = {}) => {
  const requestId = ++sessionsRequestId
  const mutationVersion = sessionMutationVersion
  if (!silent) {
    sessionsLoading.value = true
    sessionsError.value = ''
  }
  try {
    let url = `${endpoint}/api/lsuanimoaichat/admin/sessions/`
    const params = []
    if (escalatedFilter.value !== '') params.push(`escalated=${escalatedFilter.value}`)
    if (sessionSearch.value.trim()) params.push(`search=${encodeURIComponent(sessionSearch.value.trim())}`)
    if (params.length) url += '?' + params.join('&')
    const result = await $fetch(url)
    if (requestId === sessionsRequestId && mutationVersion === sessionMutationVersion) {
      sessions.value = result
      sessionsError.value = ''
    }
  } catch {
    if (!silent && requestId === sessionsRequestId) sessionsError.value = 'Failed to load sessions.'
  } finally {
    if (requestId === sessionsRequestId) sessionsLoading.value = false
  }
}

const workflowStatus = (session) => session.is_archived ? 'archived' : (session.is_irrelevant ? 'irrelevant' : (session.is_resolved ? 'resolved' : (session.workflow_status || 'open')))
const unresolvedSessions = computed(() => sessions.value.filter(s => !['resolved', 'irrelevant', 'archived'].includes(workflowStatus(s))))
const repliedSessions = computed(() => sessions.value.filter(s => workflowStatus(s) === 'replied'))
const resolvedSessions = computed(() => sessions.value.filter(s => workflowStatus(s) === 'resolved'))
const irrelevantSessions = computed(() => sessions.value.filter(s => workflowStatus(s) === 'irrelevant'))
const archivedSessions = computed(() => sessions.value.filter(s => workflowStatus(s) === 'archived'))
const filteredSessions = computed(() => {
  const rows = activeTab.value === 'replied' ? repliedSessions.value
    : activeTab.value === 'resolved' ? resolvedSessions.value
    : activeTab.value === 'irrelevant' ? irrelevantSessions.value
    : activeTab.value === 'archived' ? archivedSessions.value : unresolvedSessions.value
  const defaultColumn = activeTab.value === 'replied' ? 'last_support_reply_at'
    : activeTab.value === 'resolved' ? 'resolved_at'
    : activeTab.value === 'irrelevant' ? 'irrelevant_at'
    : activeTab.value === 'archived' ? 'archived_at' : 'last_activity'
  const column = sessionSortColumn.value || defaultColumn
  const direction = sessionSortColumn.value ? sessionSortDirection.value : 'desc'
  return [...rows].sort((a, b) => {
    const left = sessionSortValue(a, column)
    const right = sessionSortValue(b, column)
    const comparison = typeof left === 'string'
      ? left.localeCompare(right, undefined, { sensitivity: 'base', numeric: true })
      : left - right
    return (direction === 'asc' ? comparison : -comparison) || b.id - a.id
  })
})
const totalSessionPages = computed(() => Math.max(1, Math.ceil(filteredSessions.value.length / sessionPageSize.value)))
const paginatedSessions = computed(() => {
  const s = (sessionPage.value - 1) * sessionPageSize.value
  return filteredSessions.value.slice(s, s + sessionPageSize.value)
})
const goSessionPage = (n) => { sessionPage.value = Math.min(Math.max(1, n), totalSessionPages.value) }
watch(totalSessionPages, () => goSessionPage(sessionPage.value))
watch(filteredSessions, (visible) => {
  const visibleIds = new Set(visible.map(session => session.id))
  selectedSessionIds.value = selectedSessionIds.value.filter(id => visibleIds.has(id))
})

const openDetail = async (session) => {
  if (bulkMovingSessions.value || bulkDeletingSessions.value) return
  const requestId = ++detailRequestId
  if (detailSession.value?.id !== session.id) {
    detailSession.value = null
    adminReplyText.value = ''
    adminReplyTarget.value = null
  }
  detailLoading.value = true
  showDetail.value = true
  try {
    const detail = await $fetch(`${endpoint}/api/lsuanimoaichat/admin/sessions/${session.id}/`)
    if (requestId === detailRequestId && showDetail.value) detailSession.value = detail
  } catch {
    if (requestId === detailRequestId) detailSession.value = null
  } finally {
    if (requestId === detailRequestId) detailLoading.value = false
  }
}

const deleteSession = async (s) => {
  if (workflowSaving.value || replying.value) return
  const confirmed = await showConfirm(`Are you sure you want to delete the session for ${s.visitor_name || 'Anonymous'}?`, {
    title: 'Delete Session',
    confirmText: 'Delete',
    type: 'danger',
  })
  if (!confirmed) return
  try {
    await $fetch(`${endpoint}/api/lsuanimoaichat/admin/sessions/${s.id}/`, { method: 'DELETE' })
    sessions.value = sessions.value.filter(x => x.id !== s.id)
    if (showDetail.value && detailSession.value?.id === s.id) showDetail.value = false
    showToast('Session deleted successfully.', 'success')
  } catch {
    showToast('Failed to delete session.', 'error')
  }
}

const bulkDeleteSessions = async () => {
  if (!selectedSessionIds.value.length || workflowSaving.value || replying.value) return
  const count = selectedSessionIds.value.length
  const confirmed = await showConfirm(`Are you sure you want to delete ${count} selected session${count > 1 ? 's' : ''}?`, {
    title: 'Bulk Delete Sessions',
    confirmText: `Delete ${count}`,
    type: 'danger',
  })
  if (!confirmed) return
  bulkDeletingSessions.value = true
  try {
    await $fetch(`${endpoint}/api/lsuanimoaichat/admin/sessions/bulk-delete/`, {
      method: 'POST', body: { ids: selectedSessionIds.value },
    })
    sessions.value = sessions.value.filter(s => !selectedSessionIds.value.includes(s.id))
    selectedSessionIds.value = []
    showToast(`${count} session${count > 1 ? 's' : ''} deleted successfully.`, 'success')
  } catch {
    showToast('Bulk delete failed.', 'error')
  } finally {
    bulkDeletingSessions.value = false
  }
}

const allSessionsSelected = computed(() =>
  paginatedSessions.value.length > 0 &&
  paginatedSessions.value.every(s => selectedSessionIds.value.includes(s.id))
)
const toggleAllSessions = () => {
  if (workflowSaving.value || replying.value) return
  if (allSessionsSelected.value)
    selectedSessionIds.value = selectedSessionIds.value.filter(id => !paginatedSessions.value.map(s => s.id).includes(id))
  else
    paginatedSessions.value.forEach(s => { if (!selectedSessionIds.value.includes(s.id)) selectedSessionIds.value.push(s.id) })
}

// ─── FAQs ─────────────────────────────────────────────────────────────
const faqs = ref([])
const responseCategory = 'Animo Chat Response'
const isResponseTab = computed(() => activeTab.value === 'responses')
const isConversationalEntry = faq => ['conversational', 'communication_policy'].includes(faq.response_mode) || faq.category === responseCategory
const communicationCategories = computed(() => [...new Set(faqs.value.filter(faq => faq.response_mode === 'communication_policy').map(faq => faq.category))].sort())
const responseFaqs = computed(() => faqs.value.filter(isConversationalEntry))
const universityFaqs = computed(() => faqs.value.filter(faq => !isConversationalEntry(faq)))
const displayedFaqs = computed(() => isResponseTab.value ? responseFaqs.value : universityFaqs.value)
const faqsLoading = ref(false)
const faqsError = ref('')

const showFaqModal = ref(false)
const faqModalMode = ref('create')
const faqSaving = ref(false)
const faqSaveError = ref('')
const editingFaqId = ref(null)
const selectedFaqIds = ref([])
const bulkDeletingFaqs = ref(false)

const defaultFaqForm = () => ({
  question: '', answer: '', keywords: '', category: isResponseTab.value ? responseCategory : 'General',
  response_mode: isResponseTab.value ? 'conversational' : 'faq', is_active: true, priority: 0,
})
const faqForm = ref(defaultFaqForm())

const fetchFaqs = async () => {
  faqsLoading.value = true
  faqsError.value = ''
  try {
    faqs.value = await $fetch(`${endpoint}/api/lsuanimoaichat/faqs/admin/`)
  } catch { faqsError.value = 'Failed to load FAQs.' }
  finally { faqsLoading.value = false }
}

const openCreateFaq = () => {
  faqForm.value = defaultFaqForm()
  editingFaqId.value = null
  faqModalMode.value = 'create'
  faqSaveError.value = ''
  showFaqModal.value = true
}

const openEditFaq = (faq) => {
  faqForm.value = { ...faq }
  editingFaqId.value = faq.id
  faqModalMode.value = 'edit'
  faqSaveError.value = ''
  showFaqModal.value = true
}

const saveFaq = async () => {
  faqSaving.value = true; faqSaveError.value = ''
  try {
    if (faqModalMode.value === 'create') {
      const res = await $fetch(`${endpoint}/api/lsuanimoaichat/faqs/create/`, { method: 'POST', body: faqForm.value })
      faqs.value.unshift(res)
      showToast('FAQ created successfully!', 'success')
    } else {
      const res = await $fetch(`${endpoint}/api/lsuanimoaichat/faqs/${editingFaqId.value}/edit/`, { method: 'PUT', body: faqForm.value })
      const idx = faqs.value.findIndex(f => f.id === editingFaqId.value)
      if (idx !== -1) faqs.value[idx] = res
      showToast('FAQ updated successfully!', 'success')
    }
    showFaqModal.value = false
  } catch { faqSaveError.value = 'Failed to save FAQ.' }
  finally { faqSaving.value = false }
}

const deleteFaq = async (faq) => {
  const confirmed = await showConfirm(`Are you sure you want to delete FAQ: "${faq.question.slice(0, 60)}"?`, {
    title: 'Delete FAQ',
    confirmText: 'Delete',
    type: 'danger',
  })
  if (!confirmed) return
  try {
    await $fetch(`${endpoint}/api/lsuanimoaichat/faqs/${faq.id}/delete/`, { method: 'DELETE' })
    faqs.value = faqs.value.filter(f => f.id !== faq.id)
    selectedFaqIds.value = selectedFaqIds.value.filter(id => id !== faq.id)
    showToast('FAQ deleted successfully.', 'success')
  } catch {
    showToast('Failed to delete FAQ.', 'error')
  }
}

const bulkDeleteFaqs = async () => {
  if (!selectedFaqIds.value.length) return
  const count = selectedFaqIds.value.length
  const confirmed = await showConfirm(`Are you sure you want to delete ${count} FAQ${count > 1 ? 's' : ''}?`, {
    title: 'Delete FAQs',
    confirmText: `Delete ${count}`,
    type: 'danger',
  })
  if (!confirmed) return
  bulkDeletingFaqs.value = true
  try {
    await $fetch(`${endpoint}/api/lsuanimoaichat/faqs/bulk-delete/`, { method: 'POST', body: { ids: selectedFaqIds.value } })
    faqs.value = faqs.value.filter(f => !selectedFaqIds.value.includes(f.id))
    selectedFaqIds.value = []
    showToast(`${count} FAQ${count > 1 ? 's' : ''} deleted successfully.`, 'success')
  } catch {
    showToast('Bulk delete failed.', 'error')
  } finally {
    bulkDeletingFaqs.value = false
  }
}

const allFaqsSelected = computed(() =>
  displayedFaqs.value.length > 0 &&
  displayedFaqs.value.every(f => selectedFaqIds.value.includes(f.id))
)

const toggleAllFaqs = () => {
  if (allFaqsSelected.value) {
    selectedFaqIds.value = []
  } else {
    selectedFaqIds.value = displayedFaqs.value.map(f => f.id)
  }
}

const toggleFaqSelect = (id) => {
  const idx = selectedFaqIds.value.indexOf(id)
  if (idx > -1) {
    selectedFaqIds.value.splice(idx, 1)
  } else {
    selectedFaqIds.value.push(id)
  }
}

const toggleFaqActive = async (faq) => {
  try {
    const res = await $fetch(`${endpoint}/api/lsuanimoaichat/faqs/${faq.id}/edit/`, {
      method: 'PUT', body: { is_active: !faq.is_active },
    })
    const idx = faqs.value.findIndex(f => f.id === faq.id)
    if (idx !== -1) faqs.value[idx] = res
    showToast(`FAQ marked as ${res.is_active ? 'Active' : 'Inactive'}.`, 'success')
  } catch {
    showToast('Failed to toggle FAQ.', 'error')
  }
}

// ─── ADMIN REPLY & REAL-TIME FETCH ──────────────────────────────────
const adminReplyText = ref('')
const adminReplyTarget = ref(null)
const visitorReplyEmail = computed(() => {
  const email = String(detailSession.value?.visitor_email || '').trim()
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) ? email : ''
})
const replying = ref(false)
const resolutionSaving = ref(false)
const relevanceSaving = ref(false)
const archiveSaving = ref(false)
const workflowSaving = computed(() => resolutionSaving.value || relevanceSaving.value || archiveSaving.value || bulkMovingSessions.value || bulkDeletingSessions.value)
let adminPollTimer = null
const replyInput = ref(null)
const selectReplyMessage = async (msg) => {
  const session = detailSession.value
  if (msg.sender !== 'user' || !session || replying.value || workflowSaving.value ||
      session.is_resolved || session.is_irrelevant || session.is_archived) return
  adminReplyTarget.value = { id: msg.id, message: msg.message }
  await nextTick()
  replyInput.value?.focus()
}
const cancelMessageReply = () => {
  if (!replying.value) adminReplyTarget.value = null
}
const scrollToReplyQuestion = (id) => {
  document.getElementById(`admin-chat-message-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}
watch(showDetail, (visible) => { if (!visible) adminReplyTarget.value = null })
const suggestedReply = ref('')
const suggestionLoading = ref(false)
const suggestionError = ref('')
let suggestionController = null
let suggestionRequestId = 0
watch([suggestedReply, suggestionLoading, adminReplyTarget], () => {
  if (followingLatest.value) scrollDetailToLatest()
}, { flush: 'post' })

// Bot acknowledgements do not count as a staff response to the visitor.
const suggestionTarget = computed(() => {
  if (!showDetail.value || detailLoading.value || !isSessionTab.value || detailSession.value?.is_resolved || detailSession.value?.is_irrelevant || detailSession.value?.is_archived) return null
  const session = detailSession.value
  if (adminReplyTarget.value) return { sessionId: session.id, messageId: adminReplyTarget.value.id }
  const latest = [...(session?.messages || [])].reverse().find(msg => msg.sender === 'user' || msg.sender === 'human')
  return latest?.sender === 'user' ? { sessionId: session.id, messageId: latest.id } : null
})
const suggestionKey = computed(() => {
  const target = suggestionTarget.value
  return target ? `${target.sessionId}:${target.messageId}` : ''
})

const fetchSuggestedReply = async () => {
  const requestId = ++suggestionRequestId
  suggestionController?.abort()
  suggestionController = null
  suggestedReply.value = ''
  suggestionError.value = ''
  suggestionLoading.value = false
  const target = suggestionTarget.value
  if (!target) return
  const key = suggestionKey.value
  const controller = new AbortController()
  suggestionController = controller
  suggestionLoading.value = true
  try {
    const result = await $fetch(`${endpoint}/api/lsuanimoaichat/admin/sessions/${target.sessionId}/suggested-reply/`, {
      method: 'POST', signal: controller.signal, timeout: 30000, retry: 0,
      ...(adminReplyTarget.value ? { body: { reply_to_id: target.messageId } } : {}),
    })
    if (requestId !== suggestionRequestId || key !== suggestionKey.value) return
    if (result.for_user_message_id !== target.messageId || !result.reply?.trim()) {
      suggestionError.value = 'The conversation changed. Refresh the session to get an updated suggestion.'
      return
    }
    suggestedReply.value = result.reply.trim()
  } catch {
    if (requestId === suggestionRequestId && key === suggestionKey.value && !controller.signal.aborted) {
      suggestionError.value = 'Could not load a suggested reply. Try again or type your reply below.'
    }
  } finally {
    if (requestId === suggestionRequestId) {
      suggestionLoading.value = false
      suggestionController = null
    }
  }
}

watch(suggestionKey, fetchSuggestedReply)

const useSuggestedReply = async () => {
  if (!suggestedReply.value || !suggestionTarget.value || replying.value || workflowSaving.value) return
  if (adminReplyText.value.trim() && adminReplyText.value !== suggestedReply.value) {
    const targetKey = suggestionKey.value
    const confirmed = await showConfirm('Replace your current draft with the suggested reply?', {
      title: 'Replace Draft', confirmText: 'Use reply', type: 'info',
    })
    if (!confirmed || targetKey !== suggestionKey.value) return
  }
  adminReplyText.value = suggestedReply.value
  await nextTick()
  replyInput.value?.focus()
}

const sendAdminReply = async () => {
  const draft = adminReplyText.value
  const text = draft.trim()
  if (!text || !detailSession.value || replying.value || workflowSaving.value || detailSession.value.is_resolved || detailSession.value.is_irrelevant || detailSession.value.is_archived) return
  const sessionId = detailSession.value.id
  const replyTarget = adminReplyTarget.value
  sessionMutationVersion++
  replying.value = true
  try {
    const res = await $fetch(`${endpoint}/api/lsuanimoaichat/admin/sessions/${sessionId}/reply/`, {
      method: 'POST',
      body: { message: text, ...(replyTarget ? { reply_to_id: replyTarget.id } : {}) },
      retry: 0,
    })
    if (detailSession.value?.id === sessionId) {
      if (!detailSession.value.messages) detailSession.value.messages = []
      detailSession.value.messages.push(res)
      detailSession.value.workflow_status = 'replied'
      detailSession.value.is_resolved = false
      detailSession.value.resolved_at = null
      if (adminReplyText.value === draft) adminReplyText.value = ''
      if (adminReplyTarget.value?.id === replyTarget?.id) adminReplyTarget.value = null
      await scrollDetailToLatest()
    }
    const listed = sessions.value.find(s => s.id === sessionId)
    if (listed) Object.assign(listed, {
      workflow_status: 'replied', is_resolved: false, resolved_at: null,
      last_support_reply_at: res.created_at, last_activity: res.created_at,
      last_message: res.message, message_count: (listed.message_count || 0) + 1,
    })
    fetchSessions({ silent: true })
    fetchStats()
    if (res.email_delivery?.status === 'sent') {
      showToast(`Reply sent in chat and emailed to ${res.email_delivery.recipient}.`, 'success')
    } else if (res.email_delivery?.status === 'failed') {
      showToast('Reply saved in chat, but the email could not be sent. The visitor can still read your reply in Animo Chat.', 'warning')
    } else if (res.email_delivery?.status === 'not_provided') {
      showToast('Reply sent in chat. No valid visitor email address is available.', 'info')
    } else {
      showToast('Reply sent in chat.', 'success')
    }
  } catch {
    showToast('Failed to send reply.', 'error')
  } finally {
    replying.value = false
  }
}

const setSessionResolved = async (resolved) => {
  if (!detailSession.value || workflowSaving.value || replying.value || detailLoading.value || detailSession.value.is_irrelevant || detailSession.value.is_archived) return
  if (resolved && adminReplyText.value.trim()) {
    showToast('Send or clear your draft before marking this chat resolved.', 'warning')
    return
  }
  const sessionId = detailSession.value.id
  sessionMutationVersion++
  resolutionSaving.value = true
  try {
    const updated = await $fetch(`${endpoint}/api/lsuanimoaichat/admin/sessions/${sessionId}/resolution/`, {
      method: 'PATCH', body: { is_resolved: resolved },
    })
    if (detailSession.value?.id === sessionId) detailSession.value = updated
    const listed = sessions.value.find(s => s.id === sessionId)
    if (listed) Object.assign(listed, {
      is_resolved: updated.is_resolved, resolved_at: updated.resolved_at,
      workflow_status: updated.workflow_status, last_activity: updated.last_activity,
    })
    fetchSessions({ silent: true })
    fetchStats()
    showToast(resolved ? 'Chat marked resolved.' : 'Chat reopened.', 'success')
  } catch {
    showToast('Failed to update chat status. Please try again.', 'error')
  } finally {
    resolutionSaving.value = false
  }
}

const setSessionIrrelevant = async (irrelevant) => {
  if (!detailSession.value || workflowSaving.value || replying.value || detailLoading.value || detailSession.value.is_archived) return
  if (irrelevant && adminReplyText.value.trim()) {
    showToast('Send or clear your draft before moving this conversation.', 'warning')
    return
  }
  const sessionId = detailSession.value.id
  sessionMutationVersion++
  relevanceSaving.value = true
  try {
    const updated = await $fetch(`${endpoint}/api/lsuanimoaichat/admin/sessions/${sessionId}/relevance/`, {
      method: 'PATCH', body: { is_irrelevant: irrelevant },
    })
    if (detailSession.value?.id === sessionId) detailSession.value = updated
    const listed = sessions.value.find(s => s.id === sessionId)
    if (listed) Object.assign(listed, {
      is_irrelevant: updated.is_irrelevant, irrelevant_at: updated.irrelevant_at,
      workflow_status: updated.workflow_status, last_activity: updated.last_activity,
      is_resolved: updated.is_resolved, resolved_at: updated.resolved_at,
    })
    fetchSessions({ silent: true })
    fetchStats()
    showToast(irrelevant ? 'Moved to Irrelevant queries.' : 'Conversation restored.', 'success')
  } catch {
    showToast('Failed to update this conversation. Please try again.', 'error')
  } finally {
    relevanceSaving.value = false
  }
}

const setSessionArchived = async (archived) => {
  if (!detailSession.value || workflowSaving.value || replying.value || detailLoading.value) return
  if (archived && adminReplyText.value.trim()) {
    showToast('Send or clear your draft before archiving this conversation.', 'warning')
    return
  }
  const sessionId = detailSession.value.id
  sessionMutationVersion++
  archiveSaving.value = true
  try {
    const updated = await $fetch(`${endpoint}/api/lsuanimoaichat/admin/sessions/${sessionId}/archive/`, {
      method: 'PATCH', body: { is_archived: archived }, retry: 0,
    })
    if (detailSession.value?.id === sessionId) detailSession.value = updated
    const listed = sessions.value.find(s => s.id === sessionId)
    if (listed) Object.assign(listed, {
      is_archived: updated.is_archived, archived_at: updated.archived_at,
      workflow_status: updated.workflow_status, last_activity: updated.last_activity,
      is_resolved: updated.is_resolved, resolved_at: updated.resolved_at,
    })
    fetchSessions({ silent: true })
    fetchStats()
    showToast(archived ? 'Conversation moved to Archived.' : 'Conversation restored.', 'success')
  } catch (error) {
    showToast(error?.data?.detail || 'Failed to update the archive. Please try again.', 'error')
  } finally {
    archiveSaving.value = false
  }
}

const bulkMoveSessions = async () => {
  if (!selectedSessionIds.value.length || !bulkMoveDestination.value || workflowSaving.value || replying.value || detailLoading.value) return
  const destination = bulkMoveDestination.value
  if (!bulkMoveDestinations.some(option => option.value === destination)) return
  const ids = [...selectedSessionIds.value]
  if (ids.includes(detailSession.value?.id) && adminReplyText.value.trim()) {
    showToast('Send or clear your draft before moving this conversation.', 'warning')
    return
  }
  bulkMoveError.value = ''
  bulkMovingSessions.value = true
  sessionMutationVersion++
  try {
    const result = await $fetch(`${endpoint}/api/lsuanimoaichat/admin/sessions/bulk-move/`, {
      method: 'POST', body: { ids, destination }, retry: 0,
    })
    sessionMutationVersion++
    const updated = new Map(result.sessions.map(session => [session.id, session]))
    sessions.value = sessions.value.map(session => updated.has(session.id) ? { ...session, ...updated.get(session.id) } : session)
    if (detailSession.value && updated.has(detailSession.value.id)) {
      detailRequestId++
      detailSession.value = { ...detailSession.value, ...updated.get(detailSession.value.id) }
    }
    selectedSessionIds.value = selectedSessionIds.value.filter(id => !ids.includes(id))
    bulkMoveDestination.value = ''
    const label = bulkMoveDestinations.find(option => option.value === destination).label
    showToast(`${result.moved_count} conversation${result.moved_count === 1 ? '' : 's'} moved to ${label}.`, 'success')
    await Promise.all([fetchSessions({ silent: true }), fetchStats()])
  } catch (error) {
    bulkMoveError.value = error?.data?.detail || 'Could not confirm the move. Refresh the list before trying again.'
    showToast(bulkMoveError.value, 'error')
  } finally {
    bulkMovingSessions.value = false
  }
}

const pollAdminData = async () => {
  if (isSessionTab.value && !sessionsLoading.value && !bulkDeletingSessions.value && !workflowSaving.value) {
    await fetchSessions({ silent: true })
    if (!statsLoading.value) fetchStats()

    if (showDetail.value && detailSession.value && !detailLoading.value && !replying.value && !workflowSaving.value) {
      const sessionId = detailSession.value.id
      const mutationVersion = sessionMutationVersion
      try {
        const refreshed = await $fetch(`${endpoint}/api/lsuanimoaichat/admin/sessions/${sessionId}/`)
        const currentLastId = detailSession.value?.messages?.at(-1)?.id || 0
        const refreshedLastId = refreshed?.messages?.at(-1)?.id || 0
        if (refreshed?.messages && mutationVersion === sessionMutationVersion && showDetail.value && !detailLoading.value && !replying.value && !workflowSaving.value &&
            detailSession.value?.id === sessionId && refreshedLastId >= currentLastId) {
          detailSession.value = refreshed
        }
      } catch {}
    }
  }
}

// ─── MOUNT & CLEANUP ──────────────────────────────────────────────────
onMounted(() => {
  window.addEventListener('resize', onDetailViewportResize)
  window.visualViewport?.addEventListener('resize', onDetailViewportResize)
  fetchStats()
  fetchSessions()
  fetchFaqs()
  adminPollTimer = setInterval(pollAdminData, 4000)
})

onUnmounted(() => {
  exportRequestId++
  clearSessionExport()
  finishDetailInteraction()
  if (typeof window !== 'undefined') {
    window.removeEventListener('resize', onDetailViewportResize)
    window.visualViewport?.removeEventListener('resize', onDetailViewportResize)
  }
  restoreDetailPage?.()
  restoreDetailPage = null
  suggestionRequestId++
  suggestionController?.abort()
  if (adminPollTimer) clearInterval(adminPollTimer)
  if (toast.value.timeoutId) clearTimeout(toast.value.timeoutId)
})

watch(activeTab, (tab) => {
  sessionPage.value = 1
  selectedSessionIds.value = []
  selectedFaqIds.value = []
  showDetail.value = false
  detailRequestId++
  if (isSessionTab.value) fetchSessions()
  if (tab === 'faqs' || tab === 'responses') fetchFaqs()
  if (tab === 'stats') fetchStats()
})

// ─── HELPERS ──────────────────────────────────────────────────────────
const senderIcon = (sender) => ({ user: 'fa-user', bot: 'fa-robot', human: 'fa-headset' }[sender] || 'fa-circle')
const failedStaffAvatars = ref({})
const staffDisplayName = (msg) => msg.staff_name?.trim() || 'LSU Tech Support'
const staffInitials = (msg) => msg.staff_name?.trim()
  ? msg.staff_name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase() : 'TS'
const staffAvatarUrl = (msg) => {
  try {
    if (msg.sender !== 'human' || !msg.staff_avatar_url) return ''
    const url = new URL(msg.staff_avatar_url)
    return ['https:', 'http:'].includes(url.protocol) && !failedStaffAvatars.value[url.href] ? url.href : ''
  } catch { return '' }
}
const onStaffAvatarError = (msg) => {
  const url = staffAvatarUrl(msg)
  if (url) failedStaffAvatars.value[url] = true
}
const senderColor = (sender) => ({ user: 'clr-user', bot: 'clr-bot', human: 'clr-human' }[sender] || '')
const sessionStatusLabel = (session) => ({ archived: 'Archived', irrelevant: 'Irrelevant', resolved: 'Resolved', replied: 'Tech Support replied' }[workflowStatus(session)] ||
  (session.escalated_to_human ? 'Escalated' : 'Automated'))
const sessionStatusClass = (session) => ({ archived: 'badge-archived', irrelevant: 'badge-irrelevant', resolved: 'badge-resolved', replied: 'badge-replied' }[workflowStatus(session)] ||
  (session.escalated_to_human ? 'badge-esc' : 'badge-auto'))

const formatMessage = (message) => {
  // Escape message content before adding the supported formatting tags.
  const escaped = String(message ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

  return escaped.replace(
    /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\[([^\]\n]+)\]\((https?:\/\/[^\s<>]+)\)|(https?:\/\/[^\s<]+)/g,
    (_, code, bold, italic, label, link, bareUrl) => {
      if (code !== undefined) return `<code>${code}</code>`
      if (bold !== undefined) return `<strong>${bold}</strong>`
      if (italic !== undefined) return `<em>${italic}</em>`
      const url = link || bareUrl
      return `<a href="${url}" target="_blank" rel="noopener noreferrer" class="det-message-link">${label || url}</a>`
    },
  )
}
</script>

<template>
  <div class="ai-wrap" :class="darkMode ? 'dark-mode' : 'light-mode'">

    <!-- ─── HEADER ─────────────────────────────── -->
    <div class="ai-header">
      <div class="ai-title-area">
        <div class="ai-icon-box">
          <i class="fa fa-comments"></i>
        </div>
        <div>
          <h1 class="ai-title">LSU Animo AI</h1>
          <p class="ai-subtitle">Chat management, FAQ editor &amp; session analytics</p>
        </div>
      </div>
      <div class="ai-header-actions">
        <button v-if="isSessionTab" type="button" class="btn-primary"
          :disabled="!selectedSessionIds.length || exportingSessions || workflowSaving"
          :aria-busy="exportingSessions"
          :title="selectedSessionIds.length ? 'Export selected visitor questions and queries using Save as PDF' : 'Select conversation rows to export their questions and queries'"
          @click="exportSelectedSessions">
          <i :class="['fa', exportingSessions ? 'fa-spinner fa-spin' : 'fa-file-pdf-o']" aria-hidden="true"></i>
          {{ exportingSessions ? 'Preparing...' : 'Export PDF' }}<span v-if="selectedSessionIds.length"> ({{ selectedSessionIds.length }})</span>
        </button>
        <button class="btn-refresh" @click="fetchStats(); fetchSessions(); fetchFaqs()">
          <i class="fa fa-refresh"></i> Refresh
        </button>
      </div>
    </div>

    <!-- ─── STATS ROW ─────────────────────────── -->
    <div v-if="stats" class="ai-stats">
      <div class="ai-stat-card stat-total">
        <div class="scard-icon"><i class="fa fa-comments"></i></div>
        <div><div class="scard-num">{{ stats.total_sessions }}</div><div class="scard-label">Total Sessions</div></div>
      </div>
      <div class="ai-stat-card stat-auto">
        <div class="scard-icon"><i class="fa fa-robot"></i></div>
        <div><div class="scard-num">{{ stats.automated_sessions }}</div><div class="scard-label">Automated</div></div>
      </div>
      <div class="ai-stat-card stat-esc">
        <div class="scard-icon"><i class="fa fa-envelope"></i></div>
        <div><div class="scard-num">{{ stats.escalated_sessions }}</div><div class="scard-label">Escalated</div></div>
      </div>
      <div class="ai-stat-card stat-msg">
        <div class="scard-icon"><i class="fa fa-comment"></i></div>
        <div><div class="scard-num">{{ stats.total_messages }}</div><div class="scard-label">Messages</div></div>
      </div>
      <div class="ai-stat-card stat-faq">
        <div class="scard-icon"><i class="fa fa-question-circle"></i></div>
        <div><div class="scard-num">{{ stats.active_faqs }}</div><div class="scard-label">Active FAQs</div></div>
      </div>
      <div class="ai-stat-card stat-resolved">
        <div class="scard-icon"><i class="fa fa-check-circle"></i></div>
        <div><div class="scard-num">{{ stats.resolved_sessions ?? 0 }}</div><div class="scard-label">Resolved Chats</div></div>
      </div>
    </div>

    <!-- ─── TABS ──────────────────────────────── -->
    <div class="tab-bar">
      <button :class="['tab-btn', activeTab === 'sessions' ? 'tab-active' : '']" @click="activeTab = 'sessions'">
        <i class="fa fa-comments"></i> Chat Sessions
        <span class="tab-badge">{{ unresolvedSessions.length }}</span>
      </button>
      <button :class="['tab-btn', activeTab === 'faqs' ? 'tab-active' : '']" @click="activeTab = 'faqs'">
        <i class="fa fa-question-circle"></i> FAQ Manager
        <span class="tab-badge">{{ universityFaqs.length }}</span>
      </button>
      <button :class="['tab-btn', activeTab === 'responses' ? 'tab-active' : '']" @click="activeTab = 'responses'">
        <i class="fa fa-comment-dots"></i> Animo Chat Response
        <span class="tab-badge">{{ responseFaqs.length }}</span>
      </button>
      <button :class="['tab-btn', activeTab === 'replied' ? 'tab-active' : '']" @click="activeTab = 'replied'">
        <i class="fa fa-headset"></i> Newly replied by Tech Support
        <span class="tab-badge">{{ repliedSessions.length }}</span>
      </button>
      <button :class="['tab-btn', activeTab === 'resolved' ? 'tab-active' : '']" @click="activeTab = 'resolved'">
        <i class="fa fa-check-circle"></i> Resolved
        <span class="tab-badge">{{ resolvedSessions.length }}</span>
      </button>
      <button :class="['tab-btn', activeTab === 'irrelevant' ? 'tab-active' : '']" @click="activeTab = 'irrelevant'">
        <i class="fa fa-ban"></i> Irrelevant queries
        <span class="tab-badge">{{ irrelevantSessions.length }}</span>
      </button>
      <button :class="['tab-btn', activeTab === 'archived' ? 'tab-active' : '']" @click="activeTab = 'archived'">
        <i class="fa fa-archive"></i> Archived
        <span class="tab-badge">{{ archivedSessions.length }}</span>
      </button>
    </div>

    <!-- ════════════════════════════════════════ -->
    <!-- TAB: CHAT SESSIONS                      -->
    <!-- ════════════════════════════════════════ -->
    <div v-if="isSessionTab" class="tab-content">
      <p v-if="activeTab === 'archived'" class="archive-tab-note">Archived conversations. History is preserved; restore a conversation to reply.</p>

      <!-- Toolbar -->
      <div class="toolbar">
        <div class="search-wrap">
          <i class="fa fa-search search-ico"></i>
          <input v-model="sessionSearch" class="ai-input" placeholder="Search by name, email, session ID…" @input="sessionPage=1; fetchSessions()" />
        </div>
        <select v-model="escalatedFilter" class="ai-select" @change="sessionPage=1; fetchSessions()">
          <option value="">All sessions</option>
          <option value="1">Escalated only</option>
          <option value="0">Not escalated</option>
        </select>
        <div v-if="selectedSessionIds.length || bulkMovingSessions" class="bulk-move-controls" role="group" aria-label="Move selected conversations" :aria-busy="bulkMovingSessions">
          <span class="bulk-selection-count">{{ selectedSessionIds.length }} selected</span>
          <select v-model="bulkMoveDestination" class="ai-select" aria-label="Destination tab" :disabled="workflowSaving || replying">
            <option disabled value="">Move to...</option>
            <option v-for="option in bulkMoveDestinations" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
          <button type="button" class="btn-primary" :disabled="!bulkMoveDestination || workflowSaving || replying || detailLoading" @click="bulkMoveSessions">
            <i :class="['fa', bulkMovingSessions ? 'fa-spinner fa-spin' : 'fa-arrow-right']" aria-hidden="true"></i>
            {{ bulkMovingSessions ? 'Moving...' : 'Move selected' }}
          </button>
        </div>
        <button v-if="selectedSessionIds.length" class="btn-danger" :disabled="workflowSaving || replying" @click="bulkDeleteSessions">
          <i class="fa fa-trash"></i> Delete {{ selectedSessionIds.length }}
        </button>
      </div>
      <p v-if="bulkMoveError" class="bulk-move-error" role="alert">{{ bulkMoveError }}</p>

      <!-- Loading / Error -->
      <div v-if="sessionsLoading" class="ai-loading"><div class="spinner"></div> Loading sessions…</div>
      <div v-else-if="sessionsError" class="ai-error">{{ sessionsError }}</div>

      <!-- Table + Detail layout -->
      <div v-else class="sessions-layout">
        <!-- Session list -->
        <div class="session-list-wrap">
          <table class="ai-table">
            <thead>
              <tr>
                <th><input type="checkbox" :checked="allSessionsSelected" :disabled="workflowSaving || replying" aria-label="Select all conversations on this page" @change="toggleAllSessions" /></th>
                <th>#</th>
                <th v-for="column in sessionColumns" :key="column.key" :aria-sort="sessionSortColumn === column.key ? (sessionSortDirection === 'asc' ? 'ascending' : 'descending') : 'none'">
                  <button type="button" class="column-sort" @click="sortSessionsBy(column.key)">
                    {{ column.label }}
                    <i :class="['fa', sessionSortColumn === column.key ? (sessionSortDirection === 'asc' ? 'fa-sort-asc' : 'fa-sort-desc') : 'fa-sort']" aria-hidden="true"></i>
                  </button>
                </th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="paginatedSessions.length === 0">
                <td colspan="8" class="empty-row"><i class="fa fa-inbox"></i> No sessions found.</td>
              </tr>
              <tr
                v-for="(s, idx) in paginatedSessions"
                :key="s.id"
                :class="[{ 'row-selected': selectedSessionIds.includes(s.id) }, { 'row-active': detailSession?.id === s.id }]"
                @click="openDetail(s)"
                style="cursor:pointer"
              >
                <td @click.stop><input type="checkbox" :checked="selectedSessionIds.includes(s.id)" :disabled="workflowSaving || replying" :aria-label="`Select conversation for ${s.visitor_name || 'Anonymous'}`" @change="selectedSessionIds.includes(s.id) ? selectedSessionIds.splice(selectedSessionIds.indexOf(s.id),1) : selectedSessionIds.push(s.id)" /></td>
                <td class="td-num">{{ (sessionPage-1)*sessionPageSize+idx+1 }}</td>
                <td class="td-bold">{{ s.visitor_name || 'Anonymous' }}</td>
                <td class="td-muted">{{ s.visitor_email || '—' }}</td>
                <td>
                  <span :class="['status-badge', sessionStatusClass(s)]">
                    {{ sessionStatusLabel(s) }}
                  </span>
                </td>
                <td class="td-center">{{ s.message_count }}</td>
                <td class="td-muted td-date">{{ s.last_activity_formatted }}</td>
                <td @click.stop class="td-actions">
                  <button class="action-btn view-btn" title="View" :disabled="bulkMovingSessions || bulkDeletingSessions" @click="openDetail(s)"><i class="fa fa-eye"></i></button>
                  <button class="action-btn del-btn" title="Delete" :disabled="workflowSaving || replying" @click="deleteSession(s)"><i class="fa fa-trash"></i></button>
                </td>
              </tr>
            </tbody>
          </table>

          <!-- Pagination -->
          <div class="ai-pagination">
            <span class="page-info">{{ filteredSessions.length }} session{{ filteredSessions.length !== 1 ? 's' : '' }}</span>
            <div class="page-btns">
              <button class="page-btn" :disabled="sessionPage===1" @click="goSessionPage(1)"><i class="fa fa-angle-double-left"></i></button>
              <button class="page-btn" :disabled="sessionPage===1" @click="goSessionPage(sessionPage-1)"><i class="fa fa-angle-left"></i></button>
              <span class="page-cur">{{ sessionPage }} / {{ totalSessionPages }}</span>
              <button class="page-btn" :disabled="sessionPage===totalSessionPages" @click="goSessionPage(sessionPage+1)"><i class="fa fa-angle-right"></i></button>
              <button class="page-btn" :disabled="sessionPage===totalSessionPages" @click="goSessionPage(totalSessionPages)"><i class="fa fa-angle-double-right"></i></button>
            </div>
          </div>
        </div>

        <!-- Centered conversation modal -->
        <teleport to="body">
        <transition name="conversation-modal" @after-enter="onDetailModalEntered">
          <div v-if="showDetail" class="conversation-overlay" :class="{ 'dark-mode': darkMode }" @click.self="closeDetail" @keydown="handleDetailKeydown">
          <section ref="detailDialog" class="session-detail" :class="{ 'detail-expanded': detailExpanded, 'detail-positioned': detailRect, 'detail-interacting': detailInteraction, 'detail-compact': detailRect?.width < 640 }" :style="detailPanelStyle" role="dialog" aria-modal="true" aria-labelledby="conversation-dialog-title" tabindex="-1">
            <div class="detail-header" @pointerdown="startDetailMove">
              <div class="detail-visitor">
                <button type="button" class="detail-move-grip" data-detail-drag-handle aria-label="Move conversation" title="Drag to move; use arrow keys when focused" :disabled="detailExpanded" @keydown="adjustDetailWithKeys($event, 'move')"><span aria-hidden="true">⠿</span></button>
                <div class="detail-avatar"><i class="fa fa-user"></i></div>
                <div class="detail-identity">
                  <div class="detail-eyebrow">SUPPORT CONVERSATION</div>
                  <div id="conversation-dialog-title" class="detail-name">{{ detailSession?.visitor_name || 'Anonymous' }}</div>
                  <a v-if="visitorReplyEmail" class="detail-email" :href="`mailto:${visitorReplyEmail}`">{{ visitorReplyEmail }}</a>
                  <span v-else class="detail-email">No valid email address</span>
                </div>
              </div>
              <div class="detail-header-actions">
                <button type="button" class="detail-resolve" :title="detailExpanded ? 'Restore conversation size' : 'Expand conversation'" :aria-label="detailExpanded ? 'Restore conversation size' : 'Expand conversation'" :aria-pressed="detailExpanded" @click="toggleDetailExpanded">
                  <i :class="['fa', detailExpanded ? 'fa-compress' : 'fa-expand']" aria-hidden="true"></i> {{ detailExpanded ? 'Restore' : 'Expand' }}
                </button>
                <button type="button" class="detail-resolve" title="Scroll to latest message" :disabled="!detailSession?.messages?.length || detailLoading" @click="scrollDetailToLatest">
                  <i class="fa fa-arrow-down" aria-hidden="true"></i> Latest
                </button>
                <button v-if="detailSession && !detailLoading" type="button" class="detail-resolve" :disabled="workflowSaving || replying" @click="setSessionArchived(!detailSession.is_archived)">
                  <i :class="['fa', archiveSaving ? 'fa-spinner fa-spin' : (detailSession.is_archived ? 'fa-undo' : 'fa-archive')]"></i>
                  {{ detailSession.is_archived ? 'Restore conversation' : 'Archive' }}
                </button>
                <button v-if="detailSession && !detailLoading && !detailSession.is_archived" type="button" class="detail-resolve detail-relevance" :disabled="workflowSaving || replying" @click="setSessionIrrelevant(!detailSession.is_irrelevant)">
                  <i :class="['fa', relevanceSaving ? 'fa-spinner fa-spin' : (detailSession.is_irrelevant ? 'fa-undo' : 'fa-ban')]"></i>
                  {{ detailSession.is_irrelevant ? 'Restore conversation' : 'Move to irrelevant' }}
                </button>
                <button v-if="detailSession && !detailLoading && !detailSession.is_irrelevant && !detailSession.is_archived" type="button" class="detail-resolve" :disabled="workflowSaving || replying" @click="setSessionResolved(!detailSession.is_resolved)">
                  <i :class="['fa', resolutionSaving ? 'fa-spinner fa-spin' : (detailSession.is_resolved ? 'fa-undo' : 'fa-check')]"></i>
                  {{ detailSession.is_resolved ? 'Reopen chat' : 'Mark resolved' }}
                </button>
                <button type="button" class="detail-close" title="Close conversation" aria-label="Close conversation" @click="closeDetail"><i class="fa fa-times" aria-hidden="true"></i></button>
              </div>
            </div>

            <div v-if="detailLoading" class="ai-loading"><div class="spinner"></div></div>

            <div v-else-if="detailSession" ref="detailMessages" class="detail-messages" role="log" aria-label="Conversation messages" tabindex="0" @scroll.passive="onDetailMessagesScroll">
              <div v-if="detailSession.is_archived" class="archived-banner">
                <i class="fa fa-archive"></i> This conversation is archived. Restore it before replying.
              </div>
              <div v-else-if="detailSession.is_irrelevant" class="irrelevant-banner">
                <i class="fa fa-ban"></i> This conversation is in Irrelevant queries. Restore it to reply or change its status.
              </div>
              <div v-else-if="detailSession.is_resolved" class="resolved-banner">
                <i class="fa fa-check-circle"></i> This chat is resolved. Reopen it to reply.
              </div>
              <div v-if="detailSession.escalated_to_human" class="esc-banner">
                <i class="fa fa-envelope"></i>
                This conversation has been referred to the support team.
              </div>

              <div
                v-for="msg in detailSession.messages"
                :key="msg.id"
                :id="`admin-chat-message-${msg.id}`"
                :class="['det-msg', `det-${msg.sender}`]"
              >
                <button v-if="msg.sender === 'user' && !detailSession.is_resolved && !detailSession.is_irrelevant && !detailSession.is_archived"
                  type="button" class="det-reply-action" title="Reply to this question" aria-label="Reply to this question"
                  :disabled="replying || workflowSaving" @click="selectReplyMessage(msg)">
                  <i class="fa fa-reply" aria-hidden="true"></i>
                </button>
                <div class="det-msg-meta">
                  <template v-if="msg.sender === 'human'">
                    <img v-if="staffAvatarUrl(msg)" :src="staffAvatarUrl(msg)" :alt="`${staffDisplayName(msg)} profile photo`" class="det-staff-avatar" referrerpolicy="no-referrer" @error="onStaffAvatarError(msg)">
                    <span v-else class="det-staff-avatar det-staff-initials" :aria-label="staffDisplayName(msg)">{{ staffInitials(msg) }}</span>
                  </template>
                  <i v-else :class="['fa', senderIcon(msg.sender)]"></i>
                  <div class="det-sender-identity">
                    <span :class="senderColor(msg.sender)">{{ msg.sender === 'human' ? staffDisplayName(msg) : ({ user: 'Visitor', bot: 'Animo Chat AI' }[msg.sender] || 'Participant') }}</span>
                    <span v-if="msg.sender === 'human' && msg.staff_name" class="det-staff-role">LSU Tech Support</span>
                  </div>
                  <span class="det-msg-kind">{{ { user: 'Question', bot: 'AI response', human: 'Support reply' }[msg.sender] || 'Message' }}</span>
                </div>
                <button v-if="msg.reply_to" type="button" class="det-reply-quote" title="View original question" @click="scrollToReplyQuestion(msg.reply_to.id)">
                  <strong>Reply to Visitor</strong>
                  <span>{{ msg.reply_to.message }}</span>
                </button>
                <div class="det-msg-body" v-html="formatMessage(msg.message)"></div>
                <div v-if="msg.faq_matched" class="det-faq-tag">
                  <i class="fa fa-tag"></i> {{ ['conversation', 'conversation_fallback', 'communication_policy'].includes(msg.source) ? 'Reference information used' : 'FAQ matched' }}
                </div>
                <div v-if="msg.sender === 'bot' && msg.communication_level" class="det-faq-tag">
                  {{ { 1: 'Gentle reminder', 2: 'Firm reminder', 3: 'Final courtesy reminder', 4: 'Safety guidance' }[msg.communication_level] }}
                </div>
                <div class="det-time">{{ msg.created_at_formatted }}</div>
              </div>
            </div>
            <div v-else class="ai-error" role="alert">Could not load this conversation. Close it and try again.</div>

            <!-- Live Human Staff Reply -->
            <div v-if="suggestionTarget" class="suggested-reply" :aria-busy="suggestionLoading" aria-live="polite">
              <div class="suggested-reply-header">
                <span><i class="fa fa-lightbulb"></i> Suggested reply</span>
                <button type="button" class="suggestion-refresh" :disabled="suggestionLoading || replying" @click="fetchSuggestedReply">
                  <i :class="['fa', suggestionLoading ? 'fa-spinner fa-spin' : 'fa-refresh']"></i>
                  {{ suggestionLoading ? 'Preparing...' : 'Try again' }}
                </button>
              </div>
              <p v-if="suggestionLoading" class="suggestion-hint">Preparing a reply for this conversation...</p>
              <p v-else-if="suggestionError" class="suggestion-error" role="alert">{{ suggestionError }}</p>
              <template v-else-if="suggestedReply">
                <div class="suggestion-text det-msg-body" v-html="formatMessage(suggestedReply)"></div>
                <div class="suggestion-footer">
                  <span class="suggestion-hint">Review and edit before sending.</span>
                  <button type="button" class="btn-primary suggestion-use" :disabled="replying || workflowSaving" @click="useSuggestedReply">Use reply</button>
                </div>
              </template>
            </div>
            <div v-if="detailSession && !detailLoading && !detailSession.is_resolved && !detailSession.is_irrelevant && !detailSession.is_archived" class="detail-composer">
              <div v-if="adminReplyTarget" class="reply-target-preview" aria-live="polite">
                <div><strong><i class="fa fa-reply" aria-hidden="true"></i> Replying to Visitor</strong><p>{{ adminReplyTarget.message }}</p></div>
                <button type="button" aria-label="Cancel reply to this question" title="Cancel reply" :disabled="replying" @click="cancelMessageReply"><i class="fa fa-times" aria-hidden="true"></i></button>
              </div>
              <div class="reply-delivery-note" aria-live="polite">
                <i :class="['fa', visitorReplyEmail ? 'fa-envelope' : 'fa-comment']" aria-hidden="true"></i>
                <span v-if="visitorReplyEmail">Reply in chat and email <strong>{{ visitorReplyEmail }}</strong></span>
                <span v-else>Reply in chat &middot; no valid visitor email available</span>
              </div>
              <div class="detail-reply-bar">
              <textarea
                ref="replyInput"
                v-model="adminReplyText"
                rows="2"
                class="detail-reply-input"
                placeholder="Write a reply to the visitor..."
                :disabled="replying || workflowSaving"
                aria-label="Reply as LSU Animo Chat AI"
                @keydown.enter.exact.prevent="sendAdminReply"
              />
              <button
                class="btn-primary"
                style="padding: 7px 13px; font-size: 12px;"
                :disabled="!adminReplyText.trim() || replying || workflowSaving"
                @click="sendAdminReply"
              >
                <i v-if="replying" class="fa fa-spinner fa-spin"></i>
                <i v-else class="fa fa-paper-plane"></i> {{ replying ? 'Sending...' : 'Send reply' }}
              </button>
              </div>
            </div>
            <button v-if="!detailExpanded" type="button" class="detail-resize-grip" aria-label="Resize conversation" title="Drag to resize; use arrow keys when focused" @pointerdown.stop="beginDetailInteraction($event, 'resize')" @keydown="adjustDetailWithKeys($event, 'resize')"></button>
          </section>
          </div>
        </transition>
        </teleport>
      </div>
    </div>

    <!-- ════════════════════════════════════════ -->
    <!-- TAB: FAQ MANAGER                        -->
    <!-- ════════════════════════════════════════ -->
    <div v-if="activeTab === 'faqs' || isResponseTab" class="tab-content">
      <p v-if="isResponseTab" class="response-tab-note">Manage greetings and everyday conversation replies. Add alternate phrases as comma-separated keywords. Changes apply to the next message.</p>

      <!-- Toolbar -->
      <div class="toolbar">
        <div style="flex:1"></div>
        <button v-if="selectedFaqIds.length" class="btn-danger" :disabled="bulkDeletingFaqs" @click="bulkDeleteFaqs">
          <i class="fa fa-trash"></i> Delete {{ selectedFaqIds.length }}
        </button>
        <button class="btn-primary" @click="openCreateFaq">
          <i class="fa fa-plus"></i> {{ isResponseTab ? 'Add response' : 'Add FAQ' }}
        </button>
      </div>

      <div v-if="faqsLoading" class="ai-loading"><div class="spinner"></div> Loading FAQs…</div>
      <div v-else-if="faqsError" class="ai-error">{{ faqsError }}</div>

      <div v-else class="ai-table-wrap">
        <table class="ai-table">
          <thead>
            <tr>
              <th><input type="checkbox" :checked="allFaqsSelected" :indeterminate="selectedFaqIds.length > 0 && !allFaqsSelected" @change="toggleAllFaqs" /></th>
              <th>#</th>
              <th>{{ isResponseTab ? 'Phrase / Greeting' : 'Question' }}</th>
              <th v-if="isResponseTab">Reply</th>
              <th>Category</th>
              <th>Keywords</th>
              <th>Priority</th>
              <th>Active</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="displayedFaqs.length === 0">
              <td :colspan="isResponseTab ? 9 : 8" class="empty-row"><i class="fa fa-question-circle"></i> {{ isResponseTab ? 'No common responses yet. Add a greeting or reply.' : 'No FAQs yet. Add one to train the chatbot!' }}</td>
            </tr>
            <tr v-for="(faq, idx) in displayedFaqs" :key="faq.id" :class="{ 'row-selected': selectedFaqIds.includes(faq.id) }">
              <td><input type="checkbox" :checked="selectedFaqIds.includes(faq.id)" @change="toggleFaqSelect(faq.id)" /></td>
              <td class="td-num">{{ idx + 1 }}</td>
              <td class="td-bold faq-q">{{ faq.question }}</td>
              <td v-if="isResponseTab" class="response-preview">{{ faq.answer }}</td>
              <td><span class="cat-badge">{{ faq.category }}</span></td>
              <td class="td-muted faq-kw">{{ faq.keywords || '—' }}</td>
              <td class="td-center">{{ faq.priority }}</td>
              <td class="td-center">
                <button :class="['toggle-btn', faq.is_active ? 'toggle-on' : 'toggle-off']" @click="toggleFaqActive(faq)">
                  {{ faq.is_active ? '✓ On' : '○ Off' }}
                </button>
              </td>
              <td class="td-actions">
                <button class="action-btn edit-btn" @click="openEditFaq(faq)"><i class="fa fa-pencil"></i></button>
                <button class="action-btn del-btn" @click="deleteFaq(faq)"><i class="fa fa-trash"></i></button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- ─── FAQ MODAL ─────────────────────────── -->
    <teleport to="body">
      <transition name="modal-fade">
        <div v-if="showFaqModal" class="modal-overlay" @click.self="showFaqModal=false">
          <div class="modal-box" :class="darkMode ? 'modal-dark' : 'modal-light'">
            <div class="modal-header">
              <div class="modal-title-area">
                <i :class="['fa', faqModalMode==='create' ? 'fa-plus-circle' : 'fa-pencil']"></i>
                {{ isResponseTab ? (faqModalMode === 'create' ? 'Add Animo Chat Response' : 'Edit Animo Chat Response') : (faqModalMode === 'create' ? 'Add New FAQ' : 'Edit FAQ') }}
              </div>
              <button class="modal-close" @click="showFaqModal=false"><i class="fa fa-times"></i></button>
            </div>
            <div class="modal-body">
              <div v-if="faqSaveError" class="form-error">{{ faqSaveError }}</div>
              <div class="faq-form">
                <div class="ff-group ff-full">
                  <label>Question / Trigger Phrase <span class="req">*</span></label>
                  <textarea v-model="faqForm.question" class="ff-input" rows="3" placeholder="e.g. Who is the university president?"></textarea>
                </div>
                <div class="ff-group ff-full">
                  <label>{{ faqForm.response_mode !== 'faq' ? 'Reference information' : 'Answer' }} <span class="req">*</span></label>
                  <textarea v-model="faqForm.answer" class="ff-input" rows="5" :placeholder="faqForm.response_mode !== 'faq' ? 'Reference information or response guidance the assistant can use…' : 'The bot\'s response…'"></textarea>
                  <span v-if="faqForm.response_mode === 'conversational'" class="ff-hint">The assistant writes each reply using this information and the visitor's question.</span>
                  <span v-if="faqForm.response_mode === 'communication_policy'" class="ff-hint">Guides respectful replies after the assistant considers the message's meaning and context.</span>
                </div>
                <div class="ff-group ff-full">
                  <label>Reply style</label>
                  <select v-model="faqForm.response_mode" class="ff-input">
                    <option value="conversational">Conversational — write a reply for each question</option>
                    <option value="faq">Use the saved answer</option>
                    <option value="communication_policy">Professional communication guidance</option>
                  </select>
                </div>
                <div class="ff-group ff-full">
                  <label>Keywords</label>
                  <input v-model="faqForm.keywords" class="ff-input" placeholder="president, university president, president of LSU (comma-separated)" />
                  <span class="ff-hint">Related names, titles and phrases, separated by commas.</span>
                </div>
                <div class="ff-group">
                  <label>Category</label>
                  <select v-model="faqForm.category" class="ff-input">
                    <option>Animo Chat Response</option>
                    <option>University Administrators</option>
                    <option>IT Services</option>
                    <option v-for="category in communicationCategories" :key="category">{{ category }}</option>
                    <option>General</option>
                    <option>Admissions</option>
                    <option>Enrollment</option>
                    <option>Tuition & Fees</option>
                    <option>Scholarships</option>
                    <option>Academic Calendar</option>
                    <option>Campus Services</option>
                    <option>Contact</option>
                    <option>Other</option>
                  </select>
                </div>
                <div class="ff-group">
                  <label>Priority</label>
                  <input v-model.number="faqForm.priority" type="number" class="ff-input" min="0" max="100" />
                  <span class="ff-hint">Higher = matched first (0–100)</span>
                </div>
                <div class="ff-group">
                  <label class="ff-check-label">
                    <input type="checkbox" v-model="faqForm.is_active" />
                    Active (visible to chatbot)
                  </label>
                </div>
              </div>
            </div>
            <div class="modal-footer">
              <button class="btn-ghost" @click="showFaqModal=false">Cancel</button>
              <button class="btn-primary" :disabled="faqSaving" @click="saveFaq">
                <span v-if="faqSaving"><i class="fa fa-spinner fa-spin"></i> Saving…</span>
                <span v-else><i class="fa fa-save"></i> {{ isResponseTab ? 'Save response' : 'Save FAQ' }}</span>
              </button>
            </div>
          </div>
        </div>
      </transition>
    </teleport>

    <!-- ─── TOASTER (v-if) ────────────────────── -->
    <teleport to="body">
      <transition name="toast-slide">
        <div v-if="toast.show" class="ai-toaster-container">
          <div class="ai-toast" :class="[`toast-${toast.type}`, darkMode ? 'toast-dark' : 'toast-light']">
            <div class="toast-icon">
              <i v-if="toast.type === 'success'" class="fa fa-check-circle"></i>
              <i v-else-if="toast.type === 'error'" class="fa fa-exclamation-circle"></i>
              <i v-else-if="toast.type === 'warning'" class="fa fa-exclamation-triangle"></i>
              <i v-else class="fa fa-info-circle"></i>
            </div>
            <div class="toast-content">
              <div class="toast-title">{{ toast.title }}</div>
              <div class="toast-message">{{ toast.message }}</div>
            </div>
            <button class="toast-close" @click="closeToast" title="Dismiss">
              <i class="fa fa-times"></i>
            </button>
          </div>
        </div>
      </transition>
    </teleport>

    <!-- ─── CONFIRM MODAL (v-if) ───────────────── -->
    <teleport to="body">
      <transition name="modal-fade">
        <div v-if="confirmModal.show" class="modal-overlay" @click.self="handleConfirmCancel">
          <div class="modal-box confirm-box" :class="darkMode ? 'modal-dark' : 'modal-light'">
            <div class="confirm-content">
              <div class="confirm-icon" :class="`icon-${confirmModal.type}`">
                <i v-if="confirmModal.type === 'danger'" class="fa fa-trash"></i>
                <i v-else-if="confirmModal.type === 'warning'" class="fa fa-exclamation-triangle"></i>
                <i v-else class="fa fa-question-circle"></i>
              </div>
              <div class="confirm-text">
                <h3 class="confirm-title">{{ confirmModal.title }}</h3>
                <p class="confirm-desc">{{ confirmModal.message }}</p>
              </div>
            </div>
            <div class="modal-footer confirm-footer">
              <button class="btn-ghost" @click="handleConfirmCancel">
                {{ confirmModal.cancelText }}
              </button>
              <button
                :class="confirmModal.type === 'danger' ? 'btn-danger' : 'btn-primary'"
                @click="handleConfirmOk"
              >
                {{ confirmModal.confirmText }}
              </button>
            </div>
          </div>
        </div>
      </transition>
    </teleport>
  </div>
</template>

<style scoped>
/* ─── BASE ───────────────────────────────────── */
.ai-wrap { padding: 24px; min-height: 100vh; font-family: 'Inter', system-ui, sans-serif; }
.light-mode { background: #f8fafc; color: #1e293b; }
.dark-mode  { background: #0f172a; color: #e2e8f0; }

/* ─── HEADER ─────────────────────────────────── */
.ai-header { display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-bottom:18px; }
.ai-title-area { display:flex;align-items:center;gap:14px; }
.ai-icon-box { width:48px;height:48px;border-radius:14px;background:linear-gradient(135deg,#166534,#16a34a);display:flex;align-items:center;justify-content:center;color:#fff;font-size:20px;box-shadow:0 4px 14px rgba(22,163,74,.35); }
.ai-title { font-size:22px;font-weight:700;margin:0;line-height:1.2; }
.ai-subtitle { font-size:12px;color:#64748b;margin:2px 0 0; }
.dark-mode .ai-subtitle { color:#94a3b8; }
.ai-header-actions { display:flex;gap:8px; }

/* ─── STATS ──────────────────────────────────── */
.ai-stats { display:flex;flex-wrap:wrap;gap:10px;margin-bottom:20px; }
.ai-stat-card { display:flex;align-items:center;gap:12px;padding:14px 18px;border-radius:14px;background:#fff;border:1.5px solid #e2e8f0;box-shadow:0 2px 8px rgba(0,0,0,.05);flex:1;min-width:130px; }
.dark-mode .ai-stat-card { background:#1e293b;border-color:#334155; }
.scard-icon { width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:18px;color:#fff;flex-shrink:0; }
.stat-total .scard-icon { background:linear-gradient(135deg,#166534,#16a34a); }
.stat-auto  .scard-icon { background:linear-gradient(135deg,#1d4ed8,#3b82f6); }
.stat-esc   .scard-icon { background:linear-gradient(135deg,#b45309,#f59e0b); }
.stat-msg   .scard-icon { background:linear-gradient(135deg,#6d28d9,#8b5cf6); }
.stat-faq   .scard-icon { background:linear-gradient(135deg,#0f766e,#14b8a6); }
.stat-resolved .scard-icon { background:linear-gradient(135deg,#166534,#22c55e); }
.scard-num  { font-size:22px;font-weight:800;line-height:1; }
.scard-label { font-size:11px;color:#64748b;margin-top:2px;font-weight:500; }
.dark-mode .scard-label { color:#94a3b8; }

/* ─── TABS ───────────────────────────────────── */
.tab-bar { display:flex;flex-wrap:wrap;gap:6px;margin-bottom:18px;border-bottom:2px solid #e2e8f0; }
.dark-mode .tab-bar { border-color:#334155; }
.tab-btn { display:flex;align-items:center;gap:7px;padding:10px 18px;border:none;background:transparent;cursor:pointer;font-size:13px;font-weight:600;color:#64748b;border-bottom:3px solid transparent;margin-bottom:-2px;transition:color .2s,border-color .2s; }
.tab-btn:hover { color:#16a34a; }
.tab-active { color:#16a34a !important;border-bottom-color:#16a34a !important; }
.dark-mode .tab-btn { color:#94a3b8; }
.tab-badge { padding:2px 8px;border-radius:100px;background:#e2e8f0;color:#64748b;font-size:11px;font-weight:700; }
.dark-mode .tab-badge { background:#334155;color:#94a3b8; }
.tab-content { padding-top:4px; }

/* ─── TOOLBAR ────────────────────────────────── */
.toolbar { display:flex;flex-wrap:wrap;gap:10px;margin-bottom:14px; }
.bulk-move-controls { display:flex;align-items:center;flex-wrap:wrap;gap:8px; }
.bulk-selection-count { font-size:12px;font-weight:600;color:#52685c;white-space:nowrap; }
.bulk-move-error { margin:0 0 14px;padding:12px 14px;border:1px solid #fecaca;border-radius:8px;background:#fef2f2;color:#991b1b;font-size:13px;line-height:1.6; }
.dark-mode .bulk-selection-count { color:#b7cabb; }
.dark-mode .bulk-move-error { background:#401f24;border-color:#7f3540;color:#fecaca; }
.search-wrap { position:relative;flex:1;min-width:200px; }
.search-ico { position:absolute;left:12px;top:50%;transform:translateY(-50%);color:#94a3b8;font-size:13px; }
.ai-input { width:100%;padding:9px 12px 9px 34px;border:1.5px solid #e2e8f0;border-radius:10px;font-size:13px;background:#fff;outline:none;transition:border-color .2s;box-sizing:border-box; }
.ai-input:focus { border-color:#16a34a; }
.dark-mode .ai-input { background:#1e293b;border-color:#334155;color:#e2e8f0; }
.ai-select { padding:9px 12px;border:1.5px solid #e2e8f0;border-radius:10px;font-size:13px;background:#fff;outline:none; }
.dark-mode .ai-select { background:#1e293b;border-color:#334155;color:#e2e8f0; }

/* ─── BUTTONS ────────────────────────────────── */
.btn-primary { background:linear-gradient(135deg,#166534,#16a34a);color:#fff;border:none;padding:9px 18px;border-radius:10px;font-size:13px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:6px;transition:opacity .2s; }
.btn-primary:hover:not(:disabled) { opacity:.88; }
.btn-primary:disabled { opacity:.5;cursor:not-allowed; }
.btn-danger { background:linear-gradient(135deg,#991b1b,#dc2626);color:#fff;border:none;padding:9px 18px;border-radius:10px;font-size:13px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:6px;transition:opacity .2s; }
.btn-danger:disabled { opacity:.5;cursor:not-allowed; }
.btn-ghost { background:transparent;border:1.5px solid #cbd5e1;color:#64748b;padding:9px 18px;border-radius:10px;font-size:13px;font-weight:600;cursor:pointer;transition:background .2s; }
.btn-ghost:hover { background:#f1f5f9; }
.dark-mode .btn-ghost { border-color:#334155;color:#94a3b8; }
.btn-refresh { background:transparent;border:1.5px solid #e2e8f0;color:#64748b;padding:9px 14px;border-radius:10px;font-size:13px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:6px;transition:background .2s; }
.btn-refresh:hover { background:#f0fdf4;border-color:#16a34a;color:#16a34a; }

/* ─── LOADING / ERROR ────────────────────────── */
.ai-loading { display:flex;align-items:center;gap:10px;padding:40px;color:#64748b;justify-content:center; }
.spinner { width:24px;height:24px;border:3px solid #e2e8f0;border-top-color:#16a34a;border-radius:50%;animation:spin .7s linear infinite;flex-shrink:0; }
@keyframes spin { to { transform:rotate(360deg); } }
.ai-error { padding:20px;color:#dc2626;background:#fee2e2;border-radius:12px;font-size:13px; }

/* ─── SESSIONS LAYOUT ────────────────────────── */
.sessions-layout { display:flex;flex-wrap:wrap;align-items:flex-start;gap:16px; }
.session-list-wrap { flex:1;min-width:0;overflow:hidden; }

/* ─── TABLE ──────────────────────────────────── */
.ai-table-wrap { overflow-x:auto;border-radius:14px;border:1.5px solid #e2e8f0;background:#fff;box-shadow:0 2px 12px rgba(0,0,0,.05); }
.dark-mode .ai-table-wrap { background:#1e293b;border-color:#334155; }
.ai-table { width:100%;border-collapse:collapse;font-size:12.5px; }
.ai-table thead th { padding:11px 13px;background:linear-gradient(135deg,#166534,#16a34a);color:#fff;font-weight:600;text-align:left;white-space:nowrap; }
.ai-table thead th:first-child { border-radius:12px 0 0 0; }
.ai-table thead th:last-child  { border-radius:0 12px 0 0; }
.column-sort { display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;padding:0;border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;text-align:left; }
.column-sort:focus-visible { outline:2px solid #fff;outline-offset:4px;border-radius:2px; }
.column-sort .fa { flex-shrink:0; }
.ai-table tbody tr { border-bottom:1px solid #f1f5f9;transition:background .15s; }
.dark-mode .ai-table tbody tr { border-color:#334155; }
.ai-table tbody tr:hover { background:#f0fdf4; }
.dark-mode .ai-table tbody tr:hover { background:#1a2e1a; }
.ai-table td { padding:9px 13px;vertical-align:middle; }
.ai-table input[type="checkbox"] { cursor:pointer; }
.row-selected { background:#dcfce7 !important; }
.dark-mode .row-selected { background:#14532d !important; }
.row-active { background:#eff6ff !important; }
.dark-mode .row-active { background:#1e3a5f !important; }
.td-num { width:40px;color:#94a3b8;font-weight:600; }
.td-bold { font-weight:600; }
.td-muted { color:#64748b; }
.dark-mode .td-muted { color:#94a3b8; }
.td-date { font-size:11px;white-space:nowrap; }
.td-center { text-align:center; }
.td-actions { display:flex;gap:5px;align-items:center; }
.empty-row { text-align:center;padding:40px;color:#94a3b8; }
.status-badge { padding:3px 9px;border-radius:100px;font-size:11px;font-weight:600;white-space:nowrap; }
.badge-esc  { background:#fef3c7;color:#92400e; }
.badge-auto { background:#dcfce7;color:#166534; }
.badge-replied { background:#dbeafe;color:#1d4ed8; }
.badge-resolved { background:#dcfce7;color:#166534; }
.badge-irrelevant { background:#f1f5f9;color:#475569; }
.cat-badge  { background:#dbeafe;color:#1d4ed8;padding:2px 8px;border-radius:100px;font-size:11px;font-weight:600; }
.action-btn { width:28px;height:28px;border-radius:8px;border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:12px;transition:transform .15s; }
.action-btn:hover { transform:scale(1.1); }
.view-btn { background:#dbeafe;color:#1d4ed8; }
.edit-btn  { background:#fef9c3;color:#854d0e; }
.del-btn   { background:#fee2e2;color:#b91c1c; }
.toggle-btn { padding:3px 9px;border-radius:100px;border:none;cursor:pointer;font-size:11px;font-weight:600;transition:background .2s; }
.toggle-on  { background:#dcfce7;color:#166534; }
.toggle-off { background:#f1f5f9;color:#64748b; }

/* ─── PAGINATION ─────────────────────────────── */
.ai-pagination { display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-top:12px; }
.page-info { font-size:12px;color:#64748b; }
.dark-mode .page-info { color:#94a3b8; }
.page-btns { display:flex;gap:4px;align-items:center; }
.page-btn { width:30px;height:30px;border-radius:8px;border:1.5px solid #e2e8f0;background:#fff;cursor:pointer;font-size:12px;display:flex;align-items:center;justify-content:center;transition:background .15s; }
.dark-mode .page-btn { background:#1e293b;border-color:#334155;color:#e2e8f0; }
.page-btn:disabled { opacity:.4;cursor:not-allowed; }
.page-btn:hover:not(:disabled) { background:#f0fdf4;border-color:#16a34a; }
.page-cur { font-size:12px;font-weight:600;color:#64748b;padding:0 6px; }

/* ─── SESSION DETAIL ─────────────────────────── */
.conversation-overlay { position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;background:rgba(10,28,20,.58);backdrop-filter:blur(4px); }
.session-detail { width:1100px;max-width:100%;height:min(860px,calc(100vh - 48px));height:min(860px,calc(100dvh - 48px));min-height:0;box-sizing:border-box;background:#fff;border:1.5px solid #e2e8f0;border-radius:18px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 24px 90px rgba(0,0,0,.3);outline:none; }
.session-detail { position:relative; }
.detail-interacting { user-select:none; }
.detail-move-grip { flex-shrink:0;display:flex;align-items:center;justify-content:center;width:24px;height:32px;padding:0;border:0;background:transparent;color:#617168;font-size:24px;cursor:grab;touch-action:none; }
.detail-move-grip:disabled { cursor:default;opacity:.35; }
.detail-resize-grip { position:absolute;right:1px;bottom:1px;width:24px;height:24px;padding:0;border:0;border-radius:0 0 14px 0;background:transparent;cursor:nwse-resize;touch-action:none; }
.detail-resize-grip::after { content:'';position:absolute;right:5px;bottom:5px;width:10px;height:10px;border-right:2px solid #617168;border-bottom:2px solid #617168;border-radius:0 0 2px 0; }
.detail-move-grip:focus-visible, .detail-resize-grip:focus-visible { outline:2px solid #16a34a;outline-offset:-2px; }
.detail-expanded .detail-header { cursor:default; }
.detail-interacting .detail-header, .detail-interacting .detail-move-grip { cursor:grabbing; }
.dark-mode .detail-move-grip { color:#b7cabb; }
.dark-mode .detail-resize-grip::after { border-color:#b7cabb; }
.dark-mode .session-detail { background:#1e293b;border-color:#334155; }
.detail-header { display:flex;flex-shrink:0;flex-wrap:wrap;gap:16px;align-items:center;justify-content:space-between;padding:20px;background:#fff;color:#163d2b;border-top:4px solid #006b3f;border-bottom:1px solid #e3ebe6;cursor:grab;touch-action:none; }
.detail-header a { cursor:pointer; }
.detail-visitor { display:flex;align-items:center;gap:12px;min-width:0; }
.detail-avatar { width:40px;height:40px;flex-shrink:0;border-radius:12px;background:#edf5ef;color:#006b3f;display:flex;align-items:center;justify-content:center; }
.detail-identity { min-width:0; }
.detail-eyebrow { margin-bottom:5px;font-size:9px;font-weight:700;letter-spacing:1.4px;color:#617168; }
.detail-name { font-size:16px;font-weight:700;line-height:1.5; }
.detail-email { display:block;margin-top:2px;font-size:12px;color:#52685c;overflow-wrap:anywhere;text-decoration:none; }
a.detail-email:hover { color:#006b3f;text-decoration:underline; }
.detail-close { background:#f0f5f2;border:1px solid #d9e4dd;color:#52685c;width:30px;height:30px;border-radius:7px;cursor:pointer;display:flex;align-items:center;justify-content:center; }
.detail-header-actions { display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end;margin-left:auto; }
.detail-resolve { display:flex;align-items:center;gap:6px;border:1px solid #d9e4dd;background:#fff;color:#28543d;padding:8px 10px;border-radius:7px;font-size:11px;cursor:pointer; }
.detail-resolve:hover:not(:disabled) { background:#edf5ef;border-color:#006b3f; }
.detail-resolve:disabled { opacity:.6;cursor:wait; }
.detail-relevance { color:#617168; }
.dark-mode .detail-header { background:#172b23;color:#ecf5ef;border-bottom-color:#334b3f; }
.dark-mode .detail-email, .dark-mode .detail-eyebrow { color:#b7cabb; }
.dark-mode .detail-close, .dark-mode .detail-resolve { background:#203b2e;border-color:#45614f;color:#dce9df; }
.irrelevant-banner { display:flex;align-items:center;gap:6px;border-radius:8px;padding:8px 12px;background:#f1f5f9;color:#475569;font-size:12px;flex-shrink:0; }
.dark-mode .irrelevant-banner, .dark-mode .badge-irrelevant { background:#334155;color:#cbd5e1; }
.archived-banner { display:flex;align-items:center;gap:8px;border:1px solid #d9e4dd;border-radius:8px;padding:12px;background:#edf3ef;color:#52685c;font-size:12px;line-height:1.6;flex-shrink:0; }
.badge-archived { background:#edf3ef;color:#52685c; }
.archive-tab-note { margin:0 0 16px;color:#617168;font-size:13px;line-height:1.6; }
.dark-mode .archived-banner, .dark-mode .badge-archived { background:#263c30;color:#cce3d2;border-color:#426b50; }
.dark-mode .archive-tab-note { color:#b7cabb; }
.resolved-banner { display:flex;align-items:center;gap:6px;border-radius:8px;padding:8px 12px;background:#dcfce7;color:#166534;font-size:12px;flex-shrink:0; }
.dark-mode .resolved-banner { background:#14532d;color:#bbf7d0; }
.detail-messages { flex:1 1 0;min-height:80px;box-sizing:border-box;overflow-y:auto;overscroll-behavior:contain;padding:24px;display:flex;flex-direction:column;gap:14px;background:#fafcfb;scrollbar-gutter:stable; }
.dark-mode .detail-messages { background:#14231d; }
.esc-banner { background:#fef3c7;color:#92400e;padding:8px 12px;border-radius:8px;font-size:12px;display:flex;gap:6px;align-items:center; }
.det-msg { position:relative;align-self:flex-end;width:fit-content;max-width:88%;box-sizing:border-box;padding:14px 16px;border-radius:14px 14px 4px 14px;background:#fff;border:1px solid #e3ebe6;flex-shrink:0;min-width:0; }
.det-reply-action { position:absolute;left:calc(100% + 7px);top:50%;transform:translateY(-50%);width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;border:1px solid #dce4df;border-radius:50%;background:#f0f5f2;color:#52685c;cursor:pointer; }
.det-reply-action:hover, .det-reply-action:focus-visible { background:#d9eddf;color:#06472e;outline:2px solid #86c19b;outline-offset:2px; }
.det-reply-action:disabled { opacity:.4;cursor:default; }
.det-reply-quote { display:block;text-align:left;width:100%;padding:9px 12px;margin-bottom:10px;border:0;border-left:3px solid #006b3f;border-radius:6px;background:#e1eee5;color:#365542;cursor:pointer; }
.det-reply-quote strong, .reply-target-preview strong { display:block;font-size:11px;line-height:1.5; }
.det-reply-quote span, .reply-target-preview p { display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;font-size:12px;line-height:1.6;margin:3px 0 0;white-space:pre-wrap; }
.reply-target-preview { display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:10px 12px;margin-bottom:10px;border-left:3px solid #006b3f;border-radius:6px;background:#edf6f0;color:#365542; }
.reply-target-preview > div { min-width:0; }
.reply-target-preview button { flex-shrink:0;padding:4px 7px;border:0;background:transparent;color:inherit;cursor:pointer; }
.dark-mode .det-reply-action, .dark-mode .det-reply-quote, .dark-mode .reply-target-preview { background:#234431;color:#d1e7d9;border-color:#426b50; }
.dark-mode .det-msg { background:#0f172a;border-color:#334155; }
.det-user { align-self:flex-start;max-width:calc(100% - 42px);border-radius:14px 14px 14px 4px;background:#006b3f;border-color:#006b3f; }
.det-bot { background:#f1f4f2;border-color:#dce4df; }
.det-human { background:#f0f7f2;border-color:#bad3c2;border-right:3px solid #006b3f; }
.dark-mode .det-user { background:#075336;border-color:#287852; }
.dark-mode .det-bot { background:#1e2e26;border-color:#3c5044; }
.dark-mode .det-human { background:#193d2a;border-color:#426b50;border-right-color:#86efac; }
.det-msg-meta { display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:11px;color:#617168;margin-bottom:8px; }
.det-staff-avatar { width:30px;height:30px;flex-shrink:0;object-fit:cover;border-radius:50%;border:1px solid #bad3c2; }
.det-staff-initials { display:inline-flex;align-items:center;justify-content:center;background:#006b3f;color:#fff;font-size:10px;font-weight:700; }
.det-sender-identity { display:flex;flex-direction:column;gap:2px;min-width:0;overflow-wrap:anywhere; }
.det-staff-role { color:#617168;font-size:9px;font-weight:500; }
.dark-mode .det-staff-role { color:#b7cabb; }
.det-msg-kind { margin-left:auto;padding:2px 7px;border-radius:5px;background:rgba(0,107,63,.07);color:#52685c;font-size:9px;font-weight:600;letter-spacing:.2px; }
.clr-user { color:#006b3f; font-weight:600; }
.clr-bot  { color:#617168; font-weight:600; }
.clr-human { color:#006b3f; font-weight:600; }
.dark-mode .clr-user, .dark-mode .clr-human { color:#86efac; }
.dark-mode .clr-bot { color:#b7cabb; }
.det-time { margin-top:9px;font-size:10px;line-height:1.5;text-align:right;color:#617168; }
.det-msg-body { font-size:13px;line-height:1.7;color:#1e293b;white-space:pre-wrap;overflow-wrap:anywhere; }
.det-msg-body :deep(strong) { font-weight:700; }
.det-msg-body :deep(em) { font-style:italic; }
.det-msg-body :deep(code) { padding:1px 4px;border-radius:4px;background:#e2e8f0;font-family:monospace;font-size:.9em; }
.det-msg-body :deep(.det-message-link) { color:#006b3f;text-decoration:underline;overflow-wrap:anywhere; }
.dark-mode .det-msg-body :deep(.det-message-link) { color:#86efac; }
.det-user .det-msg-body :deep(.det-message-link) { color:#fff; }
.dark-mode .det-msg-body { color:#e2e8f0; }
.dark-mode .det-msg-body :deep(code) { background:#334155; }
.dark-mode .det-time, .dark-mode .det-msg-meta { color:#b7cabb; }
.dark-mode .det-msg-kind { background:rgba(134,239,172,.1);color:#cce3d2; }
.det-user .det-msg-body, .det-user .clr-user { color:#fff; }
.det-user .det-msg-meta, .det-user .det-time { color:#d1e7d9; }
.det-user .det-msg-kind { color:#fff;background:rgba(255,255,255,.15); }
.det-user .det-msg-body :deep(code) { background:rgba(255,255,255,.15); }
.det-faq-tag { font-size:10px;color:#16a34a;margin-top:4px;display:flex;align-items:center;gap:4px; }
.src-badge { display:inline-flex;align-items:center;gap:3px;padding:1px 6px;border-radius:999px;font-size:10px;font-weight:600;border:1px solid; }
.src-gemini { color:#2563eb;background:#eff6ff;border-color:#bfdbfe; }
.src-faq    { color:#16a34a;background:#f0fdf4;border-color:#bbf7d0; }
.src-esc    { color:#dc2626;background:#fef2f2;border-color:#fecaca; }
.conversation-modal-enter-active, .conversation-modal-leave-active { transition:opacity .2s ease; }
.conversation-modal-enter-active .session-detail, .conversation-modal-leave-active .session-detail { transition:transform .2s ease; }
.conversation-modal-enter-from, .conversation-modal-leave-to { opacity:0; }
.conversation-modal-enter-from .session-detail, .conversation-modal-leave-to .session-detail { transform:translateY(12px) scale(.98); }
.conversation-modal-enter-from .detail-positioned, .conversation-modal-leave-to .detail-positioned { transform:none; }

.suggested-reply { display:flex;flex-direction:column;flex:0 1 auto;min-height:0;max-height:26%;padding:10px 14px;background:#f0fdf4;border-top:1px solid #bbf7d0; }
.suggested-reply-header { display:flex;flex-shrink:0;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:600;color:#166534; }
.suggestion-refresh { display:flex;align-items:center;gap:5px;background:transparent;border:0;color:inherit;font-size:11px;cursor:pointer;padding:4px; }
.suggestion-refresh:disabled { opacity:.6;cursor:wait; }
.suggestion-text { flex:1 1 auto;min-height:0;margin-top:6px;overflow-y:auto; }
.suggestion-footer { display:flex;flex-shrink:0;align-items:center;justify-content:space-between;gap:8px;margin-top:8px; }
.suggestion-hint { font-size:11px;color:#64748b; }
.suggestion-error { font-size:12px;color:#b91c1c;margin:8px 0 0; }
.suggestion-use { padding:6px 12px;font-size:12px;flex-shrink:0; }
.dark-mode .suggested-reply { background:#142d24;border-color:#166534; }
.dark-mode .suggested-reply-header { color:#86efac; }
.dark-mode .suggestion-hint { color:#94a3b8; }
.dark-mode .suggestion-error { color:#fca5a5; }
.detail-composer { flex-shrink:0;border-top:1px solid #e3ebe6;background:#fff; }
.reply-delivery-note { display:flex;align-items:baseline;gap:8px;padding:14px 16px 0;font-size:11px;line-height:1.7;color:#52685c;overflow-wrap:anywhere; }
.reply-delivery-note strong { font-weight:600; }
.dark-mode .detail-composer { background:#1e293b;border-color:#334155; }
.dark-mode .reply-delivery-note { color:#b7cabb; }
.detail-reply-bar { display:flex;gap:8px;padding:12px 28px 16px 16px;background:#fff;align-items:center;flex-shrink:0; }
.dark-mode .detail-reply-bar { background:#1e293b;border-color:#334155; }
.detail-reply-input { flex:1;min-width:0;resize:vertical;max-height:140px;font-family:inherit;padding:8px 12px;border:1.5px solid #e2e8f0;border-radius:8px;font-size:12.5px;outline:none;background:#f8fafc; }
.detail-reply-input:focus { border-color:#16a34a;background:#fff; }
.dark-mode .detail-reply-input { background:#0f172a;border-color:#334155;color:#e2e8f0; }
.detail-compact .detail-header { padding:12px;gap:10px; }
.detail-compact .detail-visitor { gap:8px; }
.detail-compact .detail-avatar { width:32px;height:32px; }
.detail-compact .detail-header-actions { width:100%;gap:5px;justify-content:flex-start;margin-left:0; }
.detail-compact .detail-resolve { padding:7px;font-size:10px; }
.detail-compact .detail-messages { padding:16px; }
.detail-compact .suggested-reply { max-height:22%; }
@media (max-width:640px) {
  .conversation-overlay { padding:8px; }
  .session-detail { height:calc(100vh - 16px);height:calc(100dvh - 16px);border-radius:12px; }
  .detail-header { padding:12px;gap:10px; }
  .detail-header-actions { gap:5px; }
  .detail-resolve { padding:7px;font-size:10px; }
  .detail-messages { padding:16px; }
  .suggested-reply { max-height:22%; }
}
@media (prefers-reduced-motion:reduce) {
  .conversation-modal-enter-active, .conversation-modal-leave-active,
  .conversation-modal-enter-active .session-detail, .conversation-modal-leave-active .session-detail { transition:none; }
}

/* ─── FAQ TABLE ──────────────────────────────── */
.faq-q { max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap; }
.faq-kw { max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px; }

/* ─── FAQ MODAL ──────────────────────────────── */
.modal-overlay { position:fixed;inset:0;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;z-index:100010;padding:20px; }
.modal-box { width:100%;max-width:640px;border-radius:18px;box-shadow:0 20px 60px rgba(0,0,0,.25);display:flex;flex-direction:column;max-height:90vh;overflow:hidden; }
.modal-light { background:#fff;color:#1e293b; }
.modal-dark  { background:#1e293b;color:#e2e8f0; }
.modal-header { padding:16px 20px;background:linear-gradient(135deg,#166534,#16a34a);color:#fff;border-radius:18px 18px 0 0;display:flex;align-items:center;justify-content:space-between; }
.modal-title-area { display:flex;align-items:center;gap:8px;font-size:14px;font-weight:700; }
.modal-close { background:rgba(255,255,255,.2);border:none;color:#fff;width:28px;height:28px;border-radius:8px;cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:13px; }
.modal-body { padding:20px;overflow-y:auto;flex:1; }
.form-error { background:#fee2e2;color:#b91c1c;padding:10px;border-radius:8px;font-size:13px;margin-bottom:12px; }
.faq-form { display:grid;grid-template-columns:repeat(2,1fr);gap:14px; }
.ff-group { display:flex;flex-direction:column;gap:4px; }
.ff-full { grid-column:1/-1; }
.ff-group label { font-size:11.5px;font-weight:600;color:#475569; }
.dark-mode .ff-group label { color:#94a3b8; }
.req { color:#dc2626; }
.ff-input { padding:8px 12px;border:1.5px solid #e2e8f0;border-radius:9px;font-size:13px;background:#f8fafc;outline:none;transition:border-color .2s;width:100%;box-sizing:border-box;font-family:inherit; }
.ff-input:focus { border-color:#16a34a;background:#fff; }
.dark-mode .ff-input { background:#0f172a;border-color:#334155;color:#e2e8f0; }
.ff-hint { font-size:11px;color:#94a3b8;margin-top:2px; }
.ff-check-label { display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer; }
.modal-footer { padding:14px 20px;border-top:1px solid #e2e8f0;display:flex;justify-content:flex-end;gap:8px; }
.dark-mode .modal-footer { border-color:#334155; }
.modal-fade-enter-active, .modal-fade-leave-active { transition:opacity .25s,transform .25s; }
.modal-fade-enter-from, .modal-fade-leave-to { opacity:0;transform:scale(.97); }

/* ─── CONFIRM MODAL ─────────────────────────── */
.confirm-box { max-width: 440px; }
.confirm-content { padding: 24px 20px 16px; display: flex; gap: 16px; align-items: flex-start; }
.confirm-icon { width: 44px; height: 44px; border-radius: 12px; display: flex; align-items: center; justify-content: center; font-size: 20px; flex-shrink: 0; }
.icon-danger { background: #fee2e2; color: #dc2626; }
.icon-warning { background: #fef3c7; color: #d97706; }
.icon-info { background: #e0f2fe; color: #0284c7; }
.confirm-text { flex: 1; }
.confirm-title { font-size: 16px; font-weight: 700; margin: 0 0 6px; }
.confirm-desc { font-size: 13px; color: #64748b; margin: 0; line-height: 1.5; word-break: break-word; }
.dark-mode .confirm-desc { color: #94a3b8; }
.confirm-footer { border-top: 1px solid #e2e8f0; padding: 12px 20px; }
.dark-mode .confirm-footer { border-color: #334155; }

/* ─── TOASTER ────────────────────────────────── */
.ai-toaster-container { position: fixed; bottom: 24px; right: 24px; z-index: 100020; pointer-events: none; }
.ai-toast { pointer-events: auto; display: flex; align-items: flex-start; gap: 12px; padding: 14px 16px; border-radius: 14px; min-width: 280px; max-width: 400px; box-shadow: 0 10px 30px rgba(0,0,0,.15); border: 1.5px solid transparent; }
.toast-light { background: #fff; color: #1e293b; }
.toast-dark { background: #1e293b; color: #e2e8f0; }
.toast-success { border-color: #86efac; }
.toast-error { border-color: #fca5a5; }
.toast-warning { border-color: #fde047; }
.toast-info { border-color: #93c5fd; }
.toast-icon { font-size: 18px; margin-top: 1px; flex-shrink: 0; }
.toast-success .toast-icon { color: #16a34a; }
.toast-error .toast-icon { color: #dc2626; }
.toast-warning .toast-icon { color: #d97706; }
.toast-info .toast-icon { color: #2563eb; }
.toast-content { flex: 1; }
.toast-title { font-size: 13px; font-weight: 700; margin-bottom: 2px; }
.toast-message { font-size: 12px; color: #64748b; line-height: 1.4; word-break: break-word; }
.toast-dark .toast-message { color: #94a3b8; }
.toast-close { background: transparent; border: none; color: #94a3b8; cursor: pointer; padding: 2px 6px; font-size: 13px; border-radius: 6px; transition: color .15s; }
.toast-close:hover { color: #1e293b; }
.toast-dark .toast-close:hover { color: #fff; }
.toast-slide-enter-active, .toast-slide-leave-active { transition: all .25s ease-out; }
.toast-slide-enter-from { opacity: 0; transform: translateY(16px) scale(.96); }
.toast-slide-leave-to { opacity: 0; transform: translateY(16px) scale(.96); }
</style>
