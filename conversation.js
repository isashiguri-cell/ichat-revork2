// Окно переписки: шапка, сообщения, ввод
import { api } from './api.js';
import { bus, state, activeChat, findChat, cacheUser, isOnline } from './state.js';
import { h, icon, avatar, chatAvatar, timeHM, dayKey, dayLabel, linkify, plural, toast } from './dom.js';
import { showMenu, confirmDialog, openLightbox, openChatInfo } from './modals.js';
import { sendTyping } from './realtime.js';

const el = {};
const drafts = new Map();      // chatId -> черновик
let reply = null;              // сообщение, на которое отвечаем
let editing = null;            // сообщение, которое правим
let attach = null;             // { file, url }
let sending = false;
let stick = true;              // лента прижата к низу
let newCount = 0;              // новых сообщений, пока читали выше
let loadingOlder = false;
let lastTypingSent = 0;
let readTimer = null;

const GROUP_GAP = 5 * 60 * 1000;

export function initConversation() {
    for (const id of ['pane-empty', 'conv', 'back-btn', 'conv-info', 'conv-avatar', 'conv-title', 'conv-sub', 'msg-scroll', 'load-older',
        'msg-list', 'jump', 'frozen-note', 'composer', 'ctx-bar', 'ctx-icon', 'ctx-title', 'ctx-snippet', 'ctx-close', 'attach-bar',
        'attach-thumb', 'attach-name', 'attach-remove', 'composer-form', 'attach-btn', 'file-input', 'msg-input', 'send-btn']) {
        el[id] = document.getElementById(id);
    }
    el['back-btn'].append(icon('back'));
    el['jump'].append(icon('down'));
    el['ctx-close'].append(icon('close', 16));
    el['attach-remove'].append(icon('close', 16));
    el['attach-btn'].append(icon('attach'));
    el['send-btn'].append(icon('send', 18));

    el['back-btn'].onclick = () => bus.emit('close-chat');
    el['conv-info'].onclick = () => { const chat = activeChat(); if (chat) openChatInfo(chat); };
    el['ctx-close'].onclick = cancelContext;
    el['attach-btn'].onclick = () => el['file-input'].click();
    el['file-input'].onchange = () => { const f = el['file-input'].files[0]; el['file-input'].value = ''; if (f) setAttachment(f); };
    el['attach-remove'].onclick = () => setAttachment(null);
    el['composer-form'].addEventListener('submit', e => { e.preventDefault(); submit(); });
    el['jump'].onclick = () => { newCount = 0; scrollToBottom(true); };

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
