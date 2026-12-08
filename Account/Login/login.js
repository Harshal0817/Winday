if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then(() => console.log('Winday SW active'))
      .catch((err) => console.error('SW error:', err));
  });
}

import { supabase } from '../../Auth/auth.js'

const emailInput = document.getElementById('email')
const passwordInput = document.getElementById('password')
const loginBtn = document.getElementById('login-btn')
const msg = document.getElementById('msg')

loginBtn.addEventListener('click', async () => {
  msg.textContent = 'Logging in...'

  const { data, error } = await supabase.auth.signInWithPassword({
    email: emailInput.value,
    password: passwordInput.value
  })

  if (error) {
    msg.textContent = error.message
  } else {
    window.location.href = '../../Home/home.html'
  }
})

