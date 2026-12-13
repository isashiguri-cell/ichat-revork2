// Точка входа: запуск, маршруты и обработка событий сервера
import { api } from './api.js';
import { bus, state, findChat, moveToTop, cacheUser, resetState } from './state.js';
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
    initAuth();
    initChatList();
    initConversation();
    initShell();
    try {
        state.me = await api.get('/api/me');
        await startApp();
    } catch (e) {
        state.me = null;
        showAuth(e.status === 0 ? e.message : '');
    }
    $id('boot').hidden = true;
}

function initShell() {
    $id('new-group-btn').append(icon('users'));
    $id('settings-btn').append(icon('sliders'));
    $id('me-btn').onclick = () => openSettings('profile');
    $id('settings-btn').onclick = () => openSettings('look');
    $id('new-group-btn').onclick = openNewGroup;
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
    $id('me-avatar').replaceChildren(avatar(state.me, 40));
    $id('me-name').textContent = state.me.display_name;
    $id('me-user').textContent = '@' + state.me.username;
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

// ---------- вход и выход ----------
bus.on('authed', async user => { state.me = user; await startApp(); });
