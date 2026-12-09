import { supabase } from '../Auth/auth.js'

// DOM Elements
const chatContainerEl = document.querySelector('.chat-container')
const userSearchInput = document.getElementById('user-search-input')
const userSearchBtn = document.getElementById('user-search-btn')
const searchResultsEl = document.getElementById('search-results')
const conversationListEl = document.getElementById('conversation-list')

const noChatSelectedEl = document.getElementById('no-chat-selected')
const activeChatViewEl = document.getElementById('active-chat-view')
const mobileBackBtn = document.getElementById('mobile-back-btn')
const peerAvatarEl = document.getElementById('peer-avatar')
const peerUsernameEl = document.getElementById('peer-username')
const peerStatusEl = document.getElementById('peer-encryption-status')
const messagesFeedEl = document.getElementById('messages-feed')
const messageForm = document.getElementById('message-form')
const messageInput = document.getElementById('message-input')

let currentUser = null
let myPrivateKey = null
let activePeer = null
let activeSharedKey = null
let knownPeers = new Map() // userId -> profile object

// ==========================================
// 1. END-TO-END ENCRYPTION (Web Crypto API)
// ==========================================

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

function base64ToArrayBuffer(base64) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes.buffer
}

async function initUserEncryptionKeys(userId) {
  const storageKey = `winday_e2ee_priv_${userId}`
  const savedPrivJwk = localStorage.getItem(storageKey)

  if (savedPrivJwk) {
    myPrivateKey = await window.crypto.subtle.importKey(
      'jwk',
      JSON.parse(savedPrivJwk),
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveKey']
    )
    return
  }

  // Generate fresh ECDH P-256 key pair on this device
  const keyPair = await window.crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey']
  )

  myPrivateKey = keyPair.privateKey
  const exportedPriv = await window.crypto.subtle.exportKey('jwk', keyPair.privateKey)
  const exportedPub = await window.crypto.subtle.exportKey('jwk', keyPair.publicKey)

  // Save Private Key ONLY in local browser storage
  localStorage.setItem(storageKey, JSON.stringify(exportedPriv))

  // Publish Public Key to Supabase so peers can derive a shared secret
  await supabase.from('user_keys').upsert({
    user_id: userId,
    public_key: exportedPub,
    updated_at: new Date().toISOString()
  })
}

async function deriveSharedAESKey(peerPublicKeyJwk) {
  const peerPublicKey = await window.crypto.subtle.importKey(
    'jwk',
    peerPublicKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  )

  return await window.crypto.subtle.deriveKey(
    { name: 'ECDH', public: peerPublicKey },
    myPrivateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

async function encryptMessage(plainText, sharedKey) {
  // TextEncoder handles all UTF-8 characters including emojis seamlessly
  const encodedText = new TextEncoder().encode(plainText)
  const iv = window.crypto.getRandomValues(new Uint8Array(12))

  const encryptedBuffer = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    sharedKey,
    encodedText
  )

  return {
    ciphertext: arrayBufferToBase64(encryptedBuffer),
    iv: arrayBufferToBase64(iv)
  }
}

async function decryptMessage(ciphertextB64, ivB64, sharedKey) {
  try {
    const cipherBuffer = base64ToArrayBuffer(ciphertextB64)
    const ivBuffer = base64ToArrayBuffer(ivB64)

    const decryptedBuffer = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(ivBuffer) },
      sharedKey,
      cipherBuffer
    )

    return new TextDecoder().decode(decryptedBuffer)
  } catch (err) {
    return '🔒 [Encrypted with a different device key]'
  }
}

// ==========================================
// 2. USER SEARCH & CONVERSATION LIST
// ==========================================

async function searchUsers() {
  const query = userSearchInput.value.trim().toLowerCase().replace(/^@/, '')
  if (!query) {
    searchResultsEl.classList.add('hidden')
    return
  }

  searchResultsEl.classList.remove('hidden')
  searchResultsEl.innerHTML = '<div class="row-sub" style="padding:6px;">Searching...</div>'

  const { data: users, error } = await supabase
    .from('profiles')
    .select('id, username, full_name')
    .ilike('username', `%${query}%`)
    .neq('id', currentUser.id)
    .limit(5)

  if (error || !users || users.length === 0) {
    searchResultsEl.innerHTML = '<div class="row-sub" style="padding:6px;">No matching users found.</div>'
    return
  }

  searchResultsEl.innerHTML = ''
  users.forEach(user => {
    knownPeers.set(user.id, user)
    const item = document.createElement('div')
    item.className = 'user-row'
    item.innerHTML = `
      <div class="row-avatar">${user.username[0].toUpperCase()}</div>
      <div class="row-details">
        <div class="row-username">@${user.username}</div>
        <div class="row-sub">${user.full_name || 'Winday Member'}</div>
      </div>
    `
    item.addEventListener('click', () => {
      searchResultsEl.classList.add('hidden')
      userSearchInput.value = ''
      openChatWithUser(user)
    })
    searchResultsEl.appendChild(item)
  })
}

async function loadRecentConversations() {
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
    .select('id, username, full_name')
    .in('id', Array.from(peerIds))

  if (!profiles) return

  profiles.forEach(p => knownPeers.set(p.id, p))
  renderConversationSidebar()
}

function renderConversationSidebar() {
  if (knownPeers.size === 0) return

  conversationListEl.innerHTML = ''
  knownPeers.forEach(peer => {
    const li = document.createElement('li')
    li.className = `user-row ${activePeer && activePeer.id === peer.id ? 'active' : ''}`
    li.innerHTML = `
      <div class="row-avatar">${peer.username[0].toUpperCase()}</div>
      <div class="row-details">
        <div class="row-username">@${peer.username}</div>
        <div class="row-sub">🔒 End-to-end encrypted</div>
      </div>
    `
    li.addEventListener('click', () => openChatWithUser(peer))
    conversationListEl.appendChild(li)
  })
}
// ==========================================
// 3. CHAT WINDOW, MESSAGING & REALTIME
// ==========================================

async function openChatWithUser(peer) {
  activePeer = peer
  knownPeers.set(peer.id, peer)
  renderConversationSidebar()

  noChatSelectedEl.classList.add('hidden')
  activeChatViewEl.classList.remove('hidden')
  chatContainerEl.classList.add('chat-open')

  peerAvatarEl.textContent = peer.username[0].toUpperCase()
  peerUsernameEl.textContent = `@${peer.username}`
  messagesFeedEl.innerHTML = '<div class="empty-list-msg">Decrypting messages...</div>'

  // Fetch peer's public key
  const { data: keyData, error } = await supabase
    .from('user_keys')
    .select('public_key')
    .eq('user_id', peer.id)
    .single()

  if (error || !keyData) {
    activeSharedKey = null
    peerStatusEl.textContent = '⚠️ Waiting for user to open Chat once to generate keys'
    messagesFeedEl.innerHTML = `
      <div class="empty-list-msg">
        <strong>@${peer.username}</strong> hasn't activated encrypted chat yet. Ask them to open the Chats tab once so their encryption keys are created!
      </div>
    `
    messageInput.disabled = true
    return
  }

  messageInput.disabled = false
  peerStatusEl.textContent = '🔒 End-to-End Encrypted'
  activeSharedKey = await deriveSharedAESKey(keyData.public_key)

  // Fetch conversation history
  const { data: messages } = await supabase
    .from('messages')
    .select('*')
    .or(
      `and(sender_id.eq.${currentUser.id},receiver_id.eq.${peer.id}),and(sender_id.eq.${peer.id},receiver_id.eq.${currentUser.id})`
    )
    .order('created_at', { ascending: true })

  messagesFeedEl.innerHTML = ''
  if (!messages || messages.length === 0) {
    messagesFeedEl.innerHTML = '<div class="empty-list-msg">No messages yet. Say hello! 👋</div>'
    return
  }

  for (const msg of messages) {
    const plainText = await decryptMessage(msg.ciphertext, msg.iv, activeSharedKey)
    appendMessageBubble(plainText, msg.sender_id === currentUser.id, msg.created_at)
  }

  scrollToBottom()
}

function appendMessageBubble(text, isSent, timestamp) {
  const placeholder = messagesFeedEl.querySelector('.empty-list-msg')
  if (placeholder) placeholder.remove()

  const bubble = document.createElement('div')
  bubble.className = `msg-bubble ${isSent ? 'sent' : 'received'}`

  const timeStr = new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  const textNode = document.createElement('span')
  textNode.textContent = text // Safe from XSS while preserving all emojis & symbols

  const timeNode = document.createElement('span')
  timeNode.className = 'msg-time'
  timeNode.textContent = timeStr

  bubble.appendChild(textNode)
  bubble.appendChild(timeNode)
  messagesFeedEl.appendChild(bubble)
}

function scrollToBottom() {
  messagesFeedEl.scrollTop = messagesFeedEl.scrollHeight
}

messageForm.addEventListener('submit', async (e) => {
  e.preventDefault()
  const text = messageInput.value.trim()
  if (!text || !activePeer || !activeSharedKey) return

  messageInput.value = ''

  // Encrypt locally before sending to Supabase
  const { ciphertext, iv } = await encryptMessage(text, activeSharedKey)
  const nowIso = new Date().toISOString()

  // Optimistic UI render
  appendMessageBubble(text, true, nowIso)
  scrollToBottom()

  await supabase.from('messages').insert({
    sender_id: currentUser.id,
    receiver_id: activePeer.id,
    ciphertext,
    iv
  })
})

function subscribeToIncomingMessages() {
  supabase
    .channel('winday-e2ee-chat')
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `receiver_id=eq.${currentUser.id}`
      },
      async (payload) => {
        const newMsg = payload.new

        // If message is from currently open chat, decrypt and display immediately
        if (activePeer && newMsg.sender_id === activePeer.id && activeSharedKey) {
          const plainText = await decryptMessage(newMsg.ciphertext, newMsg.iv, activeSharedKey)
          appendMessageBubble(plainText, false, newMsg.created_at)
          scrollToBottom()
        } else {
          // Otherwise refresh sidebar so new sender appears
          loadRecentConversations()
        }
      }
    )
    .subscribe()
}

// ==========================================
// 4. INITIALIZATION & EVENTS
// ==========================================

userSearchBtn.addEventListener('click', searchUsers)
userSearchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') searchUsers()
})

mobileBackBtn.addEventListener('click', () => {
  chatContainerEl.classList.remove('chat-open')
})

async function init() {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) {
    window.location.href = '../Account/Login/login.html'
    return
  }

  currentUser = session.user
  await initUserEncryptionKeys(currentUser.id)
  await loadRecentConversations()
  subscribeToIncomingMessages()

  // Auto-open chat if navigated from Study Circle (?user=username)
  const params = new URLSearchParams(window.location.search)
  const targetUsername = params.get('user')
  if (targetUsername) {
    const { data: targetUser } = await supabase
      .from('profiles')
      .select('id, username, full_name')
      .eq('username', targetUsername)
      .single()

    if (targetUser && targetUser.id !== currentUser.id) {
      openChatWithUser(targetUser)
    }
  }
}

init()


