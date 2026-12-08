import { supabase } from '../Auth/auth.js'

const avatarUploadEl = document.getElementById('avatar-upload')
const profileAvatarImgEl = document.getElementById('profile-avatar-img')
const avatarInitialEl = document.getElementById('avatar-initial')

const displayNameEl = document.getElementById('display-name')
const usernameHandleEl = document.getElementById('username-handle')
const joinedDateEl = document.getElementById('joined-date')

const statCompletedEl = document.getElementById('stat-completed')
const statRateEl = document.getElementById('stat-rate')
const statDaysEl = document.getElementById('stat-days')

const editFullnameEl = document.getElementById('edit-fullname')
const editBioEl = document.getElementById('edit-bio')
const editEmailEl = document.getElementById('edit-email')
const saveProfileBtn = document.getElementById('save-profile-btn')
const saveMsgEl = document.getElementById('save-msg')
const logoutBtn = document.getElementById('logout-btn')

let currentUser = null

function renderAvatar(src, fallbackLetter) {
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

async function initProfile() {
  const { data: { session } } = await supabase.auth.getSession()

  if (!session) {
    window.location.href = '../Account/Login/login.html'
    return
  }

  currentUser = session.user
  const username = currentUser.user_metadata?.username || currentUser.email.split('@')[0]
  const fullName = currentUser.user_metadata?.full_name || username
  const bio = currentUser.user_metadata?.bio || ''

  // Render Avatar (localStorage photo or initial)
  const savedAvatar = localStorage.getItem(`winday_avatar_${currentUser.id}`)
  renderAvatar(savedAvatar, username.charAt(0).toUpperCase())

  // Render Identity
  displayNameEl.textContent = fullName
  usernameHandleEl.textContent = `@${username}`
  editFullnameEl.value = fullName
  editBioEl.value = bio
  editEmailEl.value = currentUser.email

  const joined = new Date(currentUser.created_at).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric'
  })
  joinedDateEl.textContent = `Member since ${joined}`

  // Calculate Task Stats from localStorage
  const savedTasks = JSON.parse(localStorage.getItem(`winday_tasks_${currentUser.id}`) || '[]')
  const totalTasks = savedTasks.length
  const completedTasks = savedTasks.filter(t => t.completed).length
  const completionRate = totalTasks === 0 ? 0 : Math.round((completedTasks / totalTasks) * 100)
  const activeDays = new Set(savedTasks.filter(t => t.completed).map(t => t.task_date)).size

  statCompletedEl.textContent = completedTasks
  statRateEl.textContent = `${completionRate}%`
  statDaysEl.textContent = activeDays
}

// Handle Profile Picture Upload & Resize (200x200)
avatarUploadEl.addEventListener('change', (e) => {
  const file = e.target.files[0]
  if (!file) return

  const reader = new FileReader()
  reader.onload = (event) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      const size = 200
      canvas.width = size
      canvas.height = size
      const ctx = canvas.getContext('2d')

      // Center-crop to square
      const minSide = Math.min(img.width, img.height)
      const sx = (img.width - minSide) / 2
      const sy = (img.height - minSide) / 2
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size)

      const dataUrl = canvas.toDataURL('image/jpeg', 0.82)
      localStorage.setItem(`winday_avatar_${currentUser.id}`, dataUrl)
      renderAvatar(dataUrl, '')
      saveMsgEl.textContent = 'Profile picture updated! ✨'
      setTimeout(() => (saveMsgEl.textContent = ''), 2500)
    }
    img.src = event.target.result
  }
  reader.readAsDataURL(file)
})

// Save Display Name & Bio
saveProfileBtn.addEventListener('click', async () => {
  const newName = editFullnameEl.value.trim()
  const newBio = editBioEl.value.trim()

  saveMsgEl.textContent = 'Saving...'

  const { error } = await supabase.auth.updateUser({
    data: {
      full_name: newName,
      bio: newBio
    }
  })

  await supabase
    .from('profiles')
    .update({ full_name: newName, bio: newBio })
    .eq('id', currentUser.id)

  if (error) {
    saveMsgEl.textContent = error.message
  } else {
    displayNameEl.textContent = newName || usernameHandleEl.textContent
    saveMsgEl.textContent = 'Saved! ✨'
    setTimeout(() => (saveMsgEl.textContent = ''), 2500)
  }
})

logoutBtn.addEventListener('click', async () => {
  await supabase.auth.signOut()
  window.location.href = '../Account/Login/login.html'
})

initProfile()

