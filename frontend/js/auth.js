// Экран входа и регистрации
import { api } from './api.js';
import { bus, state } from './state.js';
import { $, icon } from './dom.js';

let mode = 'login';
let captchaId = '';
let checkTimer = null;

const el = {};

export function initAuth() {
    for (const id of ['auth', 'auth-form', 'tab-login', 'tab-register', 'f-display', 'a-display', 'a-user', 'a-user-hint',
        'a-pass', 'a-toggle', 'a-trap', 'f-captcha', 'a-q', 'a-captcha', 'a-refresh', 'a-error', 'a-submit']) {
        el[id] = document.getElementById(id);
    }
    el['a-refresh']?.append(icon('refresh', 16));

    el['tab-login'].onclick = () => setMode('login');
    el['tab-register'].onclick = () => setMode('register');
    el['a-refresh'].onclick = loadCaptcha;
    el['a-toggle'].onclick = () => {
        const show = el['a-pass'].type === 'password';
        el['a-pass'].type = show ? 'text' : 'password';
        el['a-toggle'].textContent = show ? 'Скрыть' : 'Показать';
    };
    el['a-user'].addEventListener('input', onUsernameInput);
    el['auth-form'].addEventListener('submit', submit);
}

export function showAuth(message = '') {
    const bootEl = document.getElementById('boot');
    const appEl = document.getElementById('app');
    if (bootEl) bootEl.hidden = true;
    if (appEl) appEl.hidden = true;
    el['auth'].hidden = false;
    el['a-pass'].value = '';
    setError(message);
    setMode(mode);
    el['a-user'].focus();
}

export function hideAuth() {
    el['auth'].hidden = true;
}

function setError(text) { el['a-error'].textContent = text || ''; }

function setMode(next) {
    mode = next;
    const reg = mode === 'register';
    el['tab-login'].setAttribute('aria-selected', String(!reg));
    el['tab-register'].setAttribute('aria-selected', String(reg));
    el['f-display'].hidden = !reg;
    el['f-captcha'].hidden = !reg;
    el['a-submit'].textContent = reg ? 'Создать аккаунт' : 'Войти';
    el['a-pass'].autocomplete = reg ? 'new-password' : 'current-password';
    setError('');
    setHint('', '');
    if (reg) { loadCaptcha(); onUsernameInput(); }
}

function setHint(text, kind) {
    el['a-user-hint'].textContent = text;
    el['a-user-hint'].className = 'hint ' + kind;
}

function onUsernameInput() {
    if (mode !== 'register') return;
    clearTimeout(checkTimer);
    const value = el['a-user'].value.trim();
    if (!value) { setHint('', ''); return; }
    checkTimer = setTimeout(async () => {
        try {
            const r = await api.get('/api/auth/check-username?u=' + encodeURIComponent(value));
            if (el['a-user'].value.trim() === value) setHint(r.message, r.available ? 'ok' : 'bad');
        } catch { /* подсказка необязательна */ }
    }, 300);
}

async function loadCaptcha() {
    el['a-q'].textContent = 'Загружаем пример…';
    el['a-captcha'].value = '';
    try {
        const c = await api.get('/api/captcha');
        captchaId = c.captcha_id;
        el['a-q'].textContent = c.question;
    } catch (e) {
        captchaId = '';
        el['a-q'].textContent = 'Не удалось загрузить пример';
    }
}

async function submit(e) {
    e.preventDefault();
    const username = el['a-user'].value.trim();
    const password = el['a-pass'].value;
    if (!username || !password) {
        setError('Введите юзернейм и пароль');
        return;
    }

    el['a-submit'].disabled = true;
    setError('');

    try {
        let user;
        if (mode === 'register') {
            user = await api.post('/api/auth/register', {
                username,
                password,
                display_name: el['a-display'].value.trim(),
                captcha_id: captchaId,
                captcha_answer: el['a-captcha'].value.trim(),
                website_trap: el['a-trap'].value,
            });
        } else {
            user = await api.post('/api/auth/login', {
                username,
                password,
            });
        }
        bus.emit('authed', user);
    } catch (err) {
        setError(err.message || 'Ошибка входа');
        if (mode === 'register') loadCaptcha();
    } finally {
        el['a-submit'].disabled = false;
    }
}
