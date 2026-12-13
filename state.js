// Общее состояние и простая шина событий между модулями

class Bus {
    constructor() { this.map = new Map(); }
    on(name, fn) {
        if (!this.map.has(name)) this.map.set(name, new Set());
        this.map.get(name).add(fn);
        return () => this.map.get(name).delete(fn);
    }
    emit(name, ...args) {
        this.map.get(name)?.forEach(fn => {
            try { fn(...args); } catch (e) { console.error(`Ошибка в обработчике "${name}"`, e); }
        });
    }
}

export const bus = new Bus();

export const state = {
    me: null,
    chats: [],            // порядок: последние сверху
    active: null,         // id открытого чата
    msgs: new Map(),      // chatId -> { items, hasMore, loaded }
    online: new Set(),    // id пользователей в сети
    typing: new Map(),    // chatId -> Map(userId -> timeoutId)
    users: new Map(),     // id -> { id, username, display_name, avatar_url }
    connected: true,
};

export const findChat = id => state.chats.find(c => c.id === id);
export const activeChat = () => findChat(state.active);
export const isOnline = userId => state.online.has(userId);

export function cacheUser(u) {
    if (!u || u.id == null) return;
    state.users.set(u.id, { ...state.users.get(u.id), ...u });
}

export function moveToTop(chat) {
    const i = state.chats.indexOf(chat);
    if (i > 0) { state.chats.splice(i, 1); state.chats.unshift(chat); }
}

export function upsertChat(chat) {
    const i = state.chats.findIndex(c => c.id === chat.id);
    if (i >= 0) state.chats[i] = chat; else state.chats.unshift(chat);
    return chat;
}

export function resetState() {
    state.me = null; state.chats = []; state.active = null;
    state.msgs.clear(); state.online.clear(); state.typing.clear(); state.users.clear();
}
