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
let activePeer = null
let knownPeers = new Map() // userId -> profile object

// ==========================================
// 1. USER SEARCH & CONVERSATION LIST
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
        <div class="row-sub">${peer.full_name || 'Direct Message'}</div>
      </div>
    `
    li.addEventListener('click', () => openChatWithUser(peer))
    conversationListEl.appendChild(li)
  })
}

// ==========================================
// 2. CHAT WINDOW, MESSAGING & REALTIME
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
  peerStatusEl.textContent = peer.full_name || 'Winday Member'
  messagesFeedEl.innerHTML = '<div class="empty-list-msg">Loading messages...</div>'

  const { data: messages, error } = await supabase
    .from('messages')
    .select('*')
    .or(
      `and(sender_id.eq.${currentUser.id},receiver_id.eq.${peer.id}),and(sender_id.eq.${peer.id},receiver_id.eq.${currentUser.id})`
    )
    .order('created_at', { ascending: true })

  messagesFeedEl.innerHTML = ''
  if (error || !messages || messages.length === 0) {
    messagesFeedEl.innerHTML = '<div class="empty-list-msg">No messages yet. Say hello! 👋</div>'
    return
  }

  messages.forEach(msg => {
    appendMessageBubble(msg.content, msg.sender_id === currentUser.id, msg.created_at)
  })

  scrollToBottom()
}

function appendMessageBubble(text, isSent, timestamp) {
  const placeholder = messagesFeedEl.querySelector('.empty-list-msg')
  if (placeholder) placeholder.remove()

  const bubble = document.createElement('div')
  bubble.className = `msg-bubble ${isSent ? 'sent' : 'received'}`

  const timeStr = new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  const textNode = document.createElement('span')
  textNode.textContent = text // Safely renders all characters, symbols & emojis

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
  if (!text || !activePeer) return

  messageInput.value = ''
  const nowIso = new Date().toISOString()

  // Optimistic UI render
  appendMessageBubble(text, true, nowIso)
  scrollToBottom()

  await supabase.from('messages').insert({
    sender_id: currentUser.id,
    receiver_id: activePeer.id,
    content: text
  })
})

function subscribeToIncomingMessages() {
  supabase
    .channel('winday-chat-realtime')
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `receiver_id=eq.${currentUser.id}`
      },
      (payload) => {
        const newMsg = payload.new

        if (activePeer && newMsg.sender_id === activePeer.id) {
          appendMessageBubble(newMsg.content, false, newMsg.created_at)
          scrollToBottom()
        } else {
          loadRecentConversations()
        }
      }
    )
    .subscribe()
}

// ==========================================
// 3. INITIALIZATION & EVENTS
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

