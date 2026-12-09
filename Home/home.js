import { supabase } from '../Auth/auth.js'

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then(() => console.log('Winday SW active'))
      .catch((err) => console.error('SW error:', err));
  });
}

const greetingEl = document.getElementById('greeting')
const navAvatarImgEl = document.getElementById('nav-avatar-img')
const navAvatarInitialEl = document.getElementById('nav-avatar-initial')
const todayDateEl = document.getElementById('today-date')
const tasksHeadingEl = document.getElementById('tasks-heading')
const datePickerEl = document.getElementById('task-date-picker')
const taskCounterEl = document.getElementById('task-counter')
const progressTextEl = document.getElementById('progress-text')
const progressStatusEl = document.getElementById('progress-status')
const progressFillEl = document.getElementById('progress-fill')
const taskInputRowEl = document.querySelector('.task-input-row')
const taskTagEl = document.getElementById('task-tag')
const taskInput = document.getElementById('task-input')
const addTaskBtn = document.getElementById('add-task-btn')
const taskListEl = document.getElementById('task-list')
const emptyMsgEl = document.getElementById('empty-msg')
const weekGridEl = document.getElementById('week-grid')
const logoutBtn = document.getElementById('logout-btn')

// Focus Counter Elements
const dailyTotalTimeEl = document.getElementById('daily-total-time')
const timerTaskSelectEl = document.getElementById('timer-task-select')
const timerDisplayEl = document.getElementById('timer-display')
const timerStartBtn = document.getElementById('timer-start-btn')
const timerSaveBtn = document.getElementById('timer-save-btn')

// Quick Date & Study Circle Elements
const btnYesterday = document.getElementById('btn-yesterday')
const btnToday = document.getElementById('btn-today')
const btnTomorrow = document.getElementById('btn-tomorrow')
const circleSearchInput = document.getElementById('circle-search-input')
const circleSearchBtn = document.getElementById('circle-search-btn')
const circleResultsEl = document.getElementById('circle-results')

// Read-only notice banner for lapsed days
const lockedBannerEl = document.createElement('div')
lockedBannerEl.className = 'locked-banner hidden'
lockedBannerEl.textContent = '🔒 Past days are locked (Read-Only). You can review your history, but not modify it.'
taskInputRowEl.parentNode.insertBefore(lockedBannerEl, taskInputRowEl)

let currentUser = null
let allTasks = []
let focusSessions = []
let elapsedSeconds = 0
let timerInterval = null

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
  if (hrs === 0 && mins === 0 && secs > 0) {
    return `${secs}s`
  }
  return `${hrs}h ${mins}m`
}

// LocalStorage Persistence
function saveTasksToLocalStorage() {
  localStorage.setItem(`winday_tasks_${currentUser.id}`, JSON.stringify(allTasks))
}

function saveSessionsToLocalStorage() {
  localStorage.setItem(`winday_sessions_${currentUser.id}`, JSON.stringify(focusSessions))
}

function loadFromLocalStorage() {
  const savedTasks = localStorage.getItem(`winday_tasks_${currentUser.id}`)
  allTasks = savedTasks ? JSON.parse(savedTasks) : []

  const savedSessions = localStorage.getItem(`winday_sessions_${currentUser.id}`)
  focusSessions = savedSessions ? JSON.parse(savedSessions) : []
}

// Focus Timer UI & Controls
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
  if (readOnly && timerInterval) {
    clearInterval(timerInterval)
    timerInterval = null
    timerStartBtn.textContent = 'Start'
    timerStartBtn.classList.remove('running')
    timerDisplayEl.classList.remove('running')
  }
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
  saveSessionsToLocalStorage()

  elapsedSeconds = 0
  timerDisplayEl.textContent = '00:00:00'
  timerDisplayEl.classList.remove('running')
  timerStartBtn.textContent = 'Start'
  timerStartBtn.classList.remove('running')
  timerSaveBtn.disabled = true

  updateTimerUI()

  await supabase.from('focus_sessions').insert(newSession)
})
// Study Circle Search (with direct Encrypted Chat link)
async function searchStudyCircle() {
  const query = circleSearchInput.value.trim().toLowerCase().replace(/^@/, '')
  if (!query) return

  circleResultsEl.innerHTML = '<p class="friend-bio">Searching...</p>'

  const { data: users, error } = await supabase
    .from('profiles')
    .select('id, username, full_name, bio')
    .ilike('username', `%${query}%`)
    .limit(5)

  if (error || !users || users.length === 0) {
    circleResultsEl.innerHTML = '<p class="friend-bio">No Winday user found with that handle.</p>'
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
      <p class="friend-bio"></p>
      ${isSelf ? '' : `<a href="../chat/chat.html?user=${encodeURIComponent(person.username)}" class="friend-chat-link">💬 Encrypted Chat</a>`}
    `
    card.querySelector('.friend-bio').textContent =
      person.bio || person.full_name || 'Building daily consistency'
    circleResultsEl.appendChild(card)
  }
}

circleSearchBtn.addEventListener('click', searchStudyCircle)
circleSearchInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') searchStudyCircle()
})

// Initialize Workspace
async function init() {
  const { data: { session } } = await supabase.auth.getSession()

  if (!session) {
    window.location.href = '../Account/Login/login.html'
    return
  }

  currentUser = session.user
  const username = currentUser.user_metadata?.username || currentUser.email.split('@')[0]

  greetingEl.textContent = `${getTimeGreeting()}, @${username}!`
  todayDateEl.textContent = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  })

  // Sync Avatar across devices (Cloud metadata first, localStorage fallback)
  const cloudAvatar = currentUser.user_metadata?.avatar_url
  const localAvatar = localStorage.getItem(`winday_avatar_${currentUser.id}`)
  const savedAvatar = cloudAvatar || localAvatar

  if (cloudAvatar) {
    localStorage.setItem(`winday_avatar_${currentUser.id}`, cloudAvatar)
  }

  if (savedAvatar) {
    navAvatarImgEl.src = savedAvatar
    navAvatarImgEl.classList.remove('hidden')
    navAvatarInitialEl.classList.add('hidden')
  } else {
    navAvatarInitialEl.textContent = username.charAt(0).toUpperCase()
    navAvatarImgEl.classList.add('hidden')
    navAvatarInitialEl.classList.remove('hidden')
  }

  datePickerEl.value = getLocalDateString()

  loadFromLocalStorage()
  renderAll()

  const { data: cloudTasks } = await supabase
    .from('tasks')
    .select('*')
    .eq('user_id', currentUser.id)
    .order('created_at', { ascending: true })

  if (cloudTasks && cloudTasks.length > 0) {
    allTasks = cloudTasks
    saveTasksToLocalStorage()
    renderAll()
  }

  const { data: cloudSessions } = await supabase
    .from('focus_sessions')
    .select('*')
    .eq('user_id', currentUser.id)

  if (cloudSessions && cloudSessions.length > 0) {
    focusSessions = cloudSessions
    saveSessionsToLocalStorage()
    updateTimerUI()
  }
}

function renderAll() {
  renderTasksForSelectedDate()
  renderWeeklyMomentum()
  updateQuickChips()
  updateTimerUI()
}

function updateQuickChips() {
  const val = datePickerEl.value
  btnYesterday.classList.toggle('active', val === getOffsetDateString(-1))
  btnToday.classList.toggle('active', val === getOffsetDateString(0))
  btnTomorrow.classList.toggle('active', val === getOffsetDateString(1))
}

function renderTasksForSelectedDate() {
  const selectedDate = datePickerEl.value
  const todayStr = getLocalDateString()
  const readOnly = isPastDate(selectedDate)

  tasksHeadingEl.textContent =
    selectedDate === todayStr ? "Today's Tasks" : `Tasks for ${selectedDate}`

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
    return
  }

  emptyMsgEl.classList.add('hidden')
  progressStatusEl.textContent = readOnly
    ? 'Locked history'
    : percent === 100
      ? 'All done! ✨'
      : percent > 0
        ? 'In progress'
        : 'Ready to start'

  filteredTasks.forEach(task => {
    const li = document.createElement('li')
    li.className = `task-item ${task.completed ? 'done' : ''}`

    li.innerHTML = `
      <label class="task-left" style="${readOnly ? 'cursor: default;' : ''}">
        <input type="checkbox" ${task.completed ? 'checked' : ''} ${readOnly ? 'disabled' : ''}>
        <span class="tag-badge">${task.tag || 'Task'}</span>
        <span class="task-text"></span>
      </label>
      ${readOnly ? '' : '<button type="button" class="delete-btn" title="Delete task">✕</button>'}
    `

    li.querySelector('.task-text').textContent = task.title

    if (!readOnly) {
      li.querySelector('input[type="checkbox"]').addEventListener('change', async (e) => {
        task.completed = e.target.checked
        saveTasksToLocalStorage()
        renderAll()

        await supabase
          .from('tasks')
          .update({ completed: task.completed })
          .eq('id', task.id)
      })

      li.querySelector('.delete-btn').addEventListener('click', async () => {
        allTasks = allTasks.filter(t => t.id !== task.id)
        saveTasksToLocalStorage()
        renderAll()

        await supabase
          .from('tasks')
          .delete()
          .eq('id', task.id)
      })
    }

    taskListEl.appendChild(li)
  })
}

function renderWeeklyMomentum() {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  weekGridEl.innerHTML = ''

  for (let i = -6; i <= 0; i++) {
    const d = new Date()
    d.setDate(d.getDate() + i)
    const dateStr = getLocalDateString(d)
    const dayLabel = days[d.getDay()]

    const hasCompleted = allTasks.some(t => t.task_date === dateStr && t.completed)
    const box = document.createElement('div')
    box.className = `day-box ${hasCompleted ? 'completed' : ''}`
    box.textContent = dayLabel
    box.title = dateStr
    weekGridEl.appendChild(box)
  }
}

async function addTask() {
  if (isPastDate(datePickerEl.value)) return

  const title = taskInput.value.trim()
  if (!title) return

  const newTask = {
    id: crypto.randomUUID(),
    user_id: currentUser.id,
    title: title,
    tag: taskTagEl.value,
    completed: false,
    task_date: datePickerEl.value
  }

  taskInput.value = ''

  allTasks.push(newTask)
  saveTasksToLocalStorage()
  renderAll()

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
  renderAll()
})
btnToday.addEventListener('click', () => {
  datePickerEl.value = getOffsetDateString(0)
  renderAll()
})
btnTomorrow.addEventListener('click', () => {
  datePickerEl.value = getOffsetDateString(1)
  renderAll()
})

datePickerEl.addEventListener('change', renderAll)
addTaskBtn.addEventListener('click', addTask)
taskInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') addTask()
})

logoutBtn.addEventListener('click', async () => {
  await supabase.auth.signOut()
  window.location.href = '../Account/Login/login.html'
})

init()

