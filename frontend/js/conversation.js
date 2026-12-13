// Окно переписки: шапка, сообщения, ввод
import { api } from './api.js';
import { bus, state, activeChat, findChat, cacheUser, isOnline } from './state.js';
import { h, icon, avatar, chatAvatar, timeHM, dayKey, dayLabel, linkify, plural, toast } from './dom.js';
import { showMenu, confirmDialog, openLightbox, openChatInfo } from './modals.js';
import { sendTyping } from './realtime.js';

const el = {};
const drafts = new Map();
let reply = null;
let editing = null;
let attach = null;
let sending = false;
let stick = true;
let newCount = 0;
let loadingOlder = false;
let lastTypingSent = 0;
let readTimer = null;

export function initConversation() {
    for (const id of ['pane-empty', 'conv', 'back-btn', 'conv-info', 'conv-avatar', 'conv-title', 'conv-sub', 'msg-scroll', 'load-older',
        'msg-list', 'jump', 'frozen-note', 'composer', 'ctx-bar', 'ctx-icon', 'ctx-title', 'ctx-snippet', 'ctx-close', 'attach-bar',
        'attach-thumb', 'attach-name', 'attach-remove', 'composer-form', 'attach-btn', 'file-input', 'msg-input', 'send-btn']) {
        el[id] = document.getElementById(id);
    }
    el['back-btn']?.append(icon('back'));
    el['jump']?.append(icon('down'));
    el['ctx-close']?.append(icon('close', 16));
    el['attach-remove']?.append(icon('close', 16));
    el['attach-btn']?.append(icon('attach'));
    el['send-btn']?.append(icon('send', 18));

    el['back-btn'].onclick = () => bus.emit('close-chat');
    el['conv-info'].onclick = () => { const chat = activeChat(); if (chat) openChatInfo(chat); };
    el['ctx-close'].onclick = cancelContext;
    el['attach-btn'].onclick = () => el['file-input'].click();
    el['file-input'].onchange = () => { const f = el['file-input'].files[0]; el['file-input'].value = ''; if (f) setAttachment(f); };
    el['attach-remove'].onclick = () => setAttachment(null);
    el['composer-form'].addEventListener('submit', e => { e.preventDefault(); submit(); });
    el['jump'].onclick = () => { newCount = 0; scrollToBottom(true); };
    el['load-older'].onclick = loadOlderMessages;

    const input = el['msg-input'];
    input.addEventListener('input', () => { autoGrow(); onTyping(); updateSendState(); });
    input.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover: hover)').matches) { e.preventDefault(); submit(); }
        if (e.key === 'Escape' && (reply || editing)) cancelContext();
    });
    input.addEventListener('paste', e => {
        const file = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'));
        if (file) { e.preventDefault(); setAttachment(file); }
    });
    el['pane-empty'].parentElement.addEventListener('dragover', e => e.preventDefault());
    el['pane-empty'].parentElement.addEventListener('drop', e => {
        e.preventDefault();
        const file = [...(e.dataTransfer?.files || [])].find(f => f.type.startsWith('image/'));
        if (file && state.active) setAttachment(file);
    });
    el['msg-scroll'].addEventListener('scroll', () => {
        const s = el['msg-scroll'];
        stick = s.scrollHeight - s.scrollTop - s.clientHeight < 60;
        el['jump'].hidden = stick;
    });
}

export async function showConversation(chatId) {
    if (state.active) drafts.set(state.active, el['msg-input'].value);
    state.active = chatId;
    el['pane-empty'].hidden = true;
    el['conv'].hidden = false;
    cancelContext();
    setAttachment(null);
    el['msg-input'].value = drafts.get(chatId) || '';
    autoGrow();
    updateSendState();
    renderHeader();
    refreshComposer();
    await reloadActive();
    scrollToBottom(false);
    markReadSoon(chatId);
}

export function closeConversation() {
    if (state.active) drafts.set(state.active, el['msg-input'].value);
    state.active = null;
    if (el['conv']) el['conv'].hidden = true;
    if (el['pane-empty']) el['pane-empty'].hidden = false;
}

export function resetConversation() {
    drafts.clear();
    cancelContext();
    setAttachment(null);
}

export function refreshComposer() {
    if (!el['composer']) return;
    const frozen = state.me?.status === 'frozen';
    el['frozen-note'].hidden = !frozen;
    el['composer'].hidden = frozen;
}

export function renderHeader() {
    const chat = activeChat();
    if (!chat || !el['conv-title']) return;
    el['conv-avatar'].replaceChildren(chatAvatar(chat, 40));
    el['conv-title'].textContent = chat.title;

    const typingMap = state.typing.get(chat.id);
    if (typingMap && typingMap.size > 0) {
        el['conv-sub'].textContent = 'печатает…';
        el['conv-sub'].className = 'online';
        return;
    }

    if (chat.type === 'dm' && chat.peer) {
        const online = isOnline(chat.peer.id);
        el['conv-sub'].textContent = online ? 'в сети' : '@' + chat.peer.username;
        el['conv-sub'].className = online ? 'online' : '';
    } else {
        const cnt = chat.member_count || 0;
        el['conv-sub'].textContent = `${cnt} ${plural(cnt, 'участник', 'участника', 'участников')}`;
        el['conv-sub'].className = '';
    }
}
export async function reloadActive() {
    const chatId = state.active;
    if (!chatId) return;
    const data = await api.get(`/api/chats/${chatId}/messages`);
    if (state.active !== chatId) return;
    const items = Array.isArray(data) ? data : (data.items || []);
    for (const m of items) if (m.sender) cacheUser(m.sender);
    state.msgs.set(chatId, { items, hasMore: Boolean(data.has_more), loaded: true });
    renderMessages();
}

async function loadOlderMessages() {
    const chatId = state.active;
    const bucket = state.msgs.get(chatId);
    if (!chatId || !bucket || !bucket.hasMore || loadingOlder || !bucket.items.length) return;
    loadingOlder = true;
    const oldestId = bucket.items[0].id;
    const s = el['msg-scroll'];
    const prevH = s.scrollHeight;
    try {
        const data = await api.get(`/api/chats/${chatId}/messages?before=${oldestId}`);
        const older = Array.isArray(data) ? data : (data.items || []);
        for (const m of older) if (m.sender) cacheUser(m.sender);
        bucket.items = [...older, ...bucket.items];
        bucket.hasMore = Boolean(data.has_more);
        renderMessages();
        s.scrollTop = s.scrollHeight - prevH;
    } finally {
        loadingOlder = false;
    }
}

export function onMessageAdded(msg) {
    const bucket = state.msgs.get(msg.chat_id);
    if (!bucket) return;
    if (!bucket.items.some(m => m.id === msg.id)) {
        bucket.items.push(msg);
        renderMessages();
        if (stick) scrollToBottom(true);
        else { newCount += 1; el['jump'].hidden = false; }
    }
}

export function renderMessages() {
    const chat = activeChat();
    const bucket = chat && state.msgs.get(chat.id);
    if (!chat || !bucket || !el['msg-list']) return;

    el['load-older'].hidden = !bucket.hasMore;
    const nodes = [];
    let lastDay = '';

    for (const m of bucket.items) {
        const dk = dayKey(m.created_at);
        if (dk !== lastDay) {
            lastDay = dk;
            nodes.push(h('div', { class: 'day-sep' }, h('span', {}, dayLabel(m.created_at))));
        }

        const own = m.sender_id === state.me?.id;
        const sender = m.sender || state.users.get(m.sender_id);
        const bubble = h('div', {
            class: 'bubble' + (own ? ' out' : ' in') + (m.deleted ? ' deleted' : ''),
            onContextmenu: e => { if (!m.deleted) { e.preventDefault(); openMsgMenu(m, own, e.clientX, e.clientY); } },
        });

        if (!own && chat.type !== 'dm' && sender) {
            bubble.append(h('div', { class: 'b-author' }, sender.display_name));
        }
        if (m.reply_to && !m.deleted) {
            bubble.append(h('div', { class: 'b-reply' }, m.reply_to.text || 'Фото'));
        }
        if (m.deleted) {
            bubble.append(h('div', { class: 'b-text' }, 'Сообщение удалено'));
        } else {
            if (m.image_url) {
                bubble.append(h('img', {
                    class: 'b-img', src: m.image_url, alt: 'Фото',
                    onClick: () => openLightbox(m.image_url),
                }));
            }
            if (m.text) {
                bubble.append(h('div', { class: 'b-text' }, linkify(m.text)));
            }
        }

        bubble.append(h('div', { class: 'b-meta' },
            m.edited_at && !m.deleted ? h('span', {}, 'изм.') : null,
            h('time', {}, timeHM(m.created_at))));

        nodes.push(h('div', { class: 'msg-row' + (own ? ' out' : ' in') }, bubble));
    }
    el['msg-list'].replaceChildren(...nodes);
}

function openMsgMenu(msg, own, x, y) {
    const items = [
        { icon: 'reply', label: 'Ответить', onClick: () => setReply(msg) },
        own && msg.text ? { icon: 'edit', label: 'Изменить', onClick: () => setEdit(msg) } : null,
        own || state.me?.is_admin ? {
            icon: 'trash', label: 'Удалить', danger: true,
            onClick: async () => {
                if (await confirmDialog({ title: 'Удалить сообщение?', text: 'Оно исчезнет для всех участников.', confirmText: 'Удалить', danger: true })) {
                    await api.del(`/api/messages/${msg.id}`);
                    reloadActive();
                }
            }
        } : null,
    ];
    showMenu(items, x, y);
}

function setReply(msg) {
    editing = null;
    reply = msg;
    el['ctx-bar'].hidden = false;
    el['ctx-icon'].replaceChildren(icon('reply', 16));
    el['ctx-title'].textContent = 'Ответ';
    el['ctx-snippet'].textContent = msg.text || 'Фото';
    el['msg-input'].focus();
}

function setEdit(msg) {
    reply = null;
    editing = msg;
    el['ctx-bar'].hidden = false;
    el['ctx-icon'].replaceChildren(icon('edit', 16));
    el['ctx-title'].textContent = 'Редактирование';
    el['ctx-snippet'].textContent = msg.text;
    el['msg-input'].value = msg.text;
    autoGrow();
    updateSendState();
    el['msg-input'].focus();
}

function cancelContext() {
    reply = null;
    editing = null;
    if (el['ctx-bar']) el['ctx-bar'].hidden = true;
}

function setAttachment(file) {
    if (attach?.url) URL.revokeObjectURL(attach.url);
    attach = file ? { file, url: URL.createObjectURL(file) } : null;
    if (el['attach-bar']) {
        el['attach-bar'].hidden = !attach;
        if (attach) {
            el['attach-thumb'].src = attach.url;
            el['attach-name'].textContent = file.name;
        }
    }
    updateSendState();
}

function autoGrow() {
    const inp = el['msg-input'];
    if (!inp) return;
    inp.style.height = 'auto';
    inp.style.height = Math.min(inp.scrollHeight, 130) + 'px';
}

function updateSendState() {
    if (!el['send-btn']) return;
    const hasText = el['msg-input'].value.trim().length > 0;
    el['send-btn'].disabled = sending || (!hasText && !attach);
}

function onTyping() {
    const now = Date.now();
    if (state.active && now - lastTypingSent > 2500) {
        lastTypingSent = now;
        sendTyping(state.active);
    }
}

export function markReadSoon(chatId) {
    clearTimeout(readTimer);
    readTimer = setTimeout(() => {
        const chat = findChat(chatId);
        const bucket = state.msgs.get(chatId);
        const lastMsg = bucket?.items?.[bucket.items.length - 1];
        if (chat && chat.unread > 0 && lastMsg) {
            chat.unread = 0;
            api.post(`/api/chats/${chatId}/read`, { message_id: lastMsg.id }).catch(() => {});
        }
    }, 400);
}

function scrollToBottom(smooth) {
    const s = el['msg-scroll'];
    if (!s) return;
    s.scrollTo({ top: s.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    stick = true;
    el['jump'].hidden = true;
}

async function submit() {
    if (sending || !state.active) return;
    const text = el['msg-input'].value.trim();
    if (!text && !attach) return;

    sending = true;
    updateSendState();
    try {
        if (editing) {
            await api.patch(`/api/messages/${editing.id}`, { text });
            cancelContext();
            el['msg-input'].value = '';
            reloadActive();
        } else {
            let image_url = "";
            if (attach) {
                const fd = new FormData();
                fd.append('file', attach.file);
                const up = await api.upload('/api/uploads', fd);
                image_url = up.url || "";
            }
            const msg = await api.post(`/api/chats/${state.active}/messages`, {
                text,
                image_url,
                reply_to_id: reply?.id || null,
            });
            el['msg-input'].value = '';
            drafts.delete(state.active);
            cancelContext();
            setAttachment(null);
            onMessageAdded(msg);
        }
    } catch (err) {
        toast(err.message, 'error');
    } finally {
        sending = false;
        autoGrow();
        updateSendState();
    }
}
