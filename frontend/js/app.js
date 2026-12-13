// Точка входа: запуск, маршруты и обработка событий сервера
import { api } from './api.js';
import { bus, state, findChat, upsertChat, moveToTop, cacheUser, resetState } from './state.js';
import { icon, avatar, toast } from './dom.js';
import { applyPrefs } from './theme.js';
import { initAuth, showAuth, hideAuth } from './auth.js';
import { initChatList, loadChats, renderChatList } from './chatlist.js';
import {
    initConversation, showConversation, closeConversation, renderHeader, renderMessages,
    refreshComposer, onMessageAdded, reloadActive, resetConversation, markReadSoon,
} from './conversation.js';
import { openSettings, openNewGroup } from './modals.js';
import { connectWS, disconnectWS } from './realtime.js';

const $id = id => document.getElementById(id);

// ---------- запуск ----------
async function boot() {
    applyPrefs();
    try { initAuth(); } catch (e) { console.error('initAuth error:', e); }
    try { initChatList(); } catch (e) { console.error('initChatList error:', e); }
    try { initConversation(); } catch (e) { console.error('initConversation error:', e); }
    try { initShell(); } catch (e) { console.error('initShell error:', e); }

    try {
        state.me = await api.get('/api/me');
        await startApp();
    } catch (e) {
        state.me = null;
        showAuth(e.status === 0 ? e.message : '');
    }
    const bootEl = $id('boot');
    if (bootEl) bootEl.hidden = true;
}

function initShell() {
    $id('new-group-btn')?.append(icon('users'));
    $id('settings-btn')?.append(icon('sliders'));
    if ($id('me-btn')) $id('me-btn').onclick = () => openSettings('profile');
    if ($id('settings-btn')) $id('settings-btn').onclick = () => openSettings('look');
    if ($id('new-group-btn')) $id('new-group-btn').onclick = openNewGroup;
}

async function startApp() {
    hideAuth();
    $id('app').hidden = false;
    paintMe();
    refreshComposer();
    try { await loadChats(); } catch (e) { toast(e.message, 'error'); }
    connectWS();
    route();
}

function paintMe() {
    if (!state.me) return;
    $id('me-avatar')?.replaceChildren(avatar(state.me, 40));
    if ($id('me-name')) $id('me-name').textContent = state.me.display_name;
    if ($id('me-user')) $id('me-user').textContent = '@' + state.me.username;
}

async function logout(callApi = true, message = '') {
    disconnectWS();
    if (callApi) { try { await api.post('/api/auth/logout'); } catch { /* всё равно выходим */ } }
    closeConversation();
    resetConversation();
    resetState();
    location.hash = '';
    document.title = 'iChat';
    $id('app').hidden = true;
    showAuth(message);
}

// ---------- маршрут: #/c/<id> ----------
const routeId = () => { const m = location.hash.match(/^#\/c\/(\d+)$/); return m ? Number(m[1]) : null; };

function route() {
    if (!state.me) return;
    const id = routeId();
    if (id && findChat(id)) {
        if (state.active !== id) showConversation(id);
    } else {
        if (id) { location.hash = ''; return; }
        if (state.active != null) closeConversation();
    }
    renderChatList();
}

window.addEventListener('hashchange', route);
bus.on('open-chat', id => { if (routeId() === id) route(); else location.hash = `#/c/${id}`; });
bus.on('close-chat', () => { location.hash = ''; });

// ---------- вход, выход и обновление профиля ----------
bus.on('authed', async user => { state.me = user; await startApp(); });
bus.on('unauthorized', () => logout(false, 'Сессия истекла, войдите снова'));
bus.on('logout', () => logout(true));
bus.on('me:updated', user => { state.me = user; paintMe(); refreshComposer(); });
bus.on('chats:loaded', route);

// ---------- события WebSocket в реальном времени ----------
bus.on('connection', (online, wasDown) => {
    if (online && wasDown) {
        loadChats().catch(() => {});
        if (state.active) reloadActive();
    }
});

bus.on('ws:forbidden', () => logout(false, 'Доступ к аккаунту ограничен'));

bus.on('ws:presence', ev => {
    if (ev.online_ids) {
        state.online = new Set(ev.online_ids);
    } else if (ev.user_id != null) {
        if (ev.online) state.online.add(ev.user_id);
        else state.online.delete(ev.user_id);
    }
    renderChatList();
    renderHeader();
});

bus.on('ws:typing', ev => {
    if (!ev.chat_id || ev.user_id === state.me?.id) return;
    if (!state.typing.has(ev.chat_id)) state.typing.set(ev.chat_id, new Map());
    const map = state.typing.get(ev.chat_id);
    clearTimeout(map.get(ev.user_id));
    map.set(ev.user_id, setTimeout(() => { map.delete(ev.user_id); renderHeader(); }, 3500));
    renderHeader();
});

bus.on('ws:message', ev => {
    const msg = ev.message;
    if (!msg) return;
    if (msg.sender) cacheUser(msg.sender);

    let chat = findChat(msg.chat_id);
    if (!chat) {
        loadChats().catch(() => {});
        return;
    }

    chat.last_message = msg;
    if (state.active === chat.id) {
        onMessageAdded(msg);
        markReadSoon(chat.id);
    } else if (msg.sender_id !== state.me?.id) {
        chat.unread = (chat.unread || 0) + 1;
    }
    moveToTop(chat);
    renderChatList();
});

bus.on('ws:message_updated', ev => {
    if (ev.chat_id === state.active) reloadActive();
    loadChats().catch(() => {});
});

bus.on('ws:read', ev => {
    const chat = findChat(ev.chat_id);
    if (chat && ev.chat_id === state.active) renderMessages();
});

bus.on('ws:chat_updated', ev => {
    if (ev.chat) upsertChat(ev.chat);
    renderChatList();
    if (ev.chat?.id === state.active) renderHeader();
});

bus.on('ws:user_status', ev => {
    if (state.me && ev.user_id === state.me.id) {
        state.me.status = ev.status;
        refreshComposer();
        if (ev.status === 'banned') logout(false, 'Аккаунт заблокирован');
    }
});

// Запуск приложения
boot();
