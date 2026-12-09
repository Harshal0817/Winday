const CACHE_NAME = 'winday-v11.1.0';
const CORE_ASSETS = [
  '/Main/index.html',
  '/Main/style.css',
  '/Main/script.js',
  '/Home/home.html',
  '/Home/home.css',
  '/Home/home.js',
  '/Account/Login/login.html',
  '/Account/Login/login.css',
  '/Account/Login/login.js',
  '/Account/Signup/signup.html',
  '/Account/Signup/signup.css',
  '/Account/Signup/signup.js',
  '/profile/profile.html',
  '/profile/profile.css',
  '/profile/profile.js',
  '/Auth/auth.js',
  '/Auth/supabase.js',
  '/manifest.json',
  '/Assets/Logo.png',
  '/Assets/logo-192.png',
  '/Assets/logo-512.png'
];

// Install: Cache all core app files
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS))
  );
  self.skipWaiting();
});

// Activate: Clean up old cache versions
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

// Fetch: Serve cached files fast, keep Supabase API calls live
self.addEventListener('fetch', (event) => {
  if (event.request.url.includes('supabase.co')) {
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      return cached || fetch(event.request);
    })
  );
});

