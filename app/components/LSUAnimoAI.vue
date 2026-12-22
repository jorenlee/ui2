<script setup>
import { ref, computed, nextTick, onMounted, onUnmounted } from 'vue'

const LSU_SEAL = 'https://lsu-media-styles.sgp1.digitaloceanspaces.com/Logos/University%20Seal/LSU%20Seal.PNG'
const FEMALE_AGENT = 'https://lsu-media-styles.sgp1.digitaloceanspaces.com/AIAgent/FemaleAgentProfile.jpg'
const MALE_AGENT   = 'https://lsu-media-styles.sgp1.digitaloceanspaces.com/AIAgent/MaleAgentProfile.jpg'

const config = useRuntimeConfig()
const endpoint = config.public.apiUrl.replace(/\/+$/, '')
const sessionStorageKey = `lsuanimoai_session:${endpoint}`

// ─── STATE ────────────────────────────────────────────────────────────
const isOpen      = ref(false)
const isMinimized = ref(false)
const showIntro   = ref(false)
const showMenu    = ref(false)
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

const visitorName  = ref('')
const visitorEmail = ref('')
const nameStep     = ref(false)

let pollTimer = null
let historyRevision = 0

// ─── QUICK REPLIES ────────────────────────────────────────────────────
const quickReplies = [
  { icon: 'fa fa-coins', label: 'Tuition fees', prompt: 'How much are your tuition fee/s?' },
  { icon: 'fa fa-calculator', label: 'Tuition computation', prompt: 'How is my full-semester tuition computed?' },
  { icon: 'fa fa-credit-card', label: 'Pay tuition', prompt: 'How can continuing students pay online?' },
  { icon: 'fa fa-bullhorn', label: 'MCC office', prompt: 'What is MCC?' },
  { icon: 'fa fa-shield-halved', label: 'Bank details & privacy', prompt: 'How should I send sensitive information or bank account details?' },
  { icon: 'fa fa-clipboard-list', label: 'Enrollment steps', prompt: 'What are the enrollment steps?' },
  { icon: 'fa fa-laptop', label: 'Online enrollment', prompt: 'Is there an online enrollment?' },
  { icon: 'fa fa-graduation-cap', label: 'Admission requirements', prompt: 'What are your admission requirements?' },
  { icon: 'fa fa-book-open', label: 'Subjects & programs', prompt: 'What college programs do you offer?' },
  { icon: 'fa fa-award', label: 'Scholarship programs', prompt: 'What scholarships do you offer?' },
  { icon: 'fa fa-phone', label: 'Contact information', prompt: 'How do I contact your offices?' },
  { icon: 'fa fa-calendar-days', label: 'Academic calendar', prompt: 'What is your schedule for events?' },
  { icon: 'fa fa-file-lines', label: 'Memorandum', prompt: 'Where can I find the memorandum here' },
  { icon: 'fa fa-bullhorn', label: 'Activity announcements', prompt: 'Was there an announcement about prescribed clothing colors this week?' },
  { icon: 'fa fa-building-columns', label: 'Campus services', prompt: 'How to get my school documents? (TOR/Diploma/Form 137 etc.)' },
  { icon: 'fa fa-file-lines', label: 'TOR & document requests', prompt: 'How do I request a Transcript of Records or TOR ?' },
  { icon: 'fa fa-hands-helping', label: 'Being Lasallian', prompt: 'How to be a Lasallian?' },
  { icon: 'fa fa-language', label: 'English at LSU', prompt: 'Is LSU English speaking?' },
  { icon: 'fa fa-receipt', label: 'Receipts & account balance', prompt: 'How do I contact the Finance Office?' },
  { icon: 'fa fa-book', label: 'Library & research', prompt: 'What library services are available?' },
  { icon: 'fa fa-list-check', label: 'Student policies', prompt: 'Where can I find student policies?' },
  { icon: 'fa fa-map-location-dot', label: 'Campus facilities', prompt: 'What facilities are available?' },
  { icon: 'fa fa-landmark', label: 'About LSU', prompt: 'Where can I learn about LSU history?' },
]

const now = () =>
  new Date().toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit' })

// ─── REAL-TIME FETCH / HISTORY ─────────────────────────────────────────
const publicSenderLabel = (msg) => msg.sender === 'human' ? 'Tech Support' : 'AI'

const clearMissingSession = () => {
  stopPolling()
  sessionId.value = ''
  messages.value = []
  unread.value = 0
  nameStep.value = true
  if (process.client) localStorage.removeItem(sessionStorageKey)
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
      if (res.visitor_name && !visitorName.value) visitorName.value = res.visitor_name
      if (res.visitor_email && !visitorEmail.value) visitorEmail.value = res.visitor_email
      if (Array.isArray(res.messages)) {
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

            if (mapped.length > nonTypingCount && (!isOpen.value || isMinimized.value)) {
              unread.value += mapped.slice(nonTypingCount).filter(message => message.sender === 'bot' || message.sender === 'human').length
            }

            await nextTick()
            scrollToBottom()
          }
        } else if (messages.value.length === 0 && !nameStep.value) {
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

  if (sessionId.value) {
    await fetchHistory()
    if (messages.value.length === 0 && !nameStep.value) {
      pushBotWelcome()
    }
  } else if (messages.value.length === 0) {
    nameStep.value = true
  }

  startPolling()
  await nextTick()
  scrollToBottom()
}

// Pick agent and proceed to chat
const pickAgent = async (gender) => {
  agentGender.value = gender
  if (process.client) localStorage.setItem('lsuanimoai_agent_gender', gender)
  showAgentPick.value = false

  if (sessionId.value) {
    await fetchHistory()
    if (messages.value.length === 0 && !nameStep.value) pushBotWelcome()
  } else if (messages.value.length === 0) {
    nameStep.value = true
  }

  startPolling()
  await nextTick()
  scrollToBottom()
}

const closeChat = () => {
  isOpen.value = false
  startPolling()
}

const toggleMin = () => {
  isMinimized.value = !isMinimized.value
  if (!isMinimized.value) {
    unread.value = 0
    startPolling()
    nextTick(scrollToBottom)
  }
}

const toggleMenu = () => {
  showMenu.value = !showMenu.value
}

const toggleNameStep = () => {
  nameStep.value = !nameStep.value
  showMenu.value = false
  if (!nameStep.value) {
    nextTick(scrollToBottom)
  }
}

// ─── RESET CHAT ───────────────────────────────────────────────────────
const promptResetChat = () => {
  if (isMinimized.value) isMinimized.value = false
  if (messages.value.length === 0) {
    confirmResetChat()
    return
  }
  showResetConfirm.value = true
}

const cancelResetChat = () => {
  showResetConfirm.value = false
}

// ─── DELETE CHAT HISTORY (removes from database) ──────────────────────
const promptDeleteChat = () => {
  if (isMinimized.value) isMinimized.value = false
  showDeleteConfirm.value = true
}

const cancelDeleteChat = () => {
  showDeleteConfirm.value = false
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
  nameStep.value = false
  showMenu.value = false
  sessionId.value = ''
  visitorName.value = ''
  visitorEmail.value = ''

  if (process.client) {
    localStorage.removeItem(sessionStorageKey)
  }

  // Start fresh — go back to name step
  nameStep.value = true
  isDeleting.value = false
}

const confirmResetChat = async () => {
  showResetConfirm.value = false
  stopPolling()
  isSending.value = false
  messages.value = []
  inputText.value = ''
  unread.value = 0
  nameStep.value = false
  showMenu.value = false
  sessionId.value = ''

  if (process.client) {
    localStorage.removeItem(sessionStorageKey)
  }

  try {
    const res = await $fetch(`${endpoint}/api/lsuanimoaichat/chat/start/`, {
      method: 'POST',
      body: {
        visitor_name: visitorName.value,
        visitor_email: visitorEmail.value,
      },
    })
    if (res?.session_id) {
      sessionId.value = res.session_id
      if (process.client) {
        localStorage.setItem(sessionStorageKey, res.session_id)
      }
    }
  } catch {}

  pushBotWelcome()
  startPolling()
  await nextTick()
  scrollToBottom()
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
  const firstName = visitorName.value.trim().split(/\s+/)[0]
  const n = firstName ? `, ${firstName}` : ''
  messages.value.push({
    sender: 'bot',
    text: `Hi${n}! Nice to meet you. I'm **LSU Animo Chat AI**, La Salle University's virtual assistant.\n\nWhat would you like to know about LSU today? You can ask about admissions, enrollment, tuition, scholarships, or campus services.\n\nType your question or choose a topic below. I'm here to help!`,
    source: 'greeting',
    time: now(),
  })
}

// ─── NAME STEP ────────────────────────────────────────────────────────
const startSession = async () => {
  const isUpdating = messages.value.length > 0
  nameStep.value = false
  try {
    const res = await $fetch(`${endpoint}/api/lsuanimoaichat/chat/start/`, {
      method: 'POST',
      body: {
        session_id: sessionId.value,
        visitor_name: visitorName.value,
        visitor_email: visitorEmail.value,
      },
    })
    sessionId.value = res.session_id
    if (process.client) localStorage.setItem(sessionStorageKey, res.session_id)
  } catch {}
  if (!isUpdating && messages.value.length === 0) {
    pushBotWelcome()
  }
  startPolling()
  await nextTick()
  scrollToBottom()
}

const skipNameStep = async () => {
  nameStep.value = false
  try {
    const res = await $fetch(`${endpoint}/api/lsuanimoaichat/chat/start/`, { method: 'POST', body: {} })
    sessionId.value = res.session_id
    if (process.client) localStorage.setItem(sessionStorageKey, res.session_id)
  } catch {}
  pushBotWelcome()
  startPolling()
  await nextTick()
  scrollToBottom()
}

// ─── SEND MESSAGE ─────────────────────────────────────────────────────
const sendMessage = async () => {
  const text = inputText.value.trim()
  if (!text || isSending.value) return
  isSending.value = true
  historyRevision++
  inputText.value = ''
  showMenu.value = false

  messages.value.push({ sender: 'user', text, time: now() })
  const typingId = Date.now()
  messages.value.push({ sender: 'bot', text: '', typing: true, id: typingId, time: '' })
  await nextTick()
  scrollToBottom()

  try {
    const res = await $fetch(`${endpoint}/api/lsuanimoaichat/chat/send/`, {
      method: 'POST',
      body: {
        session_id: sessionId.value,
        message: text,
        visitor_name: visitorName.value,
        visitor_email: visitorEmail.value,
      },
    })
    if (res.session_id) {
      sessionId.value = res.session_id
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
    if (!isOpen.value || isMinimized.value) unread.value++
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

const sendQuick = (item) => {
  showMenu.value = false
  const text = typeof item === 'object' && item ? (item.prompt || item.label) : String(item)
  inputText.value = text
  sendMessage()
}

// ─── AI SOURCE LABEL ──────────────────────────────────────────────────
const sourceLabel = (src) => {
  if (!src) return null
  if (src === 'ai_unavailable') return { icon: 'fa fa-triangle-exclamation', text: 'AI temporarily unavailable', cls: 'text-amber-700 border-amber-200 bg-amber-50' }
  if (['greeting', 'thanks', 'conversation'].includes(src)) return { icon: 'fa fa-comments', text: 'Animo AI', cls: 'text-emerald-700 border-emerald-200 bg-emerald-50' }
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

const renderText = (text) => {
  if (!text) return ''
  const escaped = text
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
  if (process.client) {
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
          <!-- Tooltip: Beta Launch (flips below if near top) -->
          <div
            :class="[
              'pointer-events-none absolute right-1/2 translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity duration-200 z-50',
              fabIsNearTop ? '-bottom-11' : '-top-11'
            ]"
          >
            <div v-if="fabIsNearTop" class="w-2 h-2 bg-slate-900 rotate-45 mx-auto -mb-1"></div>
            <div class="bg-slate-900 text-white text-[11px] font-bold px-2.5 py-1.5 rounded-lg whitespace-nowrap shadow-lg flex items-center gap-1.5">
              <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
              Beta Launch · Drag to move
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
            aria-label="Open LSU Animo AI (drag to move)"
            @click="onFabClick"
          >
            <img
              :src="agentGender ? agentAvatar : FEMALE_AGENT"
              alt="LSU Animo AI Agent"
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

          <!-- "Click me" label — hidden on small screens to save space -->
          <div class="mt-1.5 hidden sm:flex justify-center pointer-events-none">
            <span class="bg-emerald-700 text-white text-[9px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full shadow-md animate-pulse">
              Click me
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
            'relative flex items-center justify-between px-3 py-3 sm:pl-20 sm:pr-4 sm:pt-6 sm:pb-3 bg-gradient-to-r from-emerald-800 via-emerald-700 to-teal-700 flex-shrink-0 select-none shadow-sm rounded-t-2xl sm:rounded-t-3xl touch-none',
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
              <div class="text-white text-sm font-black leading-tight text-left flex items-center gap-1.5 sm:-ml-7">
                <span class="truncate">Animo Chat</span>
                <span class="text-[9px] font-black bg-emerald-400 text-emerald-900 px-1.5 py-0.5 rounded-full uppercase tracking-wide flex-shrink-0">Beta</span>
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
              @click="showAgentPick = true; nameStep = false"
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
            <!-- Update Name & Email -->
            <button
              type="button"
              class="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 text-white border-0 cursor-pointer flex items-center justify-center text-xs transition-colors"
              :title="nameStep ? 'Back to Chat' : 'Update Contact Info'"
              @click="toggleNameStep"
            >
              <i :class="['fa', nameStep ? 'fa-arrow-left' : 'fa-user-edit']"></i>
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
        </div>

        <!-- ── BODY (hidden when minimized) ───────────────────────── -->
        <template v-if="!isMinimized">

          <!-- AGENT PICKER ─────────────────────────────────────────────── -->
          <div v-if="showAgentPick" class="flex flex-col items-center gap-4 px-5 py-8 flex-1 bg-white overflow-y-auto text-center">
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
            <p class="text-[9px] text-slate-400/70 mt-2"><i class="fa fa-shield-halved text-emerald-600 mr-0.5"></i> Please do not share bank account details or sensitive information here. Use the responsible office's official email and state the purpose of your request.</p>
          </div>

          <!-- NAME STEP ─────────────────────────────────────────────── -->
          <div v-if="nameStep && !showAgentPick" class="flex flex-col items-center gap-3 px-5 py-6 flex-1 bg-white overflow-y-auto">
            <div class="w-20 h-20 rounded-full overflow-hidden border-4 border-emerald-100 shadow-md mb-1">
              <img :src="agentAvatar" alt="Agent" class="w-full h-full object-cover" />
            </div>
            <div class="text-base font-black text-slate-800 text-center">
              {{ messages.length > 0 ? 'Update Contact Information' : 'Welcome to Animo Chat!' }}
            </div>
            <p class="text-xs text-slate-600 text-center max-w-xs m-0">
              {{ messages.length > 0 ? 'Update your name and email so our team can follow up.' : 'Before we start, may we know who we\'re talking to? (Optional)' }}
            </p>
            <input
              v-model="visitorName"
              class="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-xs sm:text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 transition-all text-slate-800 bg-white"
              placeholder="Your name"
              maxlength="80"
              @keydown.enter="startSession"
            />
            <input
              v-model="visitorEmail"
              type="email"
              class="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-xs sm:text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 transition-all text-slate-800 bg-white"
              placeholder="Email address (for official follow-ups)"
              maxlength="120"
              @keydown.enter="startSession"
            />
            <div class="flex gap-2 w-full mt-2">
              <button
                type="button"
                class="flex-1 bg-gradient-to-r from-emerald-700 to-emerald-600 text-white py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 hover:opacity-95 transition-opacity border-0 cursor-pointer shadow-md"
                @click="startSession"
              >
                <i :class="['fa', messages.length > 0 ? 'fa-check' : 'fa-comments']"></i>
                {{ messages.length > 0 ? 'Save & Return' : 'Start Chat' }}
              </button>
              <button
                type="button"
                class="px-4 py-2.5 border border-slate-200 bg-slate-50 hover:bg-slate-100 rounded-xl text-xs sm:text-sm font-semibold text-slate-600 cursor-pointer transition-colors"
                @click="messages.length > 0 ? (nameStep = false) : skipNameStep()"
              >
                {{ messages.length > 0 ? 'Back' : 'Skip' }}
              </button>
            </div>

            <!-- Reset Chat Link (When in Update Contact screen and active conversation exists) -->
            <div v-if="messages.length > 0" class="w-full pt-3 mt-1 border-t border-slate-100 flex flex-col items-center gap-1">
              <button
                type="button"
                class="text-xs font-semibold text-rose-600 hover:text-rose-700 flex items-center gap-1.5 py-1.5 px-3 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer border-0 bg-transparent"
                @click="promptResetChat"
              >
                <i class="fa fa-rotate-right"></i>
                Reset Chat &amp; Start Over
              </button>
              <button
                type="button"
                class="text-xs font-semibold text-rose-500 hover:text-rose-700 flex items-center gap-1.5 py-1.5 px-3 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer border-0 bg-transparent"
                @click="promptDeleteChat"
              >
                <i class="fa fa-trash-can"></i>
                Delete Chat History
              </button>
            </div>
          </div>

          <!-- CHAT MESSAGES ────────────────────────────────────────── -->
          <div
            v-else-if="!showAgentPick && !nameStep"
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
                <div v-else class="break-words" v-html="renderText(msg.text)"></div>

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

            <!-- Quick reply chips — shown after first bot message only -->
            <div
              v-if="messages.length === 1 && messages[0].sender === 'bot'"
              class="flex flex-wrap gap-1.5 mt-2"
            >
              <button
                v-for="qr in quickReplies"
                :key="qr.label"
                type="button"
                class="px-3 py-1.5 rounded-full border border-emerald-500/40 bg-white text-emerald-800 text-xs font-semibold hover:bg-emerald-600 hover:text-white hover:border-emerald-600 transition-all cursor-pointer shadow-xs active:scale-95 flex items-center gap-1.5 group"
                @click="sendQuick(qr)"
              >
                <i :class="[qr.icon, 'text-xs text-emerald-700 transition-colors group-hover:text-white']"></i>
                <span>{{ qr.label }}</span>
              </button>
            </div>
          </div>

          <!-- ── MAIN MENU PANEL ──────────────────────────────────── -->
          <Transition
            enter-active-class="transition duration-200 ease-out"
            enter-from-class="opacity-0 translate-y-2"
            leave-active-class="transition duration-150 ease-in"
            leave-to-class="opacity-0 translate-y-2"
          >
            <div v-if="showMenu && !nameStep" class="flex-shrink-0 border-t border-emerald-500/30 bg-white shadow-[0_-8px_24px_rgba(0,0,0,.08)]">
              <!-- Panel header -->
              <div class="flex items-center gap-2 px-3.5 py-2.5 bg-gradient-to-r from-emerald-50 to-teal-50 border-b border-emerald-100">
                <img :src="LSU_SEAL" alt="LSU" class="w-6 h-6 object-contain flex-shrink-0" />
                <div class="flex-1 min-w-0">
                  <div class="text-xs font-bold text-emerald-900">Explore Topics</div>
                  <div class="text-[10px] text-slate-500">Instant answers to frequently asked questions</div>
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
                <button
                  v-for="qr in quickReplies"
                  :key="qr.label"
                  type="button"
                  class="flex items-center justify-between px-4 py-2.5 border-0 border-b border-slate-100 last:border-b-0 bg-transparent hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 text-xs font-medium text-left cursor-pointer transition-colors w-full group"
                  @click="sendQuick(qr)"
                >
                  <span class="flex items-center gap-2.5">
                    <i :class="[qr.icon, 'text-xs w-4 text-center text-emerald-700 group-hover:text-emerald-800 transition-colors']"></i>
                    <span>{{ qr.label }}</span>
                  </span>
                  <i class="fa fa-chevron-right text-[10px] text-slate-400 group-hover:text-emerald-600 transition-colors"></i>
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
          <div v-if="!nameStep" class="flex items-end border-t border-slate-200 bg-white flex-shrink-0 relative">
            <!-- Main menu toggle button -->
            <button
              type="button"
              :class="[
                'w-11 self-stretch border-0 border-r border-slate-200 flex items-center justify-center text-base transition-colors flex-shrink-0 cursor-pointer',
                showMenu
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-slate-50 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700'
              ]"
              title="Browse Topics"
              @click="toggleMenu"
            >
              <i class="fa fa-th-large text-sm"></i>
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

          <!-- ── FOOTER ────────────────────────────────────────────── -->
          <div class="py-1.5 text-center text-[10px] text-slate-400 border-t border-slate-100 bg-white flex-shrink-0 select-none">
            <div>Powered by <strong class="text-emerald-700">NPCC</strong> · La Salle University Ozamiz, Inc.</div>
            <div class="text-[9px] text-slate-400/80 mt-0.5"><i class="fa fa-shield-halved text-emerald-600 mr-0.5"></i> Please do not share bank account details or sensitive information here. Use the responsible office's official email and state the purpose of your request.</div>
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
                This will clear your current conversation history and start a fresh session with LSU Animo AI.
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
