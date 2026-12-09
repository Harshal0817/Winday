if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then(() => console.log('Winday SW active'))
      .catch((err) => console.error('SW error:', err));
  });
}

import { supabase } from '../../Auth/auth.js'

const nameInput = document.getElementById('name')
const usernameInput = document.getElementById('username')
const emailInput = document.getElementById('email')
const passwordInput = document.getElementById('password')
const signupBtn = document.getElementById('signup-btn')
const msg = document.getElementById('msg')

const verifyModal = document.getElementById('verify-modal')
const userEmailSpan = document.getElementById('user-email')

signupBtn.addEventListener('click', async () => {
  // Clean username: lowercase, no spaces
  const cleanUsername = usernameInput.value.trim().toLowerCase().replace(/\s+/g, '')

  if (cleanUsername.length < 3) {
    msg.textContent = 'Username must be at least 3 characters.'
    return
  }

  msg.textContent = 'Checking username...'

  // 1. Check if username already exists
  const { data: existingUser } = await supabase
    .from('profiles')
    .select('username')
    .eq('username', cleanUsername)
    .maybeSingle()

  if (existingUser) {
    msg.textContent = 'That username is already taken. Try another!'
    return
  }

  msg.textContent = 'Creating account...'

  // 2. Sign up user & store username + full_name in metadata
  const { data, error } = await supabase.auth.signUp({
    email: emailInput.value,
    password: passwordInput.value,
    options: {
      data: {
        full_name: nameInput.value.trim(),
        username: cleanUsername
      },
      emailRedirectTo: window.location.origin + '/Account/Login/login.html'
    }
  })

  if (error) {
    msg.textContent = error.message
    return
  }

  // 3. Save to public.profiles table
  if (data.user) {
    await supabase.from('profiles').insert({
      id: data.user.id,
      username: cleanUsername,
      full_name: nameInput.value.trim()
    })
  }

  // If Supabase auto-logs in immediately (email confirmation off), go straight to v11
  if (data.session) {
    window.location.href = '../../v11/index.html'
    return
  }

  msg.textContent = ''
  userEmailSpan.textContent = emailInput.value
  verifyModal.classList.remove('hidden')
})

