// WebSocket: события с сервера. Сам приходит только «печатает».
import { bus, state } from './state.js';

let ws = null;
let attempt = 0;
let reconnectTimer = null;
let pingTimer = null;
let wanted = false;

export function connectWS() {
    wanted = true;
    open();
}

export function disconnectWS() {
    wanted = false;
    clearTimeout(reconnectTimer);
    clearInterval(pingTimer);
    ws?.close();
    ws = null;
}

export function sendTyping(chatId) {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'typing', chat_id: chatId }));
}

function open() {
    if (!wanted || (ws && ws.readyState <= WebSocket.OPEN)) return;
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${scheme}://${location.host}/ws`);

    ws.onopen = () => {
        const wasDown = attempt > 0;
        attempt = 0;
        state.connected = true;
        bus.emit('connection', true, wasDown);
        clearInterval(pingTimer);
        // Render закрывает молчащие соединения, поэтому раз в 25 секунд напоминаем о себе
        pingTimer = setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send('{"type":"ping"}'), 25000);
    };

    ws.onmessage = e => {
        let event;
        try { event = JSON.parse(e.data); } catch { return; }
        bus.emit('ws:' + event.type, event);
    };

    ws.onclose = e => {
        clearInterval(pingTimer);
        ws = null;
        if (!wanted) return;
        if (e.code === 4401) { bus.emit('unauthorized'); return; }
        if (e.code === 4403) { bus.emit('ws:forbidden'); return; }
        state.connected = false;
        bus.emit('connection', false);
        attempt += 1;
        reconnectTimer = setTimeout(open, Math.min(1000 * 2 ** (attempt - 1), 15000));
    };
}

// Вернулись на вкладку: проверяем соединение сразу, а не ждём таймер
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && wanted && !ws) { clearTimeout(reconnectTimer); open(); }
});
window.addEventListener('online', () => { if (wanted && !ws) { clearTimeout(reconnectTimer); open(); } });
