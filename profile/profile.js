import { supabase } from '../Auth/auth.js'

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then(() => console.log('Winday SW active'))
      .catch((err) => console.error('SW error:', err))
  })
}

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

  // Render Avatar from Supabase cloud metadata first, fallback to localStorage
  const cloudAvatar = currentUser.user_metadata?.avatar_url
  const localAvatar = localStorage.getItem(`winday_avatar_${currentUser.id}`)
  const savedAvatar = cloudAvatar || localAvatar

  if (cloudAvatar) {
    localStorage.setItem(`winday_avatar_${currentUser.id}`, cloudAvatar)
  }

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

// Handle Profile Picture Upload, Resize (200x200) & Sync to Supabase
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

      // Center-crop to square
      const minSide = Math.min(img.width, img.height)
      const sx = (img.width - minSide) / 2
      const sy = (img.height - minSide) / 2
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size)

      const dataUrl = canvas.toDataURL('image/jpeg', 0.8)

      // 1. Save locally for instant offline display
      localStorage.setItem(`winday_avatar_${currentUser.id}`, dataUrl)
      renderAvatar(dataUrl, '')

      // 2. Sync to Supabase user_metadata so all devices see it
      const { error } = await supabase.auth.updateUser({
        data: { avatar_url: dataUrl }
      })

      if (error) {
        saveMsgEl.textContent = 'Saved locally, cloud sync failed.'
      } else {
        saveMsgEl.textContent = 'Profile picture synced across devices! ✨'
      }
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

// Log Out from bottom of Profile Page
if (logoutBtn) {
  logoutBtn.addEventListener('click', async () => {
    await supabase.auth.signOut()
    window.location.href = '../Account/Login/login.html'
  })
}

initProfile()
