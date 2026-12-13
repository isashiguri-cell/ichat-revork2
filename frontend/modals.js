// Окна: настройки, админ-панель, группы, подтверждения, меню, просмотр картинок
import { api } from './api.js';
import { bus, state, upsertChat, isOnline } from './state.js';
import { h, icon, avatar, chatAvatar, toast, plural } from './dom.js';
import { prefs, setPref, ACCENTS, SIZES } from './theme.js';

const root = () => document.getElementById('overlay-root');
const stack = [];
let menuEl = null;
let lightboxEl = null;

// ---------- основа ----------
export function openModal({ title, content, tabs = null, wide = false, onClose = null }) {
    const opener = document.activeElement;
    let closed = false;
    const body = h('div', { class: 'modal-body' }, content);
    const titleEl = h('h2', {}, title);
    const dialog = h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('div', { class: 'modal-head' }, titleEl,
            h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Закрыть', onClick: () => api_.close() }, icon('close'))),
        tabs, body);
    const backdrop = h('div', { class: 'backdrop', onPointerdown: e => { if (e.target === backdrop) api_.close(); } }, dialog);

    const api_ = {
        body,
        setBody(...nodes) { body.replaceChildren(...nodes.flat()); },
        close() {
            if (closed) return;
            closed = true;
            stack.splice(stack.indexOf(api_), 1);
            backdrop.remove();
            opener?.focus?.();
            onClose?.();
        },
    };
    stack.push(api_);
    root().append(backdrop);
    (dialog.querySelector('input, textarea, select') || dialog.querySelector('.modal-head button'))?.focus();
    return api_;
}

export function confirmDialog({ title, text, confirmText = 'Подтвердить', danger = false }) {
    return new Promise(resolve => {
        let done = false;
        const finish = value => { if (done) return; done = true; modal.close(); resolve(value); };
        const yes = h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), type: 'button', onClick: () => finish(true) }, confirmText);
        const no = h('button', { class: 'btn', type: 'button', onClick: () => finish(false) }, 'Отмена');
        const modal = openModal({ title, content: [h('p', {}, text), h('div', { class: 'modal-actions' }, no, yes)], onClose: () => finish(false) });
        yes.focus();
    });
}

export function showMenu(items, x, y) {
    closeMenu();
    menuEl = h('div', { class: 'menu', role: 'menu' }, items.filter(Boolean).map(item =>
        h('button', { type: 'button', role: 'menuitem', class: item.danger ? 'danger' : '', onClick: () => { closeMenu(); item.onClick(); } },
            icon(item.icon, 18), item.label)));
    root().append(menuEl);
    const r = menuEl.getBoundingClientRect();
    menuEl.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
    menuEl.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
    menuEl.querySelector('button')?.focus();
}

export function closeMenu() { menuEl?.remove(); menuEl = null; }

export function openLightbox(url) {
    lightboxEl?.remove();
