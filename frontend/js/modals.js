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
    lightboxEl = h('div', { class: 'lightbox', onClick: () => { lightboxEl?.remove(); lightboxEl = null; } },
        h('img', { src: url, alt: 'Фото' }));
    root().append(lightboxEl);
}

// ---------- настройки, оформление и админ-панель ----------
export function openSettings(initialTab = 'profile') {
    let tab = initialTab;
    const tabsList = [
        { id: 'profile', label: 'Профиль' },
        { id: 'look', label: 'Оформление' },
        state.me?.is_admin ? { id: 'admin', label: 'Админ-панель' } : null,
    ].filter(Boolean);

    const tabButtons = {};
    const tabBar = h('div', { class: 'modal-tabs' }, tabsList.map(t => {
        const btn = h('button', {
            type: 'button',
            class: 'm-tab' + (t.id === tab ? ' active' : ''),
            onClick: () => switchTab(t.id),
        }, t.label);
        tabButtons[t.id] = btn;
        return btn;
    }));

    const modal = openModal({ title: 'Настройки', content: [], tabs: tabBar, wide: true });

    function switchTab(next) {
        tab = next;
        for (const [k, btn] of Object.entries(tabButtons)) {
            btn.classList.toggle('active', k === tab);
        }
        if (tab === 'profile') renderProfileTab();
        else if (tab === 'look') renderLookTab();
        else if (tab === 'admin') renderAdminTab();
    }

    function renderProfileTab() {
        const nameInp = h('input', { value: state.me?.display_name || '', maxlength: 40 });
        const userInp = h('input', { value: state.me?.username || '', maxlength: 32 });
        const fileInp = h('input', { type: 'file', accept: 'image/*', hidden: true });
        const avaWrap = h('div', {}, avatar(state.me, 64));

        fileInp.onchange = async () => {
            const f = fileInp.files[0];
            if (!f) return;
            try {
                const fd = new FormData();
                fd.append('file', f);
                const up = await api.upload('/api/uploads', fd);
                const updated = await api.patch('/api/me', { avatar_url: up.url });
                state.me = updated;
                avaWrap.replaceChildren(avatar(state.me, 64));
                bus.emit('me:updated', updated);
                toast('Аватар обновлён', 'ok');
            } catch (e) { toast(e.message, 'error'); }
        };

        const saveBtn = h('button', {
            type: 'button', class: 'btn primary',
            onClick: async () => {
                try {
                    const updated = await api.patch('/api/me', {
                        display_name: nameInp.value.trim(),
                        username: userInp.value.trim(),
                    });
                    state.me = updated;
                    bus.emit('me:updated', updated);
                    toast('Профиль сохранён', 'ok');
                } catch (e) { toast(e.message, 'error'); }
            }
        }, 'Сохранить');

        const logoutBtn = h('button', {
            type: 'button', class: 'btn danger',
            onClick: () => { modal.close(); bus.emit('logout'); }
        }, 'Выйти из аккаунта');

        modal.setBody(
            h('div', { class: 'profile-row' }, avaWrap,
                h('button', { type: 'button', class: 'btn small', onClick: () => fileInp.click() }, 'Сменить фото'), fileInp),
            h('label', { class: 'field' }, h('span', {}, 'Имя в чате'), nameInp),
            h('label', { class: 'field' }, h('span', {}, 'Юзернейм'), h('div', { class: 'input-wrap' }, h('b', {}, '@'), userInp)),
            h('div', { class: 'modal-actions' }, logoutBtn, saveBtn)
        );
    }

    function renderLookTab() {
        const themes = [
            { id: 'auto', name: 'Авто' },
            { id: 'light', name: 'Светлая' },
            { id: 'dark', name: 'Тёмная' },
        ];
        const themeRow = h('div', { class: 'seg' }, themes.map(t =>
            h('button', {
                type: 'button',
                'aria-selected': String(prefs.theme === t.id),
                onClick: () => { setPref('theme', t.id); renderLookTab(); }
            }, t.name)));

        const accentRow = h('div', { class: 'swatches' }, ACCENTS.map(a =>
            h('button', {
                type: 'button',
                class: 'swatch' + (prefs.accent === a.id ? ' active' : ''),
                style: `background:${a.color}`,
                title: a.name,
                onClick: () => { setPref('accent', a.id); renderLookTab(); }
            })));

        const sizeRow = h('div', { class: 'seg' }, SIZES.map(s =>
            h('button', {
                type: 'button',
                'aria-selected': String(prefs.size === s.id),
                onClick: () => { setPref('size', s.id); renderLookTab(); }
            }, s.name)));

        modal.setBody(
            h('div', { class: 'field' }, h('span', {}, 'Тема'), themeRow),
            h('div', { class: 'field' }, h('span', {}, 'Акцентный цвет'), accentRow),
            h('div', { class: 'field' }, h('span', {}, 'Размер текста'), sizeRow)
        );
    }

    async function renderAdminTab() {
        modal.setBody(h('p', {}, 'Загрузка данных…'));
        try {
            const data = await api.get('/api/admin/overview');
            const userNodes = (data.users || []).map(u => {
                const isMe = u.id === state.me?.id;
                return h('div', { class: 'admin-row' },
                    h('div', {}, h('strong', {}, u.display_name), ` (@${u.username}) `,
                        u.status === 'frozen' ? '❄️' : u.status === 'banned' ? '⛔' : '🟢',
                        h('div', { class: 'muted' }, `IP: ${u.last_ip || '—'}`)),
                    isMe ? null : h('div', { class: 'admin-btns' },
                        h('button', {
                            type: 'button', class: 'btn small',
                            onClick: async () => {
                                const next = u.status === 'frozen' ? 'active' : 'frozen';
                                await api.patch(`/api/admin/users/${u.id}`, { status: next });
                                renderAdminTab();
                            }
                        }, u.status === 'frozen' ? 'Разморозить' : 'Заморозить'),
                        h('button', {
                            type: 'button', class: 'btn small danger',
                            onClick: async () => {
                                const next = u.status === 'banned' ? 'active' : 'banned';
                                await api.patch(`/api/admin/users/${u.id}`, { status: next });
                                renderAdminTab();
                            }
                        }, u.status === 'banned' ? 'Разбанить' : 'Бан'),
                        u.last_ip ? h('button', {
                            type: 'button', class: 'btn small danger',
                            onClick: async () => {
                                await api.post('/api/admin/ip-bans', { ip: u.last_ip });
                                renderAdminTab();
                            }
                        }, 'Бан IP') : null));
            });

            const ipNodes = (data.banned_ips || []).map(b =>
                h('div', { class: 'admin-row' },
                    h('span', {}, b.ip),
                    h('button', {
                        type: 'button', class: 'btn small',
                        onClick: async () => {
                            await api.del(`/api/admin/ip-bans/${encodeURIComponent(b.ip)}`);
                            renderAdminTab();
                        }
                    }, 'Разбанить IP')));

            modal.setBody(
                h('h3', {}, 'Пользователи'), ...userNodes,
                h('h3', {}, 'Заблокированные IP'), ...(ipNodes.length ? ipNodes : [h('p', { class: 'muted' }, 'Список пуст')])
            );
        } catch (e) {
            modal.setBody(h('p', { class: 'form-error' }, e.message));
        }
    }

    switchTab(tab);
}

// ---------- создание группы и инфо о чате ----------
export function openNewGroup() {
    const titleInp = h('input', { placeholder: 'Название группы', maxlength: 60 });
    const modal = openModal({
        title: 'Новая группа',
        content: [
            h('label', { class: 'field' }, h('span', {}, 'Название'), titleInp),
            h('div', { class: 'modal-actions' },
                h('button', {
                    type: 'button', class: 'btn primary',
                    onClick: async () => {
                        const title = titleInp.value.trim();
                        if (!title) return;
                        try {
                            const chat = await api.post('/api/chats/group', { title, member_ids: [] });
                            upsertChat(chat);
                            modal.close();
                            bus.emit('open-chat', chat.id);
                        } catch (e) { toast(e.message, 'error'); }
                    }
                }, 'Создать'))
        ]
    });
}

export function openChatInfo(chat) {
    openModal({
        title: chat.title,
        content: [
            h('div', { class: 'profile-row' }, chatAvatar(chat, 64),
                h('div', {}, h('strong', {}, chat.title),
                    h('div', { class: 'muted' }, chat.type === 'dm' && chat.peer ? '@' + chat.peer.username : `${chat.member_count || 0} участников`)))
        ]
    });
}
