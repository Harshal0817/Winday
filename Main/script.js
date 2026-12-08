if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then(() => console.log('Winday PWA registered'))
      .catch((err) => console.error('SW failed:', err));
  });
}

// Check if Supabase has a saved login session in localStorage
function redirectIfLoggedIn() {
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    // Supabase stores persistent sessions under keys matching "sb-<project-ref>-auth-token"
    if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
      const sessionData = JSON.parse(localStorage.getItem(key) || '{}');
      if (sessionData && sessionData.access_token) {
        window.location.replace('../Home/home.html');
        return;
      }
    }
  }
}

redirectIfLoggedIn();

