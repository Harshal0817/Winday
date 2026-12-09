import { supabase } from '../Auth/auth.js'

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then(() => console.log('Winday v11 SW active'))
      .catch((err) => console.error('SW error:', err))
  })
}


// ==================== GLOBAL STATE ====================
let currentUser = null
let activeTab = 'home'
let allTasks = []
let focusSessions = []
let elapsedSeconds = 0
let timerInterval = null

let activePeer = null
let knownPeers = new Map()
let renderedMessageIds = new Set()
let selectedMsgForAction = null


// ==================== 1. LIGHT / DARK THEME ====================
const themeToggleBtn = document.getElementById('theme-toggle-btn')
const metaThemeColor = document.getElementById('meta-theme-color')

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme)
  localStorage.setItem('winday_theme', theme)
  themeToggleBtn.textContent = theme === 'light' ? '🌙' : '☀️'

  if (metaThemeColor) {
    metaThemeColor.setAttribute('content', theme === 'light' ? '#F4F6F8' : '#13151B')
  }
}

applyTheme(localStorage.getItem('winday_theme') || 'dark')

themeToggleBtn.addEventListener('click', () => {
  const current = document.documentElement.getAttribute('data-theme')
  applyTheme(current === 'light' ? 'dark' : 'light')
})


// ==================== 2. SPA NAVIGATION & DEVICE BACK BUTTON ====================
const navTabs = document.querySelectorAll('.nav-tab')
const tabViews = document.querySelectorAll('.tab-view')
const chatListScreen = document.getElementById('chat-list-screen')
const chatThreadScreen = document.getElementById('chat-thread-screen')

function switchTab(tabName, pushHistory = true) {
  activeTab = tabName

  navTabs.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabName)
  })

  tabViews.forEach(view => {
    view.classList.toggle('active', view.id === `view-${tabName}`)
  })

  if (tabName === 'chats' && !activePeer) {
    chatListScreen.classList.remove('hidden')
    chatThreadScreen.classList.add('hidden')
  }

  if (pushHistory) {
    history.pushState({ tab: tabName, peerId: null }, '', `#${tabName}`)
  }
}

navTabs.forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab

    if (target === 'chats') {
      activePeer = null
      chatListScreen.classList.remove('hidden')
      chatThreadScreen.classList.add('hidden')
    }

    switchTab(target, true)
  })
})

window.addEventListener('popstate', (event) => {
  const state = event.state

  if (!state) {
    if (activePeer) {
      closeChatThread(false)
    } else if (activeTab !== 'home') {
      switchTab('home', false)
    }
    return
  }

  if (state.tab === 'chats' && state.peerId && knownPeers.has(state.peerId)) {
    switchTab('chats', false)
    openChatThread(knownPeers.get(state.peerId), false)
  } else {
    activePeer = null
    chatListScreen.classList.remove('hidden')
    chatThreadScreen.classList.add('hidden')
    switchTab(state.tab || 'home', false)
  }
})
// ==================== 3. HOME WORKSPACE (TIMER & HELPERS) ====================
const greetingEl = document.getElementById('greeting')
const todayDateEl = document.getElementById('today-date')
const tasksHeadingEl = document.getElementById('tasks-heading')
const datePickerEl = document.getElementById('task-date-picker')
const taskCounterEl = document.getElementById('task-counter')
const progressTextEl = document.getElementById('progress-text')
const progressStatusEl = document.getElementById('progress-status')
const progressFillEl = document.getElementById('progress-fill')
const lockedBannerEl = document.getElementById('locked-banner')
const taskInputRowEl = document.getElementById('task-input-row')
const taskTagEl = document.getElementById('task-tag')
const taskInput = document.getElementById('task-input')
const addTaskBtn = document.getElementById('add-task-btn')
const taskListEl = document.getElementById('task-list')
const emptyMsgEl = document.getElementById('empty-msg')
const weekGridEl = document.getElementById('week-grid')

const dailyTotalTimeEl = document.getElementById('daily-total-time')
const timerTaskSelectEl = document.getElementById('timer-task-select')
const timerDisplayEl = document.getElementById('timer-display')
const timerStartBtn = document.getElementById('timer-start-btn')
const timerSaveBtn = document.getElementById('timer-save-btn')

const btnYesterday = document.getElementById('btn-yesterday')
const btnToday = document.getElementById('btn-today')
const btnTomorrow = document.getElementById('btn-tomorrow')


function getLocalDateString(dateObj = new Date()) {
  const year = dateObj.getFullYear()
  const month = String(dateObj.getMonth() + 1).padStart(2, '0')
  const day = String(dateObj.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getOffsetDateString(offsetDays) {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  return getLocalDateString(d)
}

function getTimeGreeting() {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

function isPastDate(dateStr) {
  return dateStr < getLocalDateString()
}

function formatHMS(totalSec) {
  const hrs = String(Math.floor(totalSec / 3600)).padStart(2, '0')
  const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0')
  const secs = String(totalSec % 60).padStart(2, '0')
  return `${hrs}:${mins}:${secs}`
}

function formatHoursMinutes(totalSec) {
  const hrs = Math.floor(totalSec / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  const secs = totalSec % 60

  if (hrs === 0 && mins === 0 && secs > 0) return `${secs}s`
  return `${hrs}h ${mins}m`
}


function saveTasksLocal() {
  localStorage.setItem(`winday_tasks_${currentUser.id}`, JSON.stringify(allTasks))
}

function saveSessionsLocal() {
  localStorage.setItem(`winday_sessions_${currentUser.id}`, JSON.stringify(focusSessions))
}


function updateTimerUI() {
  const selectedDate = datePickerEl.value
  const readOnly = isPastDate(selectedDate)
  const currentSelection = timerTaskSelectEl.value
  const dateTasks = allTasks.filter(t => t.task_date === selectedDate)

  timerTaskSelectEl.innerHTML = '<option value="General Focus">✨ General Focus</option>'

  dateTasks.forEach(t => {
    const opt = document.createElement('option')
    opt.value = t.title
    opt.textContent = `${t.completed ? '✓' : '•'} ${t.title}`
    timerTaskSelectEl.appendChild(opt)
  })

  if ([...timerTaskSelectEl.options].some(o => o.value === currentSelection)) {
    timerTaskSelectEl.value = currentSelection
  }

  const daySeconds = focusSessions
    .filter(s => s.session_date === selectedDate)
    .reduce((sum, s) => sum + s.seconds, 0)

  dailyTotalTimeEl.textContent = `${formatHoursMinutes(daySeconds)} logged`
  timerStartBtn.disabled = readOnly
}


timerStartBtn.addEventListener('click', () => {
  if (isPastDate(datePickerEl.value)) return

  if (timerInterval) {
    clearInterval(timerInterval)
    timerInterval = null
    timerStartBtn.textContent = 'Resume'
    timerStartBtn.classList.remove('running')
    timerDisplayEl.classList.remove('running')
  } else {
    timerInterval = setInterval(() => {
      elapsedSeconds++
      timerDisplayEl.textContent = formatHMS(elapsedSeconds)
      timerSaveBtn.disabled = elapsedSeconds === 0
    }, 1000)

    timerStartBtn.textContent = 'Pause'
    timerStartBtn.classList.add('running')
    timerDisplayEl.classList.add('running')
  }
})


timerSaveBtn.addEventListener('click', async () => {
  if (elapsedSeconds === 0 || isPastDate(datePickerEl.value)) return

  if (timerInterval) {
    clearInterval(timerInterval)
    timerInterval = null
  }

  const newSession = {
    id: crypto.randomUUID(),
    user_id: currentUser.id,
    task_title: timerTaskSelectEl.value,
    seconds: elapsedSeconds,
    session_date: datePickerEl.value
  }

  focusSessions.push(newSession)
  saveSessionsLocal()

  elapsedSeconds = 0
  timerDisplayEl.textContent = '00:00:00'
  timerDisplayEl.classList.remove('running')
  timerStartBtn.textContent = 'Start'
  timerStartBtn.classList.remove('running')
  timerSaveBtn.disabled = true
  updateTimerUI()

  await supabase.from('focus_sessions').insert(newSession)
})
// ==================== 4. HOME WORKSPACE (TASKS & MOMENTUM) ====================
function renderHome() {
  const selectedDate = datePickerEl.value
  const todayStr = getLocalDateString()
  const readOnly = isPastDate(selectedDate)

  btnYesterday.classList.toggle('active', selectedDate === getOffsetDateString(-1))
  btnToday.classList.toggle('active', selectedDate === todayStr)
  btnTomorrow.classList.toggle('active', selectedDate === getOffsetDateString(1))

  tasksHeadingEl.textContent = selectedDate === todayStr ? "Today's Tasks" : `Tasks for ${selectedDate}`
  taskInputRowEl.classList.toggle('hidden', readOnly)
  lockedBannerEl.classList.toggle('hidden', !readOnly)

  const filteredTasks = allTasks.filter(t => t.task_date === selectedDate)
  taskListEl.innerHTML = ''

  const total = filteredTasks.length
  const completedCount = filteredTasks.filter(t => t.completed).length
  const percent = total === 0 ? 0 : Math.round((completedCount / total) * 100)

  taskCounterEl.textContent = `${percent}%`
  progressTextEl.textContent = `${completedCount} of ${total} tasks completed`
  progressFillEl.style.width = `${percent}%`

  if (total === 0) {
    progressStatusEl.textContent = readOnly ? 'Day lapsed' : 'No tasks yet'
    emptyMsgEl.classList.remove('hidden')
  } else {
    emptyMsgEl.classList.add('hidden')
    progressStatusEl.textContent = readOnly
      ? 'Locked history'
      : percent === 100
        ? 'All done! ✨'
        : percent > 0
          ? 'In progress'
          : 'Ready'

    filteredTasks.forEach(task => {
      const li = document.createElement('li')
      li.className = `task-item ${task.completed ? 'done' : ''}`

      li.innerHTML = `
        <label class="task-left">
          <input type="checkbox" ${task.completed ? 'checked' : ''} ${readOnly ? 'disabled' : ''}>
          <span class="tag-badge">${task.tag || 'Task'}</span>
          <span class="task-text"></span>
        </label>
        ${readOnly ? '' : '<button type="button" class="delete-btn" title="Delete">✕</button>'}
      `

      li.querySelector('.task-text').textContent = task.title

      if (!readOnly) {
        li.querySelector('input[type="checkbox"]').addEventListener('change', async (e) => {
          task.completed = e.target.checked
          saveTasksLocal()
          renderHome()
          updateProfileStats()
          await supabase.from('tasks').update({ completed: task.completed }).eq('id', task.id)
        })

        li.querySelector('.delete-btn').addEventListener('click', async () => {
          allTasks = allTasks.filter(t => t.id !== task.id)
          saveTasksLocal()
          renderHome()
          updateProfileStats()
          await supabase.from('tasks').delete().eq('id', task.id)
        })
      }

      taskListEl.appendChild(li)
    })
  }

  // Weekly Momentum
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  weekGridEl.innerHTML = ''

  for (let i = -6; i <= 0; i++) {
    const d = new Date()
    d.setDate(d.getDate() + i)
    const dStr = getLocalDateString(d)
    const hasDone = allTasks.some(t => t.task_date === dStr && t.completed)

    const box = document.createElement('div')
    box.className = `day-box ${hasDone ? 'completed' : ''}`
    box.textContent = days[d.getDay()]
    weekGridEl.appendChild(box)
  }

  updateTimerUI()
}


async function addTask() {
  if (isPastDate(datePickerEl.value)) return
  const title = taskInput.value.trim()
  if (!title) return

  const newTask = {
    id: crypto.randomUUID(),
    user_id: currentUser.id,
    title,
    tag: taskTagEl.value,
    completed: false,
    task_date: datePickerEl.value
  }

  taskInput.value = ''
  allTasks.push(newTask)
  saveTasksLocal()
  renderHome()
  updateProfileStats()

  await supabase.from('tasks').insert({
    id: newTask.id,
    user_id: newTask.user_id,
    title: newTask.title,
    completed: newTask.completed,
    task_date: newTask.task_date
  })
}


btnYesterday.addEventListener('click', () => {
  datePickerEl.value = getOffsetDateString(-1)
  renderHome()
})

btnToday.addEventListener('click', () => {
  datePickerEl.value = getOffsetDateString(0)
  renderHome()
})

btnTomorrow.addEventListener('click', () => {
  datePickerEl.value = getOffsetDateString(1)
  renderHome()
})

datePickerEl.addEventListener('change', renderHome)
addTaskBtn.addEventListener('click', addTask)
taskInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') addTask()
})
// ==================== 5. CHATS (THREAD, LONG-PRESS DELETE & SYNC) ====================
const conversationListEl = document.getElementById('conversation-list')
const threadBackBtn = document.getElementById('thread-back-btn')
const peerAvatarEl = document.getElementById('peer-avatar')
const peerUsernameEl = document.getElementById('peer-username')
const peerFullnameEl = document.getElementById('peer-fullname')
const messagesFeedEl = document.getElementById('messages-feed')
const messageForm = document.getElementById('message-form')
const messageInput = document.getElementById('message-input')

const msgActionModal = document.getElementById('msg-action-modal')
const modalMsgPreview = document.getElementById('modal-msg-preview')
const confirmDeleteMsgBtn = document.getElementById('confirm-delete-msg-btn')
const cancelMsgActionBtn = document.getElementById('cancel-msg-action-btn')


async function loadConversations() {
  const { data: msgs } = await supabase
    .from('messages')
    .select('sender_id, receiver_id, created_at')
    .or(`sender_id.eq.${currentUser.id},receiver_id.eq.${currentUser.id}`)
    .order('created_at', { ascending: false })
    .limit(100)

  if (!msgs || msgs.length === 0) return

  const peerIds = new Set()
  msgs.forEach(m => {
    const otherId = m.sender_id === currentUser.id ? m.receiver_id : m.sender_id
    peerIds.add(otherId)
  })

  if (peerIds.size === 0) return

  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, username, full_name, bio')
    .in('id', Array.from(peerIds))

  if (!profiles) return

  profiles.forEach(p => knownPeers.set(p.id, p))
  renderConversationList()
}


function renderConversationList() {
  if (knownPeers.size === 0) return

  conversationListEl.innerHTML = ''
  knownPeers.forEach(peer => {
    const li = document.createElement('li')
    li.className = 'conv-row'
    li.innerHTML = `
      <div class="peer-avatar">${peer.username[0].toUpperCase()}</div>
      <div class="conv-meta">
        <div class="conv-username">@${peer.username}</div>
        <div class="sub-hint">${peer.full_name || 'Tap to open chat'}</div>
      </div>
    `
    li.addEventListener('click', () => openChatThread(peer, true))
    conversationListEl.appendChild(li)
  })
}


function closeChatThread(pushHistory = true) {
  activePeer = null
  chatThreadScreen.classList.add('hidden')
  chatListScreen.classList.remove('hidden')

  if (pushHistory) {
    history.pushState({ tab: 'chats', peerId: null }, '', '#chats')
  }
}

threadBackBtn.addEventListener('click', () => {
  if (history.state && history.state.peerId) {
    history.back()
  } else {
    closeChatThread(true)
  }
})


async function openChatThread(peer, pushHistory = true) {
  activePeer = peer
  renderedMessageIds.clear()
  knownPeers.set(peer.id, peer)
  renderConversationList()

  switchTab('chats', false)
  chatListScreen.classList.add('hidden')
  chatThreadScreen.classList.remove('hidden')

  if (pushHistory) {
    history.pushState({ tab: 'chats', peerId: peer.id }, '', `#chats/${peer.username}`)
  }

  peerAvatarEl.textContent = peer.username[0].toUpperCase()
  peerUsernameEl.textContent = `@${peer.username}`
  peerFullnameEl.textContent = peer.full_name || 'Winday Member'
  messagesFeedEl.innerHTML = '<div class="empty-msg">Loading messages...</div>'

  const { data: messages, error } = await supabase
    .from('messages')
    .select('*')
    .or(
      `and(sender_id.eq.${currentUser.id},receiver_id.eq.${peer.id}),and(sender_id.eq.${peer.id},receiver_id.eq.${currentUser.id})`
    )
    .order('created_at', { ascending: true })

  messagesFeedEl.innerHTML = ''

  if (error) {
    messagesFeedEl.innerHTML = `<div class="empty-msg">Error: ${error.message}</div>`
    return
  }

  if (!messages || messages.length === 0) {
    messagesFeedEl.innerHTML = '<div class="empty-msg">No messages yet. Say hi! 👋</div>'
    return
  }

  messages.forEach(msg => {
    appendMessageBubble(msg.id, msg.content, msg.sender_id === currentUser.id, msg.created_at)
  })

  scrollToBottom()
}


function appendMessageBubble(msgId, text, isSent, timestamp) {
  if (msgId && renderedMessageIds.has(msgId)) return
  if (msgId) renderedMessageIds.add(msgId)

  const emptyPlaceholder = messagesFeedEl.querySelector('.empty-msg')
  if (emptyPlaceholder) emptyPlaceholder.remove()

  const bubble = document.createElement('div')
  bubble.className = `msg-bubble ${isSent ? 'sent' : 'received'}`
  if (msgId) bubble.dataset.msgId = msgId

  const timeStr = new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  const textSpan = document.createElement('span')
  textSpan.textContent = text

  const timeSpan = document.createElement('span')
  timeSpan.className = 'msg-time'
  timeSpan.textContent = timeStr

  bubble.appendChild(textSpan)
  bubble.appendChild(timeSpan)

  // Long-press (hold 500ms) to delete your own sent messages
  if (isSent) {
    let pressTimer = null

    const startHold = () => {
      bubble.classList.add('holding')
      pressTimer = setTimeout(() => {
        bubble.classList.remove('holding')
        openDeleteModal(bubble, text)
      }, 500)
    }

    const cancelHold = () => {
      bubble.classList.remove('holding')
      if (pressTimer) clearTimeout(pressTimer)
    }

    bubble.addEventListener('touchstart', startHold, { passive: true })
    bubble.addEventListener('touchend', cancelHold)
    bubble.addEventListener('touchmove', cancelHold)
    bubble.addEventListener('mousedown', startHold)
    bubble.addEventListener('mouseup', cancelHold)
    bubble.addEventListener('mouseleave', cancelHold)
    bubble.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      openDeleteModal(bubble, text)
    })
  }

  messagesFeedEl.appendChild(bubble)
}


function openDeleteModal(bubbleEl, text) {
  selectedMsgForAction = bubbleEl
  modalMsgPreview.textContent = text
  msgActionModal.classList.remove('hidden')
}

cancelMsgActionBtn.addEventListener('click', () => {
  selectedMsgForAction = null
  msgActionModal.classList.add('hidden')
})

confirmDeleteMsgBtn.addEventListener('click', async () => {
  if (!selectedMsgForAction) return

  const msgId = selectedMsgForAction.dataset.msgId
  selectedMsgForAction.remove()
  selectedMsgForAction = null
  msgActionModal.classList.add('hidden')

  if (msgId) {
    await supabase.from('messages').delete().eq('id', msgId).eq('sender_id', currentUser.id)
  }
})


function scrollToBottom() {
  messagesFeedEl.scrollTop = messagesFeedEl.scrollHeight
}


messageForm.addEventListener('submit', async (e) => {
  e.preventDefault()
  const text = messageInput.value.trim()
  if (!text || !activePeer) return

  messageInput.value = ''
  const nowIso = new Date().toISOString()

  const { data, error } = await supabase
    .from('messages')
    .insert({
      sender_id: currentUser.id,
      receiver_id: activePeer.id,
      content: text
    })
    .select()
    .single()

  if (error) {
    alert('Failed to send: ' + error.message)
    return
  }

  if (data) {
    appendMessageBubble(data.id, data.content, true, data.created_at)
    scrollToBottom()
  }
})


function startChatSync() {
  // 1. Instant delivery via Supabase Realtime
  supabase
    .channel('v11-messages-live')
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'messages' },
      (payload) => {
        const msg = payload.new
        if (msg.receiver_id !== currentUser.id) return

        if (activePeer && msg.sender_id === activePeer.id) {
          appendMessageBubble(msg.id, msg.content, false, msg.created_at)
          scrollToBottom()
        } else {
          loadConversations()
        }
      }
    )
    .on(
      'postgres_changes',
      { event: 'DELETE', schema: 'public', table: 'messages' },
      (payload) => {
        const deletedId = payload.old?.id
        if (!deletedId) return
        const el = messagesFeedEl.querySelector(`[data-msg-id="${deletedId}"]`)
        if (el) el.remove()
      }
    )
    .subscribe()

  // 2. Reliable 1.5s fallback sync
  setInterval(async () => {
    if (!currentUser) return

    if (activePeer) {
      const { data: latest } = await supabase
        .from('messages')
        .select('*')
        .or(
          `and(sender_id.eq.${currentUser.id},receiver_id.eq.${activePeer.id}),and(sender_id.eq.${activePeer.id},receiver_id.eq.${currentUser.id})`
        )
        .order('created_at', { ascending: false })
        .limit(25)

      if (!latest) return

      const serverIds = new Set(latest.map(m => m.id))

      // Remove bubbles if peer/sender deleted them
      messagesFeedEl.querySelectorAll('.msg-bubble[data-msg-id]').forEach(el => {
        if (!serverIds.has(el.dataset.msgId)) {
          el.remove()
        }
      })

      // Append any unseen messages
      latest.reverse().forEach(msg => {
        if (!renderedMessageIds.has(msg.id)) {
          appendMessageBubble(msg.id, msg.content, msg.sender_id === currentUser.id, msg.created_at)
          scrollToBottom()
        }
      })
    } else {
      loadConversations()
    }
  }, 1500)
}
// ==================== 6. SEARCH TAB (STUDY CIRCLE) ====================
const circleSearchInput = document.getElementById('circle-search-input')
const circleSearchBtn = document.getElementById('circle-search-btn')
const circleResultsEl = document.getElementById('circle-results')


async function searchStudyCircle() {
  const query = circleSearchInput.value.trim().toLowerCase().replace(/^@/, '')
  if (!query) return

  circleResultsEl.innerHTML = '<p class="sub-hint">Searching...</p>'

  const { data: users, error } = await supabase
    .from('profiles')
    .select('id, username, full_name, bio')
    .ilike('username', `%${query}%`)
    .limit(8)

  if (error || !users || users.length === 0) {
    circleResultsEl.innerHTML = '<p class="sub-hint">No Winday user found with that handle.</p>'
    return
  }

  const todayStr = getLocalDateString()
  circleResultsEl.innerHTML = ''

  for (const person of users) {
    const { data: personTasks } = await supabase
      .from('tasks')
      .select('completed')
      .eq('user_id', person.id)
      .eq('task_date', todayStr)

    const total = personTasks ? personTasks.length : 0
    const done = personTasks ? personTasks.filter(t => t.completed).length : 0
    const percent = total === 0 ? 0 : Math.round((done / total) * 100)
    const isSelf = person.id === currentUser.id

    const card = document.createElement('div')
    card.className = 'friend-card'
    card.innerHTML = `
      <div class="friend-top">
        <span class="friend-username">@${person.username}</span>
        <span class="friend-score">${done}/${total} today</span>
      </div>
      <div class="friend-bar-track">
        <div class="friend-bar-fill" style="width: ${percent}%;"></div>
      </div>
      <div class="friend-footer">
        <span class="sub-hint friend-bio"></span>
        ${isSelf ? '' : '<button type="button" class="msg-user-btn">✈️ Message</button>'}
      </div>
    `

    card.querySelector('.friend-bio').textContent =
      person.bio || person.full_name || 'Building daily consistency'

    if (!isSelf) {
      card.querySelector('.msg-user-btn').addEventListener('click', () => {
        openChatThread(person, true)
      })
    }

    circleResultsEl.appendChild(card)
  }
      const fState = getFollowButtonState(person.id)
    card.innerHTML = `
      <div class="friend-top">
        <span class="friend-username">@${person.username}</span>
        <span class="friend-score">${done}/${total} today</span>
      </div>
      <div class="friend-bar-track">
        <div class="friend-bar-fill" style="width: ${percent}%;"></div>
      </div>
      <div class="friend-footer">
        <span class="sub-hint friend-bio-text"></span>
        ${isSelf ? '' : `
          <div class="friend-actions">
            <button type="button" class="${fState.className}">${fState.label}</button>
            <button type="button" class="msg-user-btn">✈️ Message</button>
          </div>
        `}
      </div>
    `

    card.querySelector('.friend-bio-text').textContent =
      person.bio || person.full_name || 'Building daily consistency'

    if (!isSelf) {
      const fBtn = card.querySelector('.follow-btn')
      fBtn.addEventListener('click', () => toggleFollow(person.id, fBtn))
      card.querySelector('.msg-user-btn').addEventListener('click', () => openChatThread(person, true))
    }

}

circleSearchBtn.addEventListener('click', searchStudyCircle)
circleSearchInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') searchStudyCircle()
})


// ==================== 7. PROFILE TAB (INSTAGRAM STYLE) ====================
const avatarUploadEl = document.getElementById('avatar-upload')
const profileAvatarImgEl = document.getElementById('profile-avatar-img')
const avatarInitialEl = document.getElementById('avatar-initial')

const displayNameEl = document.getElementById('display-name')
const usernameHandleEl = document.getElementById('username-handle')
const bioPreviewEl = document.getElementById('bio-preview')
const joinedDateEl = document.getElementById('joined-date')

const statCompletedEl = document.getElementById('stat-completed')
const statRateEl = document.getElementById('stat-rate')
const statDaysEl = document.getElementById('stat-days')

const editFullnameEl = document.getElementById('edit-fullname')
const editBioEl = document.getElementById('edit-bio')
const saveProfileBtn = document.getElementById('save-profile-btn')
const saveMsgEl = document.getElementById('save-msg')
const logoutBtn = document.getElementById('logout-btn')


function renderProfileAvatar(src, fallbackLetter) {
  if (src) {
    profileAvatarImgEl.src = src
    profileAvatarImgEl.classList.remove('hidden')
    avatarInitialEl.classList.add('hidden')
  } else {
    avatarInitialEl.textContent = fallbackLetter
    profileAvatarImgEl.classList.add('hidden')
    avatarInitialEl.classList.remove('hidden')
  }
}


function updateProfileStats() {
  const totalTasks = allTasks.length
  const completedTasks = allTasks.filter(t => t.completed).length
  const rate = totalTasks === 0 ? 0 : Math.round((completedTasks / totalTasks) * 100)
  const activeDays = new Set(allTasks.filter(t => t.completed).map(t => t.task_date)).size

  statCompletedEl.textContent = completedTasks
  statRateEl.textContent = `${rate}%`
  statDaysEl.textContent = activeDays
}


avatarUploadEl.addEventListener('change', (e) => {
  const file = e.target.files[0]
  if (!file) return

  saveMsgEl.textContent = 'Uploading photo...'

  const reader = new FileReader()
  reader.onload = (event) => {
    const img = new Image()
    img.onload = async () => {
      const canvas = document.createElement('canvas')
      const size = 200
      canvas.width = size
      canvas.height = size
      const ctx = canvas.getContext('2d')

      const minSide = Math.min(img.width, img.height)
      const sx = (img.width - minSide) / 2
      const sy = (img.height - minSide) / 2
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size)

      const dataUrl = canvas.toDataURL('image/jpeg', 0.8)

      localStorage.setItem(`winday_avatar_${currentUser.id}`, dataUrl)
      renderProfileAvatar(dataUrl, '')

      const { error } = await supabase.auth.updateUser({
        data: { avatar_url: dataUrl }
      })

      saveMsgEl.textContent = error
        ? 'Saved locally, cloud sync failed.'
        : 'Profile photo updated! ✨'

      setTimeout(() => (saveMsgEl.textContent = ''), 2500)
    }
    img.src = event.target.result
  }
  reader.readAsDataURL(file)
})


saveProfileBtn.addEventListener('click', async () => {
  const newName = editFullnameEl.value.trim()
  const newBio = editBioEl.value.trim()

  saveMsgEl.textContent = 'Saving...'

  const { error } = await supabase.auth.updateUser({
    data: { full_name: newName, bio: newBio }
  })

  await supabase
    .from('profiles')
    .update({ full_name: newName, bio: newBio })
    .eq('id', currentUser.id)

  if (error) {
    saveMsgEl.textContent = error.message
  } else {
    displayNameEl.textContent = newName || usernameHandleEl.textContent
    bioPreviewEl.textContent = newBio || 'Building daily consistency'
    saveMsgEl.textContent = 'Saved! ✨'
    setTimeout(() => (saveMsgEl.textContent = ''), 2500)
  }
})


logoutBtn.addEventListener('click', async () => {
  await supabase.auth.signOut()
  window.location.href = '../Account/Login/login.html'
})


// ==================== 8. APP INITIALIZATION ====================
async function initApp() {
  const { data: { session } } = await supabase.auth.getSession()

  if (!session) {
    window.location.href = '../Account/Login/login.html'
    return
  }

  currentUser = session.user
  const username = currentUser.user_metadata?.username || currentUser.email.split('@')[0]
  const fullName = currentUser.user_metadata?.full_name || username
  const bio = currentUser.user_metadata?.bio || ''

  // Set initial history state so Back button works cleanly
  history.replaceState({ tab: 'home', peerId: null }, '', '#home')

  // Greeting & Date
  greetingEl.textContent = `${getTimeGreeting()}, @${username}!`
  todayDateEl.textContent = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  })

  // Profile Identity
  const cloudAvatar = currentUser.user_metadata?.avatar_url
  const localAvatar = localStorage.getItem(`winday_avatar_${currentUser.id}`)
  const savedAvatar = cloudAvatar || localAvatar

  if (cloudAvatar) {
    localStorage.setItem(`winday_avatar_${currentUser.id}`, cloudAvatar)
  }

  renderProfileAvatar(savedAvatar, username.charAt(0).toUpperCase())
  displayNameEl.textContent = fullName
  usernameHandleEl.textContent = `@${username}`
  bioPreviewEl.textContent = bio || 'Building daily consistency'
  editFullnameEl.value = fullName
  editBioEl.value = bio

  const joined = new Date(currentUser.created_at).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric'
  })
  joinedDateEl.textContent = `Member since ${joined}`

  // Load Local Cache First
  datePickerEl.value = getLocalDateString()
  allTasks = JSON.parse(localStorage.getItem(`winday_tasks_${currentUser.id}`) || '[]')
  focusSessions = JSON.parse(localStorage.getItem(`winday_sessions_${currentUser.id}`) || '[]')

  renderHome()
  updateProfileStats()

  // Sync Tasks & Sessions from Supabase
  const { data: cloudTasks } = await supabase
    .from('tasks')
    .select('*')
    .eq('user_id', currentUser.id)
    .order('created_at', { ascending: true })

  if (cloudTasks && cloudTasks.length > 0) {
    allTasks = cloudTasks
    saveTasksLocal()
    renderHome()
    updateProfileStats()
  }

  const { data: cloudSessions } = await supabase
    .from('focus_sessions')
    .select('*')
    .eq('user_id', currentUser.id)

  if (cloudSessions && cloudSessions.length > 0) {
    focusSessions = cloudSessions
    saveSessionsLocal()
    updateTimerUI()
  }

  // Start Chats & Real-Time Sync
  await loadConversations()
  startChatSync()
}

initApp()

// ==================== FOLLOW / FOLLOW BACK SYSTEM ====================
let followingIds = new Set() // Users I follow
let followerIds = new Set()  // Users who follow me

const statFollowersEl = document.getElementById('stat-followers')
const statFollowingEl = document.getElementById('stat-following')
const openFollowersBtn = document.getElementById('open-followers-btn')
const openFollowingBtn = document.getElementById('open-following-btn')
const followListModal = document.getElementById('follow-list-modal')
const followModalTitle = document.getElementById('follow-modal-title')
const followModalList = document.getElementById('follow-modal-list')
const closeFollowModalBtn = document.getElementById('close-follow-modal-btn')

async function loadFollowRelations() {
  const [{ data: myFollowing }, { data: myFollowers }] = await Promise.all([
    supabase.from('follows').select('following_id').eq('follower_id', currentUser.id),
    supabase.from('follows').select('follower_id').eq('following_id', currentUser.id)
  ])

  followingIds = new Set((myFollowing || []).map(r => r.following_id))
  followerIds = new Set((myFollowers || []).map(r => r.follower_id))

  if (statFollowersEl) statFollowersEl.textContent = followerIds.size
  if (statFollowingEl) statFollowingEl.textContent = followingIds.size
}

function getFollowButtonState(targetUserId) {
  const iFollowThem = followingIds.has(targetUserId)
  const theyFollowMe = followerIds.has(targetUserId)

  if (iFollowThem) return { label: 'Following ✓', className: 'follow-btn following' }
  if (theyFollowMe) return { label: 'Follow Back', className: 'follow-btn follow-back' }
  return { label: 'Follow', className: 'follow-btn' }
}

async function toggleFollow(targetUserId, btnEl) {
  const isFollowing = followingIds.has(targetUserId)

  if (isFollowing) {
    followingIds.delete(targetUserId)
    await supabase.from('follows').delete().eq('follower_id', currentUser.id).eq('following_id', targetUserId)
  } else {
    followingIds.add(targetUserId)
    await supabase.from('follows').insert({ follower_id: currentUser.id, following_id: targetUserId })
  }

  const state = getFollowButtonState(targetUserId)
  btnEl.textContent = state.label
  btnEl.className = state.className
  if (statFollowingEl) statFollowingEl.textContent = followingIds.size
}

async function openFollowModal(type) {
  const ids = Array.from(type === 'followers' ? followerIds : followingIds)
  followModalTitle.textContent = type === 'followers' ? 'Followers' : 'Following'
  followModalList.innerHTML = '<li class="empty-msg">Loading...</li>'
  followListModal.classList.remove('hidden')

  if (ids.length === 0) {
    followModalList.innerHTML = `<li class="empty-msg">No ${type} yet.</li>`
    return
  }

  const { data: users } = await supabase
    .from('profiles')
    .select('id, username, full_name')
    .in('id', ids)

  followModalList.innerHTML = ''
  ;(users || []).forEach(person => {
    const state = getFollowButtonState(person.id)
    const li = document.createElement('li')
    li.className = 'conv-row'
    li.innerHTML = `
      <div class="peer-avatar">${person.username[0].toUpperCase()}</div>
      <div class="conv-meta">
        <div class="conv-username">@${person.username}</div>
        <div class="sub-hint">${person.full_name || 'Winday Member'}</div>
      </div>
      <button type="button" class="${state.className}">${state.label}</button>
    `
    const fBtn = li.querySelector('button')
    fBtn.addEventListener('click', (e) => {
      e.stopPropagation()
      toggleFollow(person.id, fBtn)
    })
    followModalList.appendChild(li)
  })
}

if (openFollowersBtn) openFollowersBtn.addEventListener('click', () => openFollowModal('followers'))
if (openFollowingBtn) openFollowingBtn.addEventListener('click', () => openFollowModal('following'))
if (closeFollowModalBtn) closeFollowModalBtn.addEventListener('click', () => followListModal.classList.add('hidden'))
