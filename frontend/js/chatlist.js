// Список чатов слева и поиск людей
import { api } from './api.js';
import { bus, state, upsertChat } from './state.js';
import { h, icon, avatar, chatAvatar, listTime, toast } from './dom.js';

let listEl, resultsEl, searchEl;
let timer = null;

export function initChatList() {
    listEl = document.getElementById('chat-list');
    resultsEl = document.getElementById('search-results');
    searchEl = document.getElementById('search');
    document.getElementById('search-icon')?.append(icon('search', 18));
    searchEl.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(runSearch, 250); });
    searchEl.addEventListener('keydown', e => { if (e.key === 'Escape') { searchEl.value = ''; runSearch(); } });
}

export async function loadChats() {
    state.chats = await api.get('/api/chats');
    renderChatList();
    bus.emit('chats:loaded');
}

function preview(chat) {
    const last = chat.last_message;
    if (!last) return { text: chat.type === 'dm' ? 'Напишите первым' : 'Пока нет сообщений', muted: true };
    if (last.deleted) return { text: 'Сообщение удалено', muted: true };
    const own = last.sender_id === state.me.id ? 'Вы: ' : '';
    const who = !own && chat.type !== 'dm' && state.users.get(last.sender_id)?.display_name;
    const body = last.text || (last.has_image ? 'Фото' : '');
    return { text: own + (who ? who + ': ' : '') + body, muted: false };
}

function chatItem(chat) {
    const p = preview(chat);
    const active = chat.id === state.active;
    return h('button', {
        type: 'button', class: 'chat-item' + (active ? ' active' : ''), 'aria-current': active ? 'true' : null,
        onClick: () => bus.emit('open-chat', chat.id),
    },
        chatAvatar(chat, 48),
        h('span', { class: 'ci-main' },
            h('span', { class: 'ci-top' }, h('span', { class: 'ci-title' }, chat.title),
                chat.last_message ? h('time', { class: 'ci-time' }, listTime(chat.last_message.created_at)) : null),
            h('span', { class: 'ci-bottom' }, h('span', { class: 'ci-preview' + (p.muted ? ' muted' : '') }, p.text),
                chat.unread > 0 ? h('span', { class: 'badge', 'aria-label': `Непрочитанных: ${chat.unread}` }, chat.unread > 99 ? '99+' : chat.unread) : null)));
}

export function renderChatList() {
    if (!listEl) return;
    listEl.replaceChildren(...(state.chats.length ? state.chats.map(chatItem)
        : [h('div', { class: 'list-empty' }, 'Чатов пока нет. Найдите человека по @юзернейму или создайте группу')]));
    const unread = state.chats.reduce((sum, c) => sum + c.unread, 0);
    document.title = unread ? `(${unread}) iChat` : 'iChat';
    if (searchEl?.value.trim()) runSearch();
}

async function runSearch() {
    const q = searchEl.value.trim();
    listEl.hidden = !!q;
    resultsEl.hidden = !q;
    if (!q) { resultsEl.replaceChildren(); return; }

    const needle = q.replace(/^@/, '').toLowerCase();
    const local = state.chats.filter(c => c.title.toLowerCase().includes(needle) || c.peer?.username.includes(needle));
    const nodes = local.length ? [h('div', { class: 'list-title' }, 'Ваши чаты'), ...local.map(chatItem)] : [];

    if (needle.length >= 2) {
        try {
            const users = await api.get('/api/users/search?q=' + encodeURIComponent(needle));
            if (searchEl.value.trim() !== q) return;
            const knownPeerIds = new Set(state.chats.filter(c => c.type === 'dm' && c.peer).map(c => c.peer.id));
            const globalUsers = users.filter(u => !knownPeerIds.has(u.id));
            if (globalUsers.length) {
                nodes.push(h('div', { class: 'list-title' }, 'Люди в iChat'));
                for (const u of globalUsers) {
                    nodes.push(h('button', {
                        type: 'button',
                        class: 'chat-item',
                        onClick: async () => {
                            try {
                                const chat = await api.post('/api/chats/dm', { username: u.username });
                                upsertChat(chat);
                                searchEl.value = '';
                                runSearch();
                                renderChatList();
                                bus.emit('open-chat', chat.id);
                            } catch (err) {
                                toast(err.message, 'error');
                            }
                        }
                    },
                        avatar(u, 48),
                        h('span', { class: 'ci-main' },
                            h('span', { class: 'ci-top' }, h('span', { class: 'ci-title' }, u.display_name)),
                            h('span', { class: 'ci-bottom' }, h('span', { class: 'ci-preview muted' }, '@' + u.username)))));
                }
            }
        } catch { /* игнорируем ошибку поиска при быстром вводе */ }
    }

    if (!nodes.length) {
        nodes.push(h('div', { class: 'list-empty' }, 'Никого не найдено'));
    }
    resultsEl.replaceChildren(...nodes);
}
