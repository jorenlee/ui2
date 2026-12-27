<script setup>
import { ref, computed, nextTick, onMounted, onUnmounted } from 'vue'
import { normalizeAnimoReply } from '../utils/animoReply.js'

const LSU_SEAL = 'https://lsu-media-styles.sgp1.digitaloceanspaces.com/Logos/University%20Seal/LSU%20Seal.PNG'
const FEMALE_AGENT = 'https://lsu-media-styles.sgp1.digitaloceanspaces.com/AIAgent/FemaleAgentProfile.jpg'
const MALE_AGENT   = 'https://lsu-media-styles.sgp1.digitaloceanspaces.com/AIAgent/MaleAgentProfile.jpg'

const config = useRuntimeConfig()
const endpoint = config.public.apiUrl.replace(/\/+$/, '')
const sessionStorageKey = `lsuanimoai_session:${endpoint}`
const feedbackPromptStorageKey = `ainimo_feedback_prompted:${endpoint}`
const feedbackSubmissionStorageKey = `ainimo_feedback_last_submission:${endpoint}`
const feedbackIdleDuration = 2 * 60 * 1000
const feedbackQuestionThreshold = 8
const feedbackActivityEvents = ['pointerdown', 'keydown', 'input', 'scroll']

// ─── STATE ────────────────────────────────────────────────────────────
const isOpen      = ref(false)
const isMinimized = ref(false)
const showIntro   = ref(false)
const showMenu    = ref(false)
const showFeedback = ref(false)
const feedbackDraft = ref({ experience: '', message: '' })
const feedbackPromptShown = ref(false)
const questionCount = ref(0)
const showResetConfirm = ref(false)
const showDeleteConfirm = ref(false)
const isDeleting = ref(false)

// ─── DRAGGABLE FAB POSITION ───────────────────────────────────────────
const fabRef = ref(null)
const fabX = ref(null)
const fabY = ref(null)
const isDraggingFab = ref(false)
const winW = ref(1200)
const winH = ref(800)
let fabDragStartX = 0
let fabDragStartY = 0
let fabOriginX = 0
let fabOriginY = 0
let fabMoved = false

const getFabSize = () => {
  if (fabRef.value) {
    const rect = fabRef.value.getBoundingClientRect()
    if (rect.width > 0) return { w: rect.width, h: rect.height }
  }
  return winW.value >= 1024 ? { w: 120, h: 120 } : { w: 80, h: 80 }
}

const clampFabPos = (x, y) => {
  const { w, h } = getFabSize()
  const pad = 8
  const maxX = Math.max(pad, window.innerWidth - w - pad)
  const maxY = Math.max(pad, window.innerHeight - h - pad)
  return {
    x: Math.min(Math.max(x, pad), maxX),
    y: Math.min(Math.max(y, pad), maxY),
  }
}

const fabStyle = computed(() => {
  if (fabX.value === null || fabY.value === null) {
    return { right: '8px', bottom: '144px' }
  }
  return {
    left: `${fabX.value}px`,
    top: `${fabY.value}px`,
    transition: isDraggingFab.value ? 'none' : 'transform 0.15s ease',
  }
})

const fabIsNearTop = computed(() => fabY.value !== null && fabY.value < 120)
const fabIsOnLeft = computed(() => fabX.value !== null && fabX.value < winW.value / 2)

const startFabDrag = (e) => {
  if (e.button !== undefined && e.button !== 0) return
  if (isOpen.value) return
  isDraggingFab.value = true
  fabMoved = false
  fabDragStartX = e.clientX
  fabDragStartY = e.clientY

  if (fabX.value === null || fabY.value === null) {
    const rect = fabRef.value?.getBoundingClientRect()
    fabOriginX = rect ? rect.left : window.innerWidth - 100
    fabOriginY = rect ? rect.top : window.innerHeight - 220
  } else {
    fabOriginX = fabX.value
    fabOriginY = fabY.value
  }

  window.addEventListener('pointermove', onFabPointerMove)
  window.addEventListener('pointerup', onFabPointerUp)
  window.addEventListener('pointercancel', onFabPointerUp)
}

const onFabPointerMove = (e) => {
  if (!isDraggingFab.value) return
  const dx = e.clientX - fabDragStartX
  const dy = e.clientY - fabDragStartY
  if (!fabMoved && Math.hypot(dx, dy) > 6) {
    fabMoved = true
  }
  if (fabMoved) {
    const clamped = clampFabPos(fabOriginX + dx, fabOriginY + dy)
    fabX.value = clamped.x
    fabY.value = clamped.y
  }
}

const onFabPointerUp = () => {
  if (!isDraggingFab.value) return
  isDraggingFab.value = false
  window.removeEventListener('pointermove', onFabPointerMove)
  window.removeEventListener('pointerup', onFabPointerUp)
  window.removeEventListener('pointercancel', onFabPointerUp)
  if (fabMoved && process.client && fabX.value !== null && fabY.value !== null) {
    localStorage.setItem('lsuanimoai_fab_pos', JSON.stringify({ x: fabX.value, y: fabY.value }))
  }
}

const onFabClick = () => {
  if (fabMoved) {
    fabMoved = false
    return
  }
  openChat()
}

const onWindowResize = () => {
  if (!process.client) return
  winW.value = window.innerWidth
  winH.value = window.innerHeight
  if (fabX.value !== null && fabY.value !== null) {
    const clamped = clampFabPos(fabX.value, fabY.value)
    fabX.value = clamped.x
    fabY.value = clamped.y
  }
  if (boxX.value !== null && boxY.value !== null) {
    const clampedBox = clampBoxPos(boxX.value, boxY.value)
    boxX.value = clampedBox.x
    boxY.value = clampedBox.y
  }
}

// ─── AGENT SELECTION ──────────────────────────────────────────────────
const agentGender   = ref('') // '' = not chosen yet, 'female' | 'male'
const showAgentPick = ref(false) // shown on very first open
const agentAvatar   = computed(() =>
  agentGender.value === 'male' ? MALE_AGENT : FEMALE_AGENT
)

// ─── RESIZABLE & DRAGGABLE CHAT BOX STATE ─────────────────────────────
const chatWidth       = ref(420)
const chatHeight      = ref(560)
const isMaximized     = ref(false)
const prevDimensions  = ref({ width: 420, height: 560 })
const isResizing      = ref(false)
let resizeDirection   = null
let startX = 0
let startY = 0
let startW = 0
let startH = 0
let startBoxX = 0
let startBoxY = 0

const boxRef          = ref(null)
const boxX            = ref(null)
const boxY            = ref(null)
const isDraggingBox   = ref(false)
let boxDragStartX     = 0
let boxDragStartY     = 0
let boxOriginX        = 0
let boxOriginY        = 0

const sessionId    = ref('')
const messages     = ref([])
const inputText    = ref('')
const isSending    = ref(false)
const isFetching   = ref(false)
const chatBodyRef  = ref(null)
const unread       = ref(0)
const unreadLabel = computed(() => unread.value > 99 ? '99+' : String(unread.value))
const unreadDescription = computed(() => `${unread.value} unread ${unread.value === 1 ? 'response' : 'responses'}`)

let pollTimer = null
let historyRevision = 0
let sessionStartPromise = null
let feedbackIdleTimer = null
let lastChatActivityAt = Date.now()

const stopFeedbackIdleTimer = () => {
  if (feedbackIdleTimer !== null) {
    clearTimeout(feedbackIdleTimer)
    feedbackIdleTimer = null
  }
}

const feedbackChatActive = () => process.client && isOpen.value && !isMinimized.value &&
  !showFeedback.value && !showAgentPick.value && !document.hidden

const feedbackPromptHandled = () => {
  if (feedbackPromptShown.value) return true
  if (!process.client || !sessionId.value) return false
  try { return localStorage.getItem(feedbackPromptStorageKey) === sessionId.value } catch { return false }
}

const rememberFeedbackPrompt = () => {
  if (!process.client || !sessionId.value) return
  try { localStorage.setItem(feedbackPromptStorageKey, sessionId.value) } catch {}
}

const recentlySubmittedFeedback = () => {
  if (!process.client) return false
  try {
    const submittedAt = Number(localStorage.getItem(feedbackSubmissionStorageKey))
    const elapsed = Date.now() - submittedAt
    return submittedAt > 0 && elapsed >= 0 && elapsed < 5 * 60 * 1000
  } catch { return false }
}

const feedbackTabRef = ref(null)
const maybePromptFeedback = (reason) => {
  if (!feedbackChatActive() || feedbackPromptHandled() || recentlySubmittedFeedback() ||
      isSending.value || isDeleting.value || showResetConfirm.value || showDeleteConfirm.value ||
      inputText.value.trim()) return false
  if (reason === 'questions' && questionCount.value < feedbackQuestionThreshold) return false
  if (reason === 'idle' && Date.now() - lastChatActivityAt < feedbackIdleDuration) return false
  openFeedback()
  nextTick(() => feedbackTabRef.value?.focus({ preventScroll: true }))
  return true
}

const recordChatActivity = () => {
  lastChatActivityAt = Date.now()
  stopFeedbackIdleTimer()
  if (!feedbackChatActive() || feedbackPromptHandled()) return
  feedbackIdleTimer = setTimeout(() => {
    feedbackIdleTimer = null
    maybePromptFeedback('idle')
  }, feedbackIdleDuration)
}

const onFeedbackVisibilityChange = () => {
  if (document.hidden) stopFeedbackIdleTimer()
  else recordChatActivity()
}

const activateFeedbackPrompts = () => {
  recordChatActivity()
  maybePromptFeedback('questions')
}

const now = () =>
  new Date().toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit' })

// ─── REAL-TIME FETCH / HISTORY ─────────────────────────────────────────
const publicSenderLabel = (msg) => msg.sender === 'human' ? 'Tech Support' : 'AI'

const clearMissingSession = () => {
  stopPolling()
  sessionId.value = ''
  messages.value = []
  unread.value = 0
  questionCount.value = 0
  feedbackPromptShown.value = showFeedback.value
  stopFeedbackIdleTimer()
  if (process.client) localStorage.removeItem(sessionStorageKey)
  if (isOpen.value && !showAgentPick.value) pushBotWelcome()
}

const fetchHistory = async (silent = false) => {
  if (!sessionId.value || isFetching.value) return
  const requestedSessionId = sessionId.value
  const requestedRevision = historyRevision
  const isCurrentRequest = () => sessionId.value === requestedSessionId &&
    historyRevision === requestedRevision && !isSending.value && !isDeleting.value
  isFetching.value = true
  try {
    const res = await $fetch(`${endpoint}/api/lsuanimoaichat/chat/${encodeURIComponent(requestedSessionId)}/history/`, {
      query: { allow_missing: '1' },
    })
    if (!isCurrentRequest()) return
    if (res?.session_exists === false) {
      clearMissingSession()
      return
    }
    if (res) {
      if (Array.isArray(res.messages)) {
        questionCount.value = res.messages.filter(message => message.sender === 'user').length
        if (res.messages.length > 0) {
          const mapped = res.messages.map(m => ({
            id: m.id,
            sender: m.sender,
            text: m.message,
            time: m.created_at_formatted,
            escalated: m.is_escalated,
            source: m.source || '',
            sources: officialSources(m.sources),
            reply_to: m.reply_to ? { id: m.reply_to.id, sender: m.reply_to.sender, message: m.reply_to.message } : null,
          }))

          const current = messages.value.filter(m => !m.typing)
          const nonTypingCount = current.length
          const historyChanged = mapped.some((message, index) =>
            message.id !== current[index]?.id || message.text !== current[index]?.text ||
            message.reply_to?.id !== current[index]?.reply_to?.id || message.reply_to?.message !== current[index]?.reply_to?.message)
          const containsStaffProfile = current.some(message => 'staff_name' in message || 'staff_avatar_url' in message)
          if (mapped.length !== nonTypingCount || messages.value.length === 0 || historyChanged || containsStaffProfile) {
            const hadTyping = messages.value.some(m => m.typing)
            messages.value = mapped
            if (hadTyping && isSending.value) {
              messages.value.push({ sender: 'bot', text: '', typing: true, id: 'typing', time: '' })
            }

            if (mapped.length > nonTypingCount && (!isOpen.value || isMinimized.value || showFeedback.value)) {
              unread.value += mapped.slice(nonTypingCount).filter(message => message.sender === 'bot' || message.sender === 'human').length
            }

            await nextTick()
            scrollToBottom()
          }
        } else if (messages.value.length === 0) {
          pushBotWelcome()
        }
      }
    }
  } catch (err) {
    if (isCurrentRequest() && (err?.status === 404 || err?.statusCode === 404 || err?.response?.status === 404)) {
      clearMissingSession()
    }
  } finally {
    isFetching.value = false
  }
}

const startPolling = () => {
  stopPolling()
  if (!sessionId.value) return
  pollTimer = setInterval(() => {
    if (sessionId.value && !isSending.value && !isDeleting.value) {
      fetchHistory(true)
    }
  }, 3000)
}

const stopPolling = () => {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

const restoreSavedSession = async () => {
  if (!process.client) return
  const saved = localStorage.getItem(sessionStorageKey)
  if (!saved) return
  sessionId.value = saved
  await fetchHistory()
  startPolling()
}

// ─── INIT & CLEANUP ───────────────────────────────────────────────────
onMounted(async () => {
  setTimeout(() => { showIntro.value = true }, 3000)
  setTimeout(() => { showIntro.value = false }, 16000)
  if (process.client) {
    for (const event of feedbackActivityEvents) document.addEventListener(event, recordChatActivity, { capture: true, passive: true })
    document.addEventListener('visibilitychange', onFeedbackVisibilityChange)
    const savedGender = localStorage.getItem('lsuanimoai_agent_gender')
    if (savedGender) agentGender.value = savedGender
    else showAgentPick.value = false // will show on first open

    await restoreSavedSession()
    const savedW = parseInt(localStorage.getItem('lsuanimoai_box_w') || '0', 10)
    const savedH = parseInt(localStorage.getItem('lsuanimoai_box_h') || '0', 10)
    if (savedW >= 320 && savedW <= 1200) chatWidth.value = savedW
    if (savedH >= 380 && savedH <= 1000) chatHeight.value = savedH

    winW.value = window.innerWidth
    winH.value = window.innerHeight
    const savedPos = localStorage.getItem('lsuanimoai_fab_pos')
    if (savedPos) {
      try {
        const parsed = JSON.parse(savedPos)
        if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
          const clamped = clampFabPos(parsed.x, parsed.y)
          fabX.value = clamped.x
          fabY.value = clamped.y
        }
      } catch {}
    }
    window.addEventListener('resize', onWindowResize)
  }
})

// ─── OPEN / CLOSE / TOGGLES ───────────────────────────────────────────
const openChat = async () => {
  showIntro.value = false

  // If agent never picked, show picker first
  if (!agentGender.value) {
    showAgentPick.value = true
    isOpen.value = true
    isMinimized.value = false
    unread.value = 0
    return
  }

  isOpen.value = true
  isMinimized.value = false
  unread.value = 0

  if (sessionId.value) await fetchHistory()
  if (!sessionId.value) await startSession()
  else if (messages.value.length === 0) pushBotWelcome()

  startPolling()
  await nextTick()
  scrollToBottom()
  activateFeedbackPrompts()
}

// Pick agent and proceed to chat
const pickAgent = async (gender) => {
  agentGender.value = gender
  if (process.client) localStorage.setItem('lsuanimoai_agent_gender', gender)
  showAgentPick.value = false

  if (sessionId.value) await fetchHistory()
  if (!sessionId.value) await startSession()
  else if (messages.value.length === 0) pushBotWelcome()

  startPolling()
  await nextTick()
  scrollToBottom()
  activateFeedbackPrompts()
}

const closeChat = () => {
  isOpen.value = false
  stopFeedbackIdleTimer()
  startPolling()
}

const toggleMin = () => {
  isMinimized.value = !isMinimized.value
  stopFeedbackIdleTimer()
  if (!isMinimized.value) {
    unread.value = 0
    startPolling()
    nextTick(scrollToBottom)
    activateFeedbackPrompts()
  }
}

const toggleMenu = () => {
  showMenu.value = !showMenu.value
}

const openFeedback = () => {
  stopFeedbackIdleTimer()
  feedbackPromptShown.value = true
  rememberFeedbackPrompt()
  showFeedback.value = true
  showMenu.value = false
  isMinimized.value = false
}

const openChatView = () => {
  showFeedback.value = false
  unread.value = 0
  nextTick(scrollToBottom)
  recordChatActivity()
}

// ─── RESET CHAT ───────────────────────────────────────────────────────
const promptResetChat = () => {
  openChatView()
  if (isMinimized.value) isMinimized.value = false
  if (messages.value.length === 0) {
    confirmResetChat()
    return
  }
  showResetConfirm.value = true
}

const cancelResetChat = () => {
  showResetConfirm.value = false
  recordChatActivity()
}

// ─── DELETE CHAT HISTORY (removes from database) ──────────────────────
const promptDeleteChat = () => {
  if (isMinimized.value) isMinimized.value = false
  showDeleteConfirm.value = true
}

const cancelDeleteChat = () => {
  showDeleteConfirm.value = false
  recordChatActivity()
}

const confirmDeleteChat = async () => {
  showDeleteConfirm.value = false
  isDeleting.value = true
  const oldSessionId = sessionId.value

  try {
    if (oldSessionId) {
      await $fetch(`${endpoint}/api/lsuanimoaichat/chat/${oldSessionId}/history/`, {
        method: 'DELETE',
      })
    }
  } catch {
    // If session was already gone or network error, proceed anyway
  }

  // Clear local state
  stopPolling()
  isSending.value = false
  messages.value = []
  inputText.value = ''
  unread.value = 0
  showMenu.value = false
  sessionId.value = ''
  questionCount.value = 0
  feedbackPromptShown.value = false
  stopFeedbackIdleTimer()

  if (process.client) {
    localStorage.removeItem(sessionStorageKey)
  }

  pushBotWelcome()
  isDeleting.value = false
  recordChatActivity()
}

const confirmResetChat = async () => {
  showResetConfirm.value = false
  stopPolling()
  isSending.value = false
  messages.value = []
  inputText.value = ''
  unread.value = 0
  showMenu.value = false
  sessionId.value = ''
  questionCount.value = 0
  feedbackPromptShown.value = false
  stopFeedbackIdleTimer()

  if (process.client) {
    localStorage.removeItem(sessionStorageKey)
  }

  await startSession()
  activateFeedbackPrompts()
}

// ─── RESIZE, DRAG & MAXIMIZE LOGIC ────────────────────────────────────
const isMobileView = () => winW.value < 640

const clampBoxPos = (x, y) => {
  const rect = boxRef.value?.getBoundingClientRect()
  const w = rect?.width || Math.min(chatWidth.value, winW.value)
  const h = rect?.height || (isMinimized.value ? 62 : Math.min(chatHeight.value, winH.value))
  const maxX = Math.max(0, winW.value - w)
  const maxY = Math.max(0, winH.value - h)
  return {
    x: Math.min(Math.max(x, 0), maxX),
    y: Math.min(Math.max(y, 0), maxY),
  }
}

const boxContainerStyle = computed(() => {
  if (boxX.value !== null && boxY.value !== null && !isMaximized.value) {
    return {
      left: `${boxX.value}px`,
      top: `${boxY.value}px`,
      right: 'auto',
      bottom: 'auto',
    }
  }
  return {}
})

const boxStyle = computed(() => {
  if (isMinimized.value) {
    return {
      width: isMobileView() ? 'min(340px, calc(100vw - 16px))' : '420px',
      maxWidth: 'calc(100vw - 16px)',
      height: '62px',
      transition: isDraggingBox.value ? 'none' : 'height 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
    }
  }

  if (isMaximized.value) {
    if (isMobileView()) {
      return {
        width: '100vw',
        height: '100vh',
        maxWidth: '100vw',
        maxHeight: '100vh',
        transition: isResizing.value ? 'none' : 'width 0.25s ease, height 0.25s ease',
      }
    }
    return {
      width: 'min(920px, calc(100vw - 32px))',
      height: 'min(820px, calc(100vh - 48px))',
      maxWidth: 'calc(100vw - 32px)',
      maxHeight: 'calc(100vh - 48px)',
      transition: isResizing.value ? 'none' : 'width 0.25s ease, height 0.25s ease',
    }
  }

  if (isMobileView()) {
    return {
      width: `${Math.min(chatWidth.value, winW.value)}px`,
      height: `${Math.min(chatHeight.value, winH.value)}px`,
      maxWidth: '100vw',
      maxHeight: '100vh',
      transition: isResizing.value || isDraggingBox.value ? 'none' : 'height 0.25s ease, width 0.25s ease',
    }
  }

  return {
    width: `${chatWidth.value}px`,
    height: `${chatHeight.value}px`,
    maxWidth: 'calc(100vw - 32px)',
    maxHeight: 'calc(100vh - 48px)',
    transition: isResizing.value || isDraggingBox.value ? 'none' : 'height 0.25s ease, width 0.25s ease',
  }
})

const startBoxDrag = (e) => {
  if (e.button !== undefined && e.button !== 0) return
  if (isMaximized.value) return
  if (e.target.closest('button')) return

  const rect = boxRef.value?.getBoundingClientRect()
  if (!rect) return

  isDraggingBox.value = true
  boxDragStartX = e.clientX
  boxDragStartY = e.clientY
  boxOriginX = rect.left
  boxOriginY = rect.top
  boxX.value = rect.left
  boxY.value = rect.top

  window.addEventListener('pointermove', onBoxPointerMove)
  window.addEventListener('pointerup', onBoxPointerUp)
  window.addEventListener('pointercancel', onBoxPointerUp)
  document.body.style.userSelect = 'none'
}

const onBoxPointerMove = (e) => {
  if (!isDraggingBox.value) return
  const dx = e.clientX - boxDragStartX
  const dy = e.clientY - boxDragStartY
  const clamped = clampBoxPos(boxOriginX + dx, boxOriginY + dy)
  boxX.value = clamped.x
  boxY.value = clamped.y
}

const onBoxPointerUp = () => {
  if (!isDraggingBox.value) return
  isDraggingBox.value = false
  window.removeEventListener('pointermove', onBoxPointerMove)
  window.removeEventListener('pointerup', onBoxPointerUp)
  window.removeEventListener('pointercancel', onBoxPointerUp)
  document.body.style.userSelect = ''
}

const startResize = (e, direction) => {
  if (isMinimized.value) return
  e.preventDefault()
  e.stopPropagation()
  isResizing.value = true
  resizeDirection = direction
  startX = e.clientX
  startY = e.clientY

  const rect = boxRef.value?.getBoundingClientRect()
  startW = rect ? Math.round(rect.width) : chatWidth.value
  startH = rect ? Math.round(rect.height) : chatHeight.value
  startBoxX = rect ? rect.left : 0
  startBoxY = rect ? rect.top : 0

  if (isMaximized.value) {
    isMaximized.value = false
    chatWidth.value = startW
    chatHeight.value = startH
  }

  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
  document.body.style.userSelect = 'none'
}

const onPointerMove = (e) => {
  if (!isResizing.value) return
  const maxW = isMobileView() ? window.innerWidth : Math.max(340, window.innerWidth - 32)
  const maxH = isMobileView() ? window.innerHeight : Math.max(380, window.innerHeight - 48)
  const minW = isMobileView() ? 280 : 320
  const minH = isMobileView() ? 300 : 380

  if (resizeDirection.includes('e')) {
    const deltaX = e.clientX - startX
    const newW = Math.min(Math.max(startW + deltaX, minW), maxW)
    chatWidth.value = Math.round(newW)
  }

  if (resizeDirection.includes('w')) {
    const deltaX = startX - e.clientX
    const newW = Math.round(Math.min(Math.max(startW + deltaX, minW), maxW))
    chatWidth.value = newW
    if (boxX.value !== null) {
      boxX.value = Math.max(0, startBoxX + (startW - newW))
    }
  }

  if (resizeDirection.includes('n')) {
    const deltaY = startY - e.clientY
    const newH = Math.round(Math.min(Math.max(startH + deltaY, minH), maxH))
    chatHeight.value = newH
    if (boxY.value !== null) {
      boxY.value = Math.max(0, startBoxY + (startH - newH))
    }
  }
}

const onPointerUp = () => {
  if (isResizing.value) {
    isResizing.value = false
    resizeDirection = null
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerUp)
    document.body.style.userSelect = ''
    if (process.client) {
      localStorage.setItem('lsuanimoai_box_w', String(chatWidth.value))
      localStorage.setItem('lsuanimoai_box_h', String(chatHeight.value))
    }
    nextTick(scrollToBottom)
  }
}

const toggleMaximize = () => {
  if (isMinimized.value) isMinimized.value = false
  if (!isMaximized.value) {
    prevDimensions.value = { width: chatWidth.value, height: chatHeight.value }
    isMaximized.value = true
  } else {
    isMaximized.value = false
    chatWidth.value = prevDimensions.value.width
    chatHeight.value = prevDimensions.value.height
  }
  nextTick(scrollToBottom)
}

// ─── WELCOME ──────────────────────────────────────────────────────────
const pushBotWelcome = () => {
  messages.value.push({
    sender: 'bot',
    text: `Hi! I'm **AInimo**, La Salle University's AI assistant.\n\nWhat would you like to know about LSU today? You can ask about admissions, enrollment, tuition, scholarships, or campus services.\n\nType your question to get started. You can also rate the website or share a suggestion through Website feedback.`,
    source: 'greeting',
    time: now(),
  })
}

// Start an anonymous conversation without collecting contact information.
const startSession = async () => {
  if (sessionStartPromise) return sessionStartPromise
  const pending = (async () => {
    try {
      const res = await $fetch(`${endpoint}/api/lsuanimoaichat/chat/start/`, {
        method: 'POST', body: {},
      })
      if (res?.session_id) {
        sessionId.value = res.session_id
        questionCount.value = 0
        if (feedbackPromptShown.value) rememberFeedbackPrompt()
        if (process.client) localStorage.setItem(sessionStorageKey, res.session_id)
      }
    } catch {}
    if (messages.value.length === 0) pushBotWelcome()
    startPolling()
    await nextTick()
    scrollToBottom()
  })()
  sessionStartPromise = pending
  try {
    await pending
  } finally {
    if (sessionStartPromise === pending) sessionStartPromise = null
  }
}

const sendMessage = async () => {
  const text = inputText.value.trim()
  if (!text || isSending.value) return
  if (/^(?:website feedback|rate (?:the )?website|website (?:survey|rating)|feedback survey)[.!?]*$/i.test(text)) {
    inputText.value = ''
    openFeedback()
    return
  }
  isSending.value = true
  historyRevision++
  inputText.value = ''
  showMenu.value = false

  messages.value.push({ sender: 'user', text, time: now() })
  const typingId = Date.now()
  messages.value.push({ sender: 'bot', text: '', typing: true, id: typingId, time: '' })
  await nextTick()
  scrollToBottom()

  let replyReceived = false
  try {
    if (sessionStartPromise) await sessionStartPromise
    const res = await $fetch(`${endpoint}/api/lsuanimoaichat/chat/send/`, {
      method: 'POST',
      body: {
        session_id: sessionId.value,
        message: text,
      },
    })
    if (res.session_id) {
      sessionId.value = res.session_id
      if (feedbackPromptShown.value) rememberFeedbackPrompt()
      if (process.client) localStorage.setItem(sessionStorageKey, res.session_id)
      startPolling()
    }
    const tIdx = messages.value.findIndex(m => m.id === typingId)
    if (tIdx !== -1) messages.value.splice(tIdx, 1)
    messages.value.push({
      sender: 'bot',
      text: res.reply,
      time: now(),
      escalated: res.escalated,
      source: res.source || '',
      sources: officialSources(res.sources),
    })
    questionCount.value++
    replyReceived = true
    if (!isOpen.value || isMinimized.value || showFeedback.value) unread.value++
  } catch {
    const tIdx = messages.value.findIndex(m => m.id === typingId)
    if (tIdx !== -1) messages.value.splice(tIdx, 1)
    messages.value.push({
      sender: 'bot',
      text: "Sorry, I'm having trouble connecting right now. Please try again in a moment.",
      time: now(),
    })
  } finally {
    isSending.value = false
    await nextTick()
    scrollToBottom()
    recordChatActivity()
    if (replyReceived) maybePromptFeedback('questions')
  }
}

const handleEnter = (e) => {
  if (!e.shiftKey) sendMessage()
}

const scrollToBottom = () => {
  if (chatBodyRef.value) {
    chatBodyRef.value.scrollTop = chatBodyRef.value.scrollHeight
  }
}


// ─── AI SOURCE LABEL ──────────────────────────────────────────────────
const sourceLabel = (src) => {
  if (!src) return null
  if (src === 'ai_unavailable') return { icon: 'fa fa-triangle-exclamation', text: 'AI temporarily unavailable', cls: 'text-amber-700 border-amber-200 bg-amber-50' }
  if (['greeting', 'thanks', 'conversation', 'confidential_request'].includes(src)) return { icon: 'fa fa-comments', text: 'AInimo', cls: 'text-emerald-700 border-emerald-200 bg-emerald-50' }
  if (src === 'conversation_fallback') return { icon: 'fa fa-book-open', text: 'Reference answer', cls: 'text-emerald-700 border-emerald-200 bg-emerald-50' }
  if (src === 'communication_policy') return { icon: 'fa fa-comments', text: 'Lasallian Reminder', cls: 'text-emerald-700 border-emerald-200 bg-emerald-50' }
  if (['google_adk', 'website', 'website_links'].includes(src)) return { icon: 'fa fa-globe', text: 'LSU Website', cls: 'text-emerald-700 border-emerald-200 bg-emerald-50' }
  if (src === 'google_adk_faq') return { icon: 'fa fa-clipboard-check', text: 'LSU FAQs', cls: 'text-emerald-700 border-emerald-200 bg-emerald-50' }
  if (src === 'gemini')        return { icon: 'fa fa-wand-magic-sparkles',  text: 'Gemini AI',        cls: 'text-blue-600 border-blue-200 bg-blue-50' }
  if (src === 'faq_exact')     return { icon: 'fa fa-clipboard-check',      text: 'FAQ Match',         cls: 'text-emerald-700 border-emerald-200 bg-emerald-50' }
  if (src === 'faq_fuzzy')     return { icon: 'fa fa-magnifying-glass',     text: 'Related FAQ',       cls: 'text-amber-700 border-amber-200 bg-amber-50' }
  if (src === 'computed')      return { icon: 'fa fa-calculator',           text: 'Auto-Computed',     cls: 'text-purple-700 border-purple-200 bg-purple-50' }
  if (src === 'human_request') return { icon: 'fa fa-user-tie',             text: 'Escalated to Staff', cls: 'text-rose-600 border-rose-200 bg-rose-50' }
  if (src === 'fallback')      return { icon: 'fa fa-envelope',             text: 'Contact MCC',        cls: 'text-rose-600 border-rose-200 bg-rose-50' }
  return null
}

// ─── RENDER TEXT ──────────────────────────────────────────────────────
const officialSources = (sources) => {
  if (!Array.isArray(sources)) return []
  return sources.filter(source => {
    try {
      const url = new URL(source.url)
      return url.protocol === 'https:' && ['lsu.edu.ph', 'www.lsu.edu.ph'].includes(url.hostname) &&
        !url.username && !url.password && !url.port
    } catch { return false }
  }).slice(0, 5)
}

const renderText = (text, aiReply = true) => {
  if (!text) return ''
  const escaped = (aiReply ? normalizeAnimoReply(text) : String(text))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

  return escaped
    .replace(/`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\[([^\]\n]+)\]\((https?:\/\/[^\s<>]+)\)|(https?:\/\/[^\s<]+)/g,
      (_, code, bold, italic, label, link, bareUrl) => {
        if (code !== undefined) return `<code class="bg-emerald-50 text-emerald-800 text-xs px-1 rounded font-mono">${code}</code>`
        if (bold !== undefined) return `<strong>${bold}</strong>`
        if (italic !== undefined) return `<em>${italic}</em>`
        const url = link || bareUrl
        return `<a href="${url}" target="_blank" rel="noopener noreferrer" class="underline text-emerald-600 hover:text-emerald-800 break-all font-semibold">${label || url}</a>`
      })
    .replace(/\n/g, '<br>')
    .replace(/•/g, '&bull;')
}

onUnmounted(() => {
  stopPolling()
  stopFeedbackIdleTimer()
  if (process.client) {
    for (const event of feedbackActivityEvents) document.removeEventListener(event, recordChatActivity, true)
    document.removeEventListener('visibilitychange', onFeedbackVisibilityChange)
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerUp)
    window.removeEventListener('pointermove', onBoxPointerMove)
    window.removeEventListener('pointerup', onBoxPointerUp)
    window.removeEventListener('pointercancel', onBoxPointerUp)
    window.removeEventListener('pointermove', onFabPointerMove)
    window.removeEventListener('pointerup', onFabPointerUp)
    window.removeEventListener('pointercancel', onFabPointerUp)
    window.removeEventListener('resize', onWindowResize)
  }
})
</script>

<template>
  <!-- ── ROOT WRAPPER ───────────────────────────────────────────────── -->
  <div class="font-sans">

    <!-- ── DRAGGABLE FAB + INTRO SPEECH BUBBLE (Movable anywhere) ──── -->
    <div
      v-if="!isOpen"
      ref="fabRef"
      class="fixed z-[99990] touch-none select-none pointer-events-auto"
      :style="fabStyle"
      @pointerdown="startFabDrag"
    >
      <!-- ── INTRO SPEECH BUBBLE ────────────────────────────────────── -->
      <Transition
        enter-active-class="transition duration-300 ease-out"
        enter-from-class="opacity-0 -translate-y-2 scale-95"
        leave-active-class="transition duration-200 ease-in"
        leave-to-class="opacity-0 -translate-y-2 scale-95"
      >
        <div
          v-if="showIntro"
          :class="[
            'absolute pointer-events-auto filter drop-shadow-lg cursor-pointer group z-50',
            fabIsNearTop ? 'top-full mt-3' : 'bottom-full mb-3',
            fabIsOnLeft ? 'left-0' : 'right-0'
          ]"
          @click="openChat"
        >
          <!-- Speech Bubble Card -->
          <div class="relative bg-white border border-emerald-500 text-slate-800 px-3.5 py-2.5 shadow-xl flex items-center gap-2.5 whitespace-nowrap transition-transform duration-200 group-hover:-translate-y-0.5 rounded-xl">
            <i class="fa fa-comment-dots text-emerald-600 text-base leading-none"></i>
            <div class="text-xs sm:text-sm font-bold text-slate-800 flex items-center gap-1.5">
              <span>Hi! Ask me anything about LSU</span>
              <span class="text-[10px] text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded font-mono font-semibold hidden sm:inline-block">AI</span>
            </div>
            <button
              type="button"
              class="w-5 h-5 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600 flex items-center justify-center transition-colors cursor-pointer border-0 bg-transparent ml-0.5"
              aria-label="Dismiss message"
              @click.stop="showIntro = false"
            >
              <i class="fa fa-times text-[10px]"></i>
            </button>
            <!-- Speech bubble triangle tail pointing to button -->
            <div
              :class="[
                'absolute w-3 h-3 bg-white rotate-45 border-emerald-500/30',
                fabIsNearTop ? '-top-1.5 border-l border-t' : '-bottom-1.5 border-r border-b',
                fabIsOnLeft ? 'left-5' : 'right-5'
              ]"
            ></div>
          </div>
        </div>
      </Transition>

      <!-- ── FLOATING ACTION BUTTON (FAB) — Movable & Responsive ────── -->
      <div :class="['relative pointer-events-auto', !isDraggingFab && 'animo-float']">
        <!-- Sonar ring — smaller on mobile -->
        <span class="absolute -inset-1 sm:-inset-2 rounded-full bg-emerald-400/30 animo-ring pointer-events-none"></span>
        <!-- Ambient glow -->
        <span class="absolute -inset-0.5 sm:-inset-1 rounded-full bg-emerald-500/25 blur-lg animate-pulse pointer-events-none"></span>

        <!-- Tooltip wrapper -->
        <div class="group relative">
          <!-- Tooltip (flips below if near top) -->
          <div
            :class="[
              'pointer-events-none absolute right-1/2 translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity duration-200 z-50',
              fabIsNearTop ? '-bottom-11' : '-top-11'
            ]"
          >
            <div v-if="fabIsNearTop" class="w-2 h-2 bg-slate-900 rotate-45 mx-auto -mb-1"></div>
            <div class="bg-slate-900 text-white text-[11px] font-bold px-2.5 py-1.5 rounded-lg whitespace-nowrap shadow-lg flex items-center gap-1.5">
              <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
              AInimo
            </div>
            <div v-if="!fabIsNearTop" class="w-2 h-2 bg-slate-900 rotate-45 mx-auto -mt-1"></div>
          </div>

          <!-- Main messenger-sized circle button — responsive & draggable -->
          <button
            type="button"
            :class="[
              'relative w-[80px] h-[80px] lg:w-[120px] lg:h-[120px] rounded-full border-[5px] border-green-700 flex items-center justify-center shadow-[0_8px_30px_rgba(5,150,105,0.55)] hover:scale-105 active:scale-95 transition-transform duration-200 overflow-hidden animo-sheen-wrap',
              isDraggingFab ? 'cursor-grabbing scale-105' : 'cursor-grab'
            ]"
            aria-label="Open AInimo (drag to move)"
            @click="onFabClick"
          >
            <img
              :src="agentGender ? agentAvatar : FEMALE_AGENT"
              alt="AInimo AI agent"
              draggable="false"
              class="w-full h-full object-cover pointer-events-none select-none"
            />
            <!-- Sheen sweep -->
            <span class="animo-sheen pointer-events-none absolute inset-0"></span>

          </button>
          <!-- Keep the badge outside the clipped circular button. -->
          <span v-if="unread > 0" class="unread-response-badge" role="status" aria-live="polite" :aria-label="unreadDescription">
            {{ unreadLabel }}
          </span>

          <!-- Drag hint — hidden on small screens to save space -->
          <div class="mt-1.5 hidden sm:flex justify-center pointer-events-none">
            <span class="bg-emerald-700 text-white text-[9px] font-black tracking-wide px-2 py-0.5 rounded-full shadow-md animate-pulse">
              Drag Me
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- ── CHAT WINDOW CONTAINER (Draggable & Resizable) ────────────── -->
    <div
      class="fixed right-0 bottom-0 sm:right-5 sm:bottom-6 z-[99990] pointer-events-none"
      :style="boxContainerStyle"
    >
      <Transition
        enter-active-class="transition duration-300 ease-out"
        enter-from-class="opacity-0 translate-y-4 scale-95"
        leave-active-class="transition duration-200 ease-in"
        leave-to-class="opacity-0 translate-y-4 scale-95"
      >
        <div
          v-if="isOpen"
          ref="boxRef"
          class="pointer-events-auto relative bg-white shadow-[0_20px_60px_rgba(0,0,0,.25)] flex flex-col border border-emerald-500/20 overflow-visible select-auto rounded-t-2xl sm:rounded-t-3xl"
          :style="boxStyle"
        >
        <!-- ── RESIZE HANDLES (desktop & mobile touch) ──────────── -->
        <template v-if="!isMinimized">
          <!-- Top Border Resize Handle -->
          <div
            class="absolute top-0 left-7 right-7 h-2.5 cursor-ns-resize z-40 hover:bg-emerald-400/20 transition-colors touch-none"
            title="Drag to resize height"
            @pointerdown="startResize($event, 'n')"
          ></div>
          <!-- Left Border Resize Handle -->
          <div
            class="absolute top-7 bottom-0 left-0 w-2.5 cursor-ew-resize z-40 hover:bg-emerald-400/20 transition-colors touch-none"
            title="Drag to resize width"
            @pointerdown="startResize($event, 'w')"
          ></div>
          <!-- Right Border Resize Handle -->
          <div
            class="absolute top-7 bottom-0 right-0 w-2.5 cursor-ew-resize z-40 hover:bg-emerald-400/20 transition-colors touch-none"
            title="Drag to resize width"
            @pointerdown="startResize($event, 'e')"
          ></div>
          <!-- Top-Left Corner Resize Grip Handle -->
          <div
            class="flex absolute top-0 left-0 w-7 h-7 cursor-nwse-resize z-50 items-center justify-center group touch-none"
            title="Drag corner to resize width and height"
            @pointerdown="startResize($event, 'nw')"
          >
            <div class="w-3 h-3 border-t-2 border-l-2 border-white/40 group-hover:border-white transition-all rounded-tl-md group-hover:scale-110"></div>
          </div>
          <!-- Top-Right Corner Resize Grip Handle -->
          <div
            class="flex absolute top-0 right-0 w-7 h-7 cursor-nesw-resize z-50 items-center justify-center group touch-none"
            title="Drag corner to resize width and height"
            @pointerdown="startResize($event, 'ne')"
          >
            <div class="w-3 h-3 border-t-2 border-r-2 border-white/40 group-hover:border-white transition-all rounded-tr-md group-hover:scale-110"></div>
          </div>
        </template>
        <!-- ── HEADER (Draggable on mobile & desktop) ─────────────── -->
        <div
          :class="[
            'relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 px-3 py-3 sm:pl-20 sm:pr-4 sm:pt-6 sm:pb-3 bg-gradient-to-r from-emerald-800 via-emerald-700 to-teal-700 flex-shrink-0 select-none shadow-sm rounded-t-2xl sm:rounded-t-3xl touch-none',
            isMaximized ? 'cursor-default' : (isDraggingBox ? 'cursor-grabbing' : 'cursor-grab')
          ]"
          @pointerdown="startBoxDrag"
          @dblclick="toggleMaximize"
        >
          <div class="flex items-center gap-2.5 sm:block min-w-0">
            <!-- Agent avatar — inline on mobile (never clipped), oversized overlapping on desktop -->
            <div class="relative flex-shrink-0 sm:absolute sm:-top-10 sm:-left-20 z-20">
              <div class="relative w-10 h-10 sm:w-[120px] sm:h-[120px] rounded-full border-2 sm:border-[3px] border-white overflow-hidden shadow-lg sm:shadow-2xl ring-2 sm:ring-4 ring-emerald-400/40">
                <img :src="agentAvatar" alt="LSU Agent" class="w-full h-full object-cover" />
              </div>
              <span v-if="unread > 0" class="unread-response-badge" role="status" aria-live="polite" :aria-label="unreadDescription">
                {{ unreadLabel }}
              </span>
              <!-- Online dot -->
              <span class="absolute bottom-0 right-0 sm:bottom-1.5 sm:right-0.5 w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 rounded-full bg-emerald-400 border-2 border-white z-20">
                <span class="absolute inset-0 rounded-full bg-emerald-300 animate-ping opacity-70"></span>
              </span>
            </div>

            <div class="min-w-0">
              <div class="text-white text-xl sm:text-3xl font-black leading-none text-left flex items-center gap-1.5 sm:-ml-7">
                <span class="inline-flex items-center gap-0.5 tracking-tight" aria-label="AInimo"><span class="rounded bg-amber-200 px-1 py-0.5 text-[1em] font-black leading-none text-emerald-950 shadow-sm">AI</span><span class="font-black">nimo</span></span>
                <span v-if="isFetching" class="w-1.5 h-1.5 rounded-full bg-emerald-200 animate-ping flex-shrink-0" title="Syncing"></span>
              </div>
            </div>
          </div>

          <!-- Header Action Buttons -->
          <div class="flex items-center gap-1 flex-shrink-0">
            <!-- Reset / New Chat -->
            <button
              type="button"
              class="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 text-white border-0 cursor-pointer flex items-center justify-center text-xs transition-colors"
              title="Reset Chat / New Conversation"
              @click="promptResetChat"
            >
              <i class="fa fa-rotate-right"></i>
            </button>
            <!-- Change Agent -->
            <button
              type="button"
              class="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 text-white border-0 cursor-pointer flex items-center justify-center text-xs transition-colors"
              title="Switch AI Agent"
              @click="showAgentPick = true; openChatView()"
            >
              <i class="fa fa-user-astronaut"></i>
            </button>
            <!-- Maximize / Restore -->
            <button
              type="button"
              class="flex w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 text-white border-0 cursor-pointer items-center justify-center text-xs transition-colors"
              :title="isMaximized ? 'Restore Size' : 'Maximize Chat'"
              @click="toggleMaximize"
            >
              <i :class="['fa', isMaximized ? 'fa-compress' : 'fa-expand']"></i>
            </button>
            <!-- Minimize toggle -->
            <button
              type="button"
              class="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 text-white border-0 cursor-pointer flex items-center justify-center text-xs transition-colors"
              :title="isMinimized ? 'Expand' : 'Minimize'"
              @click="toggleMin"
            >
              <i :class="['fa', isMinimized ? 'fa-chevron-up' : 'fa-minus']"></i>
            </button>
            <!-- Close -->
            <button
              type="button"
              class="w-7 h-7 rounded-lg bg-white/15 hover:bg-rose-600 text-white border-0 cursor-pointer flex items-center justify-center text-xs transition-colors"
              title="Close Chat"
              @click="closeChat"
            >
              <i class="fa fa-times"></i>
            </button>
          </div>
          <aside v-if="!isMinimized" aria-label="Data privacy disclaimer" class="col-span-2 mt-1 ml-[50px] sm:-ml-7 rounded-md border border-amber-200 border-l-2 border-l-amber-400 bg-amber-50 px-2 py-1 text-left text-amber-950">
            <div class="flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide leading-none">
              <i class="fa fa-shield-halved text-amber-700" aria-hidden="true"></i>
              <span>Privacy disclaimer</span>
            </div>
            <p class="mt-0.5 mb-0 text-[10px] leading-none">
              Please <strong class="font-semibold">do not share sensitive or personal information</strong> (e.g Name, ID Number, Address, Email, Bank Accounts, etc.)
            </p>
          </aside>
        </div>

        <!-- ── BODY (hidden when minimized) ───────────────────────── -->
        <template v-if="!isMinimized">

          <div class="flex flex-shrink-0 items-center gap-1 border-b border-slate-100 bg-white px-3 py-1.5" aria-label="AInimo sections">
            <button type="button" :aria-pressed="!showFeedback" :class="['flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors', !showFeedback ? 'bg-emerald-100 text-emerald-900' : 'text-slate-500 hover:bg-slate-50']" @click="openChatView">
              <i class="fa fa-comments" aria-hidden="true"></i> Chat
              <span v-if="showFeedback && unread > 0" class="rounded-full bg-emerald-700 px-1.5 text-[10px] text-white">{{ unreadLabel }}</span>
            </button>
            <button ref="feedbackTabRef" type="button" :aria-pressed="showFeedback" :class="['flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors', showFeedback ? 'bg-emerald-100 text-emerald-900' : 'text-slate-500 hover:bg-slate-50']" @click="openFeedback">
              <i class="fa fa-star" aria-hidden="true"></i> {{ showFeedback ? 'Please Rate us' : 'Website feedback' }}
            </button>
          </div>

          <UniversityFeedbackWidget v-if="showFeedback" v-model:draft="feedbackDraft" @close="openChatView" />

          <!-- AGENT PICKER ─────────────────────────────────────────────── -->
          <div v-else-if="showAgentPick" class="flex flex-col items-center gap-4 px-5 py-8 flex-1 bg-white overflow-y-auto text-center">
            <div class="text-base font-black text-slate-800">Choose Your Preferred AI Agent</div>
           

            <div class="grid grid-cols-2 gap-3 w-full mt-1">
              <!-- Female Agent -->
              <button
                type="button"
                class="group flex flex-col items-center gap-2 p-3 rounded-2xl border-2 border-emerald-100 hover:border-emerald-500 bg-emerald-50 hover:bg-emerald-50 transition-all cursor-pointer"
                @click="pickAgent('female')"
              >
                <div class="w-20 h-20 rounded-full overflow-hidden border-2 border-white shadow-md group-hover:scale-105 transition-transform">
                  <img :src="FEMALE_AGENT" alt="Female Agent" class="w-full h-full object-cover" />
                </div>
                <span class="text-xs font-bold text-emerald-800">Female Agent</span>
                <span class="text-[10px] text-slate-500">She / Her</span>
              </button>

              <!-- Male Agent -->
              <button
                type="button"
                class="group flex flex-col items-center gap-2 p-3 rounded-2xl border-2 border-emerald-100 hover:border-emerald-500 bg-emerald-50 hover:bg-emerald-50 transition-all cursor-pointer"
                @click="pickAgent('male')"
              >
                <div class="w-20 h-20 rounded-full overflow-hidden border-2 border-white shadow-md group-hover:scale-105 transition-transform">
                  <img :src="MALE_AGENT" alt="Male Agent" class="w-full h-full object-cover" />
                </div>
                <span class="text-xs font-bold text-emerald-800">Male Agent</span>
                <span class="text-[10px] text-slate-500">He / Him</span>
              </button>
            </div>

            <p class="text-[10px] text-slate-400 mt-1">You can change this anytime from the settings.</p>
          </div>

          <!-- CHAT MESSAGES ────────────────────────────────────────── -->
          <div
            v-if="!showAgentPick && !showFeedback"
            ref="chatBodyRef"
            class="flex-1 overflow-y-auto px-3.5 py-3 flex flex-col gap-2.5 bg-slate-50/70 scroll-smooth min-h-[280px]"
            style="scrollbar-width: thin; scrollbar-color: #cbd5e1 transparent;"
          >
            <div
              v-for="(msg, idx) in messages"
              :key="msg.id || idx"
              :class="['flex items-end gap-1.5', msg.sender === 'user' ? 'flex-row-reverse' : 'flex-row']"
            >
              <!-- Bot / Staff avatar -->
              <div
                v-if="msg.sender !== 'user'"
                class="w-8 h-8 rounded-full overflow-hidden border border-emerald-200 bg-emerald-700 text-white text-[10px] font-bold flex items-center justify-center flex-shrink-0 shadow-sm"
                :title="publicSenderLabel(msg)"
                :aria-label="publicSenderLabel(msg)"
              >
                {{ msg.sender === 'human' ? 'TS' : 'AI' }}
              </div>

              <!-- Message Bubble -->
              <div
                :class="[
                  'max-w-[82%] px-3.5 py-2.5 rounded-2xl text-[13px] leading-relaxed relative text-left shadow-xs',
                  msg.sender === 'user'
                    ? 'bg-gradient-to-br from-emerald-700 via-emerald-600 to-teal-600 text-white rounded-br-sm shadow-[0_2px_8px_rgba(5,150,105,0.25)]'
                    : 'bg-white border border-slate-200/90 text-slate-800 rounded-bl-sm'
                ]"
              >
                <!-- Public sender label -->
                <div v-if="msg.sender !== 'user' && !msg.typing" class="text-[11px] font-bold text-emerald-700 mb-2 border-b border-emerald-100 pb-1">
                  {{ publicSenderLabel(msg) }}
                </div>

                <!-- Typing indicator -->
                <div v-if="msg.reply_to && !msg.typing" class="mb-2 border-l-[3px] border-emerald-600 rounded bg-emerald-50 px-2.5 py-2 text-slate-600 text-xs">
                  <div class="font-semibold text-emerald-800 mb-1">Replying to your message</div>
                  <div class="line-clamp-2 whitespace-pre-wrap break-words">{{ msg.reply_to.message }}</div>
                </div>
                <div v-if="msg.typing" class="flex gap-1.5 items-center py-1 px-1">
                  <span class="w-2 h-2 bg-emerald-600/60 rounded-full animate-bounce" style="animation-delay:0ms"></span>
                  <span class="w-2 h-2 bg-emerald-600/60 rounded-full animate-bounce" style="animation-delay:150ms"></span>
                  <span class="w-2 h-2 bg-emerald-600/60 rounded-full animate-bounce" style="animation-delay:300ms"></span>
                </div>

                <!-- Text content -->
                <div v-else class="break-words" v-html="renderText(msg.text, msg.sender === 'bot')"></div>

                <div v-if="msg.sender === 'bot' && msg.sources?.length" class="mt-2 pt-2 border-t border-emerald-100 text-[11px]">
                  <div class="font-semibold text-emerald-800 mb-1">{{ msg.source === 'website_links' ? 'Related LSU pages' : 'Official LSU sources' }}</div>
                  <a v-for="source in msg.sources" :key="source.url" :href="source.url" target="_blank" rel="noopener noreferrer"
                     class="block underline text-emerald-700 hover:text-emerald-900 break-words mb-1">
                    {{ source.title || source.url }} <i class="fa fa-external-link text-[9px]" aria-hidden="true"></i>
                  </a>
                </div>

                <!-- Escalated notice -->
                <div
                  v-if="msg.escalated"
                  class="flex items-center gap-1.5 mt-2 pt-2 border-t border-sky-100 text-sky-700 text-[11px] font-medium"
                >
                  <i class="fa fa-envelope text-xs text-sky-500"></i>
                  <span>Our staff has been notified and will follow up via email.</span>
                </div>

                <!-- AI Source badge -->
                <div
                  v-if="msg.sender === 'bot' && !msg.typing && sourceLabel(msg.source)"
                  :class="['inline-flex items-center gap-1.5 mt-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold border', sourceLabel(msg.source).cls]"
                >
                  <i :class="[sourceLabel(msg.source).icon, 'text-[10px]']"></i>
                  <span>{{ sourceLabel(msg.source).text }}</span>
                </div>

                <!-- Time -->
                <div
                  v-if="msg.time"
                  :class="['text-[10px] mt-1 text-right', msg.sender === 'user' ? 'text-emerald-100/80' : 'text-slate-400']"
                >{{ msg.time }}</div>
              </div>
            </div>


          </div>

          <!-- ── MAIN MENU PANEL ──────────────────────────────────── -->
          <Transition
            enter-active-class="transition duration-200 ease-out"
            enter-from-class="opacity-0 translate-y-2"
            leave-active-class="transition duration-150 ease-in"
            leave-to-class="opacity-0 translate-y-2"
          >
            <div v-if="showMenu && !showAgentPick && !showFeedback" class="flex-shrink-0 border-t border-emerald-500/30 bg-white shadow-[0_-8px_24px_rgba(0,0,0,.08)]">
              <!-- Panel header -->
              <div class="flex items-center gap-2 px-3.5 py-2.5 bg-gradient-to-r from-emerald-50 to-teal-50 border-b border-emerald-100">
                <img :src="LSU_SEAL" alt="LSU" class="w-6 h-6 object-contain flex-shrink-0" />
                <div class="flex-1 min-w-0">
                  <div class="text-xs font-bold text-emerald-900">Chat options</div>
                  <div class="text-[10px] text-slate-500">Manage your conversation</div>
                </div>
                <button
                  type="button"
                  class="w-6 h-6 rounded-md bg-emerald-100 hover:bg-emerald-200 text-emerald-800 border-0 cursor-pointer flex items-center justify-center text-xs transition-colors flex-shrink-0"
                  @click="showMenu = false"
                >
                  <i class="fa fa-times"></i>
                </button>
              </div>
              <!-- Menu items -->
              <div class="flex flex-col max-h-[190px] overflow-y-auto" style="scrollbar-width:thin;">
                <button type="button" class="flex w-full items-center justify-between border-0 border-b border-slate-100 bg-transparent px-4 py-2.5 text-left text-xs font-semibold text-emerald-800 hover:bg-emerald-50" @click="openFeedback">
                  <span class="flex items-center gap-2"><i class="fa fa-star" aria-hidden="true"></i> Website feedback</span>
                  <i class="fa fa-chevron-right text-[10px]" aria-hidden="true"></i>
                </button>
                <!-- Reset Chat from menu -->
                <button
                  type="button"
                  class="flex items-center justify-between px-4 py-2.5 border-0 border-t border-slate-100 bg-slate-50/80 hover:bg-rose-50 text-slate-600 hover:text-rose-600 text-xs font-semibold text-left cursor-pointer transition-colors w-full"
                  @click="promptResetChat"
                >
                  <span class="flex items-center gap-2">
                    <i class="fa fa-rotate-right text-xs text-slate-400"></i>
                    <span>Reset Chat / New Conversation</span>
                  </span>
                  <i class="fa fa-chevron-right text-[10px] text-slate-400"></i>
                </button>
                <!-- Delete Chat History (permanently removes from database) -->
                <button
                  type="button"
                  class="flex items-center justify-between px-4 py-2.5 border-0 border-t border-slate-100 bg-slate-50/80 hover:bg-rose-50 text-slate-600 hover:text-rose-700 text-xs font-semibold text-left cursor-pointer transition-colors w-full"
                  @click="promptDeleteChat"
                >
                  <span class="flex items-center gap-2">
                    <i class="fa fa-trash-can text-xs text-rose-400"></i>
                    <span>Delete Chat History</span>
                  </span>
                  <i class="fa fa-chevron-right text-[10px] text-slate-400"></i>
                </button>
              </div>
            </div>
          </Transition>

          <!-- ── INPUT ROW ─────────────────────────────────────────── -->
          <div v-if="!showAgentPick && !showFeedback" class="flex items-end border-t border-slate-200 bg-white flex-shrink-0 relative">
            <!-- Main menu toggle button -->
            <button
              type="button"
              :class="[
                'w-11 self-stretch border-0 border-r border-slate-200 flex items-center justify-center text-base transition-colors flex-shrink-0 cursor-pointer',
                showMenu
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-slate-50 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700'
              ]"
              title="Chat options"
              @click="toggleMenu"
            >
              <i class="fa fa-ellipsis text-sm"></i>
            </button>

            <!-- Textarea + send -->
            <div class="flex items-end gap-2 px-2.5 py-2 flex-1">
              <textarea
                v-model="inputText"
                class="flex-1 border border-slate-200 rounded-xl px-3 py-2 text-xs sm:text-sm resize-none outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 transition-all bg-slate-50/80 focus:bg-white max-h-20 font-sans disabled:opacity-50 text-slate-900 leading-snug"
                placeholder="Ask me anything about LSU…"
                rows="1"
                maxlength="500"
                :disabled="isSending"
                @keydown.enter.exact.prevent="handleEnter"
              ></textarea>
              <button
                type="button"
                :class="[
                  'w-9 h-9 rounded-xl flex items-center justify-center text-sm border-0 transition-all flex-shrink-0 shadow-xs',
                  inputText.trim() && !isSending
                    ? 'bg-gradient-to-br from-emerald-700 to-emerald-600 text-white cursor-pointer hover:opacity-95 hover:scale-105 active:scale-95'
                    : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                ]"
                :disabled="!inputText.trim() || isSending"
                @click="sendMessage"
              >
                <i v-if="isSending" class="fa fa-spinner fa-spin"></i>
                <i v-else class="fa fa-paper-plane text-xs"></i>
              </button>
            </div>
          </div>

          <!-- Credit stays at the bottom of the chat. -->
          <div class="px-3 py-1.5 text-center text-[10px] text-slate-400 border-t border-slate-100 bg-white flex-shrink-0">
            Powered by <strong class="text-emerald-700">NPCC</strong> · La Salle University Ozamiz, Inc.
          </div>

        </template>

        <!-- ── RESET CONFIRMATION MODAL ───────────────────────────── -->
        <Transition
          enter-active-class="transition duration-150 ease-out"
          enter-from-class="opacity-0 scale-95"
          leave-active-class="transition duration-100 ease-in"
          leave-to-class="opacity-0 scale-95"
        >
          <div
            v-if="showResetConfirm"
            class="absolute inset-0 bg-slate-900/60 backdrop-blur-[2px] z-50 flex items-center justify-center p-4"
          >
            <div class="bg-white rounded-2xl p-5 shadow-2xl max-w-[320px] w-full text-center border border-slate-100">
              <div class="w-12 h-12 mx-auto rounded-full bg-rose-50 text-rose-600 flex items-center justify-center text-lg mb-3 shadow-inner">
                <i class="fa fa-rotate-right"></i>
              </div>
              <div class="text-sm font-black text-slate-800">Start New Conversation?</div>
              <p class="text-xs text-slate-500 mt-1.5 mb-4 leading-relaxed">
                This will clear your current conversation history and start a fresh session with AInimo.
              </p>
              <div class="flex gap-2">
                <button
                  type="button"
                  class="flex-1 py-2 px-3 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer border-0"
                  @click="cancelResetChat"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  class="flex-1 py-2 px-3 text-xs font-bold text-white bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-700 hover:to-rose-600 rounded-xl transition-all cursor-pointer border-0 shadow-md"
                  @click="confirmResetChat"
                >
                  Reset Chat
                </button>
              </div>
            </div>
          </div>
        </Transition>

        <!-- ── DELETE CHAT CONFIRMATION MODAL ──────────────────────── -->
        <Transition
          enter-active-class="transition duration-150 ease-out"
          enter-from-class="opacity-0 scale-95"
          leave-active-class="transition duration-100 ease-in"
          leave-to-class="opacity-0 scale-95"
        >
          <div
            v-if="showDeleteConfirm"
            class="absolute inset-0 bg-slate-900/60 backdrop-blur-[2px] z-50 flex items-center justify-center p-4"
          >
            <div class="bg-white rounded-2xl p-5 shadow-2xl max-w-[320px] w-full text-center border border-slate-100">
              <div class="w-12 h-12 mx-auto rounded-full bg-rose-100 text-rose-600 flex items-center justify-center text-lg mb-3 shadow-inner">
                <i class="fa fa-trash-can"></i>
              </div>
              <div class="text-sm font-black text-slate-800">Delete Chat History?</div>
              <p class="text-xs text-slate-500 mt-1.5 mb-4 leading-relaxed">
                This will <strong class="text-rose-600">permanently delete</strong> all your messages from our system. This action cannot be undone.
              </p>
              <div class="flex gap-2">
                <button
                  type="button"
                  class="flex-1 py-2 px-3 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer border-0"
                  @click="cancelDeleteChat"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  class="flex-1 py-2 px-3 text-xs font-bold text-white bg-gradient-to-r from-rose-700 to-rose-600 hover:from-rose-800 hover:to-rose-700 rounded-xl transition-all cursor-pointer border-0 shadow-md flex items-center justify-center gap-1.5"
                  :disabled="isDeleting"
                  @click="confirmDeleteChat"
                >
                  <i v-if="isDeleting" class="fa fa-spinner fa-spin text-[11px]"></i>
                  <i v-else class="fa fa-trash-can text-[11px]"></i>
                  Delete Forever
                </button>
              </div>
            </div>
          </div>
        </Transition>

      </div>
    </Transition>
    </div>
  </div>
</template>

<style scoped>
.unread-response-badge {
  position:absolute;
  top:-5px;
  right:-5px;
  z-index:40;
  display:flex;
  align-items:center;
  justify-content:center;
  box-sizing:border-box;
  width:30px;
  height:30px;
  border:3px solid #fff;
  border-radius:50%;
  background:#dc2626;
  color:#fff;
  font-size:12px;
  font-weight:800;
  font-variant-numeric:tabular-nums;
  line-height:1;
  box-shadow:0 2px 8px rgba(127,29,29,.35);
  pointer-events:none;
}
@media (min-width:640px) {
  .unread-response-badge { width:36px;height:36px;font-size:13px; }
}

@keyframes animo-float {
  0%, 100% { transform: translateY(0); }
  50%       { transform: translateY(-6px); }
}

@keyframes animo-ring {
  0%   { transform: scale(0.9); opacity: 0.6; }
  70%  { transform: scale(1.18); opacity: 0; }
  100% { transform: scale(1.18); opacity: 0; }
}

@keyframes animo-sheen {
  0%, 60% { transform: translateX(-160%) skewX(-18deg); }
  100%    { transform: translateX(260%) skewX(-18deg); }
}

.animo-float {
  animation: animo-float 3s ease-in-out infinite;
}
.animo-float:hover {
  animation-play-state: paused;
}

.animo-ring {
  animation: animo-ring 2.2s cubic-bezier(0, 0, 0.2, 1) infinite;
}

/* Sheen on the circular FAB */
.animo-sheen {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 50%;
  background: linear-gradient(90deg, transparent, rgba(255,255,255,0.3), transparent);
  animation: animo-sheen 4s ease-in-out infinite;
  border-radius: inherit;
  pointer-events: none;
}
</style>
