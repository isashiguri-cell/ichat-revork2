/* ==================== iChat 3.0 — Полная сборка (Часть 1/20) ==================== */
const CACHE_PREFIX = "ichat_v3_";
const SUPER_ADMIN = "ichat";

let authMode = "login", captchaId = "", checkTimer = null, searchTimer = null, peopleTimer = null;
let me = null, chats = [], activeChatId = null, activeChatObj = null, messages = [], hasMore = false, peerLastReadId = 0;
let onlineSet = new Set(), typingMap = new Map(), myStickers = [], activeStories = [];
let replyTo = null, editMsg = null, attachFile = null, ws = null, wsPingTimer = null, lastTypingSent = 0;
let activeChatFolder = "all", mediaRecMode = "voice", mediaRecorder = null, recChunks = [], recTimer = null, recSec = 0;
let holdTimer = null, isHoldingRec = false, pinBuffer = "", pickerTab = "emoji";
let snowEnabled = localStorage.getItem(CACHE_PREFIX + "snow") !== "off";
let soundEnabled = localStorage.getItem(CACHE_PREFIX + "sound") !== "off";

const ACCENTS = ["#38bdf8", "#fbbf24", "#3dd68c", "#ff5c77", "#a855f7", "#ec4899"];
const PREMIUM_THEMES = new Set(["forest-mist", "material-peach", "ui-glass", "midnight-gold"]);
const PRESET_FONTS = {
    system: { label: "Системный", css: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif", size: "15px" },
    nunito: { label: "Nunito", css: "'Nunito', system-ui, sans-serif", size: "15px" },
    minecraft: { label: "Minecraft", css: "'Press Start 2P', monospace", size: "12px" },
    mono: { label: "JetBrains Mono", css: "'JetBrains Mono', monospace", size: "14px" },
    serif: { label: "Playfair", css: "'Playfair Display', Georgia, serif", size: "15px" }
};
const WALLPAPERS = [
    { name: "По умолчанию", css: "", thumb: "#111829" },
    { name: "Северное сияние", css: "radial-gradient(circle at 20% 15%, #0f3642 0%, #0b101d 80%)", thumb: "linear-gradient(135deg, #0f3642, #0b101d)" },
    { name: "Новогодняя ночь", css: "radial-gradient(circle at 80% 10%, #2e183b 0%, #0b101d 75%)", thumb: "linear-gradient(135deg, #2e183b, #0b101d)" },
    { name: "Золотой иней", css: "radial-gradient(circle at 50% 0%, #332712 0%, #0b101d 80%)", thumb: "linear-gradient(135deg, #332712, #0b101d)" }
];
const QUICK_EMOJIS = ["🎄", "🥂", "❄️", "✨", "🎁", "❤️", "🔥", "😂", "👍", "😭", "😮", "🎉", "😎", "🤝", "💯", "🚀", "👑", "💎", "⚡", "🤯", "🥳", "🙏", "🥰", "🤔", "👀", "💀", "🤡", "🫡", "🫶", "😈", "🌟", "🍀"];
const BASE_REACTIONS = ["🎄", "❤️", "🔥", "🥂", "😂", "👍", "❄️", "✨"];
const PREM_REACTIONS = ["👑", "💎", "🚀", "⚡", "🤯", "💯"];
const GIFTS_LIST = [
    { emoji: "🎄", name: "Новогодняя ёлка", prem: false },
    { emoji: "🧸", name: "Плюшевый мишка", prem: false },
    { emoji: "🎂", name: "Праздничный торт", prem: false },
    { emoji: "🌹", name: "Алая роза", prem: false },
    { emoji: "👑", name: "Золотая корона", prem: true },
    { emoji: "💎", name: "Бриллиант iChat", prem: true },
    { emoji: "🚀", name: "Звёздная ракета", prem: true },
    { emoji: "🏆", name: "Кубок легенды", prem: true }
];

const VERIFIED_SVG = `<span class="verified-badge" title="Подтверждённый аккаунт"><svg viewBox="0 0 24 24"><path d="M12 2l2.4 2.1 3.1-.3.8 3 2.7 1.6-1.1 2.9 1.1 2.9-2.7 1.6-.8 3-3.1-.3L12 22l-2.4-2.1-3.1.3-.8-3-2.7-1.6 1.1-2.9L3 9.8l2.7-1.6.8-3 3.1.3L12 2zm-1.2 13.2l5.6-5.6-1.4-1.4-4.2 4.2-2-2-1.4 1.4 3.4 3.4z"/></svg></span>`;
const SVG_AI_BOT = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="8" width="18" height="12" rx="3"/><path d="M12 2v6"/><circle cx="12" cy="2" r="1.5"/><circle cx="9" cy="14" r="1.5"/><circle cx="15" cy="14" r="1.5"/></svg>`;

const CacheStore = {
    get(key, fallback = null) {
        try { const raw = localStorage.getItem(CACHE_PREFIX + key); return raw ? JSON.parse(raw) : fallback; }
        catch { return fallback; }
    },
    set(key, val) {
        try { localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(val)); } catch {}
    },
    clearSession() {
        try {
            Object.keys(localStorage)
                .filter(k => k.startsWith(CACHE_PREFIX + "me") || k.startsWith(CACHE_PREFIX + "msgs_"))
                .forEach(k => localStorage.removeItem(k));
        } catch {}
    }
};

function escHtml(s) {
    return String(s || "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function compressImageFile(file, maxSide = 1280, quality = 0.84) {
    return new Promise(resolve => {
        if (!file || !file.type.startsWith("image/") || file.type === "image/gif" || file.size < 320 * 1024) return resolve(file);
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
            URL.revokeObjectURL(url);
            let { width, height } = img;
            if (width > maxSide || height > maxSide) {
                if (width > height) { height = Math.round((height * maxSide) / width); width = maxSide; }
                else { width = Math.round((width * maxSide) / height); height = maxSide; }
            }
            const canvas = document.createElement("canvas");
            canvas.width = width; canvas.height = height;
            canvas.getContext("2d").drawImage(img, 0, 0, width, height);
            canvas.toBlob(blob => {
                if (!blob || blob.size >= file.size) return resolve(file);
                const cleanName = (file.name || "photo").replace(/\.[^.]+$/, "") + ".jpg";
                resolve(new File([blob], cleanName, { type: "image/jpeg" }));
            }, "image/jpeg", quality);
        };
        img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
        img.src = url;
    });
}

async function api(method, url, body = null, isForm = false) {
    if (isForm && body instanceof FormData) {
        const rawFile = body.get("file");
        if (rawFile instanceof File && rawFile.type.startsWith("image/")) {
            const maxS = url.endsWith("/avatar") ? 480 : 1280;
            const comp = await compressImageFile(rawFile, maxS, 0.84);
            body.set("file", comp, comp.name);
        }
    }
    const opts = { method, credentials: "same-origin" };
    if (body !== null) {
        if (isForm) opts.body = body;
        else { opts.headers = { "Content-Type": "application/json" }; opts.body = JSON.stringify(body); }
    }
    const res = await fetch(url, opts);
    let data = null;
    try { data = await res.json(); } catch {}
    if (!res.ok) throw new Error(typeof data?.detail === "string" ? data.detail : `Ошибка сервера (${res.status})`);
    return data;
}
/* ==================== Запуск приложения и PIN-код (Часть 2/20) ==================== */
window.addEventListener("DOMContentLoaded", async () => {
    restoreCustomization();
    initCustomStudio();
    initMediaPickers();
    initSnowfall();
    updateCountdown();
    setInterval(updateCountdown, 60000);
    document.addEventListener("paste", handlePasteImage);

    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/static/sw.js").catch(() => {});

    const savedPin = localStorage.getItem(CACHE_PREFIX + "app_pin");
    updatePinStatusLabel();
    if (savedPin && savedPin.length === 4) {
        document.getElementById("pin-lock-screen").style.display = "flex";
    }

    const urlParams = new URLSearchParams(location.search);
    const refCode = urlParams.get("ref");
    if (refCode) localStorage.setItem(CACHE_PREFIX + "pending_ref", refCode);

    try {
        me = await api("GET", "/api/me");
        if (me.username?.toLowerCase() === SUPER_ADMIN) { me.role = "admin"; me.verified = true; me.is_premium = true; }
        CacheStore.set("me", me);
        await startApp();

        const dmUser = urlParams.get("dm");
        if (dmUser) {
            history.replaceState({}, "", "/");
            const chat = await api("POST", "/api/chats/dm", { username: dmUser });
            await loadChats();
            openChat(chat.id);
        }
    } catch {
        CacheStore.clearSession();
        document.getElementById("app-screen").style.display = "none";
        document.getElementById("auth-screen").style.display = "flex";
    }
});

async function startApp() {
    document.getElementById("auth-screen").style.display = "none";
    document.getElementById("app-screen").style.display = "flex";
    paintMe();
    connectWS();
    await Promise.all([loadChats(), loadStories(), loadMyStickers()]);
    renderUpdates();
}

function hasPremium() {
    return Boolean(me?.is_premium) || (me?.username || "").toLowerCase() === SUPER_ADMIN;
}

function isAdminUser() {
    return me?.role === "admin" || (me?.username || "").toLowerCase() === SUPER_ADMIN;
}

function pressPinKey(digit) {
    if (pinBuffer.length >= 4) return;
    pinBuffer += digit;
    renderPinDots();
    if (pinBuffer.length === 4) {
        const expected = localStorage.getItem(CACHE_PREFIX + "app_pin");
        if (pinBuffer === expected) {
            pinBuffer = "";
            renderPinDots();
            document.getElementById("pin-lock-screen").style.display = "none";
        } else {
            const hint = document.getElementById("pin-lock-hint");
            if (hint) { hint.textContent = "Неверный PIN-код!"; hint.style.color = "var(--danger, #f87171)"; }
            setTimeout(() => { pinBuffer = ""; renderPinDots(); }, 350);
        }
    }
}

function pressPinBack() {
    pinBuffer = pinBuffer.slice(0, -1);
    renderPinDots();
}

function renderPinDots() {
    document.querySelectorAll("#pin-dots .pin-dot").forEach((d, i) => d.classList.toggle("filled", i < pinBuffer.length));
}

function resetPinForgot() {
    if (!confirm("Сбросить PIN-код? Для безопасности будет выполнен выход из аккаунта.")) return;
    localStorage.removeItem(CACHE_PREFIX + "app_pin");
    logout();
}

function setupAppPinCode() {
    const cur = localStorage.getItem(CACHE_PREFIX + "app_pin");
    const promptMsg = cur
        ? "PIN-код уже установлен.\nВведите новый 4-значный PIN или оставьте пустым для отключения:"
        : "Придумайте 4-значный код-пароль (только цифры):";
    const code = prompt(promptMsg);
    if (code === null) return;
    if (cur && code.trim() === "") {
        localStorage.removeItem(CACHE_PREFIX + "app_pin");
        updatePinStatusLabel();
        alert("Код-пароль отключён");
        return;
    }
    if (!/^\d{4}$/.test(code.trim())) { alert("PIN-код должен состоять ровно из 4 цифр!"); return; }
    localStorage.setItem(CACHE_PREFIX + "app_pin", code.trim());
    updatePinStatusLabel();
    alert("Код-пароль сохранён!");
}

function updatePinStatusLabel() {
    const lbl = document.getElementById("pin-status-lbl");
    if (lbl) lbl.textContent = localStorage.getItem(CACHE_PREFIX + "app_pin") ? "Код-пароль активен (4 цифры)" : "Код-пароль не установлен";
}

function updateCountdown() {
    const el = document.getElementById("ny-countdown");
    if (!el) return;
    const diff = new Date(2027, 0, 1, 0, 0, 0) - new Date();
    if (diff <= 0) { el.textContent = "🎉 С Новым 2027 Годом! Ура!"; return; }
    el.textContent = `🎄 До Нового 2027 года: ${Math.floor(diff / 86400000)} дн. ${Math.floor((diff % 86400000) / 3600000)} ч.`;
}

function initSnowfall() {
    const canvas = document.getElementById("snow-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    let w = canvas.width = window.innerWidth, h = canvas.height = window.innerHeight;
    window.addEventListener("resize", () => { w = canvas.width = window.innerWidth; h = canvas.height = window.innerHeight; });
    const flakes = Array.from({ length: 42 }, () => ({
        x: Math.random() * w, y: Math.random() * h, r: Math.random() * 2.4 + 1, s: Math.random() * 0.7 + 0.35, d: Math.random() * 1.5
    }));
    (function draw() {
        ctx.clearRect(0, 0, w, h);
        if (snowEnabled) {
            ctx.fillStyle = "rgba(235, 246, 255, 0.55)";
            ctx.beginPath();
            for (const f of flakes) {
                ctx.moveTo(f.x, f.y); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
                f.y += f.s; f.x += Math.sin(f.y * 0.015 + f.d) * 0.35;
                if (f.y > h) { f.y = -5; f.x = Math.random() * w; }
            }
            ctx.fill();
        }
        requestAnimationFrame(draw);
    })();
}

function toggleSnow() {
    snowEnabled = !snowEnabled;
    localStorage.setItem(CACHE_PREFIX + "snow", snowEnabled ? "on" : "off");
    const btn = document.getElementById("snow-toggle-btn");
    if (btn) btn.textContent = snowEnabled ? "Включён" : "Выключен";
}
/* ==================== Дизайн, Темы, Шрифты и Уведомления (Часть 3/20) ==================== */
function applySiteTheme(themeName, resetOverrides = true) {
    if (PREMIUM_THEMES.has(themeName) && me && !hasPremium()) { openPremiumModal(); return; }
    if (resetOverrides) {
        localStorage.removeItem(CACHE_PREFIX + "accent"); document.documentElement.style.removeProperty("--accent");
        localStorage.removeItem(CACHE_PREFIX + "wall"); document.documentElement.style.removeProperty("--chat-wall");
    }
    document.documentElement.setAttribute("data-theme", themeName);
    localStorage.setItem(CACHE_PREFIX + "theme", themeName);
    document.querySelectorAll(".theme-btn").forEach(b => b.classList.toggle("active", b.dataset.t === themeName));
    const colors = { "new-year": "#0b101d", "forest-mist": "#07130e", "material-peach": "#121010", "dragon-glass": "#07110e", "winter-fun": "#10192b", "cyber-neon": "#0c0818", "midnight-gold": "#0d0c0a" };
    document.getElementById("meta-theme-color")?.setAttribute("content", colors[themeName] || "#0b101d");
    initCustomStudio();
}

function restoreCustomization() {
    applySiteTheme(localStorage.getItem(CACHE_PREFIX + "theme") || "new-year", false);
    const snowBtn = document.getElementById("snow-toggle-btn");
    if (snowBtn) snowBtn.textContent = snowEnabled ? "Включён" : "Выключен";
    const acc = localStorage.getItem(CACHE_PREFIX + "accent");
    if (acc) { document.documentElement.style.setProperty("--accent", acc); const p = document.getElementById("color-picker"); if (p) p.value = acc; }
    const wall = localStorage.getItem(CACHE_PREFIX + "wall");
    if (wall) document.documentElement.style.setProperty("--chat-wall", wall);
    const fData = localStorage.getItem(CACHE_PREFIX + "font_data"), fName = localStorage.getItem(CACHE_PREFIX + "font_name"), pKey = localStorage.getItem(CACHE_PREFIX + "font_preset");
    if (fData && fName) injectFontFace(fData, fName);
    else if (pKey && PRESET_FONTS[pKey]) applyPresetFont(pKey);
}

function initCustomStudio() {
    const sw = document.getElementById("accent-swatches");
    if (sw) {
        const cur = (localStorage.getItem(CACHE_PREFIX + "accent") || "").toLowerCase();
        sw.innerHTML = ACCENTS.map(c => `<button type="button" class="swatch ${c.toLowerCase() === cur ? "active" : ""}" style="background:${c}" onclick="applyAccent('${c}')"></button>`).join("");
    }
    const wp = document.getElementById("wall-presets");
    if (wp) wp.innerHTML = WALLPAPERS.map((w, i) => `<div class="wall-thumb" style="background:${w.thumb}" title="${w.name}" onclick="applyWallpaper(${i})"></div>`).join("");
}

function applyAccent(color) {
    document.documentElement.style.setProperty("--accent", color);
    localStorage.setItem(CACHE_PREFIX + "accent", color);
    const p = document.getElementById("color-picker"); if (p) p.value = color;
    initCustomStudio();
}

function applyPresetFont(key) {
    const f = PRESET_FONTS[key] || PRESET_FONTS.system;
    localStorage.removeItem(CACHE_PREFIX + "font_data"); localStorage.removeItem(CACHE_PREFIX + "font_name");
    document.getElementById("custom-user-font")?.remove();
    localStorage.setItem(CACHE_PREFIX + "font_preset", key);
    document.documentElement.style.setProperty("--font-main", f.css);
    document.documentElement.style.setProperty("--msg-size", f.size);
    document.body.style.fontFamily = f.css;
    const st = document.getElementById("font-status"); if (st) st.textContent = "Шрифт: " + f.label;
}

function injectFontFace(dataUrl, fileName) {
    let el = document.getElementById("custom-user-font");
    if (!el) { el = document.createElement("style"); el.id = "custom-user-font"; document.head.appendChild(el); }
    el.textContent = `@font-face { font-family: 'UserCustomFont'; src: url('${dataUrl}'); }`;
    document.documentElement.style.setProperty("--font-main", "'UserCustomFont', system-ui, sans-serif");
    document.body.style.fontFamily = "'UserCustomFont', system-ui, sans-serif";
    const st = document.getElementById("font-status"); if (st) st.textContent = "Свой шрифт: " + fileName;
}

function uploadCustomFont(e) {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    if (!hasPremium()) { openPremiumModal(); return; }
    if (f.size > 3 * 1024 * 1024) { alert("Максимум 3 МБ"); return; }
    const r = new FileReader();
    r.onload = () => {
        try { localStorage.setItem(CACHE_PREFIX + "font_data", r.result); localStorage.setItem(CACHE_PREFIX + "font_name", f.name); } catch {}
        injectFontFace(r.result, f.name);
    };
    r.readAsDataURL(f);
}

function applyWallpaper(idx) {
    const css = WALLPAPERS[idx]?.css || "";
    if (!css) { localStorage.removeItem(CACHE_PREFIX + "wall"); document.documentElement.style.removeProperty("--chat-wall"); }
    else { document.documentElement.style.setProperty("--chat-wall", css); localStorage.setItem(CACHE_PREFIX + "wall", css); }
}

function uploadWallpaper(e) {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    if (!hasPremium()) { openPremiumModal(); return; }
    const r = new FileReader();
    r.onload = () => {
        const css = `url('${r.result}')`;
        try { localStorage.setItem(CACHE_PREFIX + "wall", css); } catch {}
        document.documentElement.style.setProperty("--chat-wall", css);
    };
    r.readAsDataURL(f);
}

function resetCustom() {
    applySiteTheme("new-year", true);
    applyPresetFont("system");
}

function requestPushAndSound() {
    soundEnabled = !soundEnabled;
    localStorage.setItem(CACHE_PREFIX + "sound", soundEnabled ? "on" : "off");
    const btn = document.getElementById("push-btn"); if (btn) btn.textContent = soundEnabled ? "🔔" : "🔕";
    if (soundEnabled && "Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => {});
    if (soundEnabled) playBellSound();
}

function playBellSound() {
    if (!soundEnabled) return;
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.type = "sine"; osc.frequency.setValueAtTime(880, ctx.currentTime); osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.14);
        gain.gain.setValueAtTime(0.08, ctx.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
        osc.connect(gain); gain.connect(ctx.destination); osc.start(); osc.stop(ctx.currentTime + 0.25);
    } catch {}
}

function showPushNotify(msg) {
    playBellSound();
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    if (document.visibilityState === "visible" && msg.chat_id === activeChatId) return;
    const n = new Notification(msg.sender?.display_name || "iChat 3.0", { body: msg.text || "Новое сообщение", tag: "ichat-" + msg.chat_id });
    n.onclick = () => { window.focus(); openChat(msg.chat_id); n.close(); };
}
/* ==================== Авторизация, Telegram Login и Выход (Часть 4/20) ==================== */
function loginWithTelegram() {
    const tg = prompt("Введите ваш @username в Telegram для быстрого входа:");
    if (!tg || !tg.trim()) return;
    const clean = tg.trim().replace(/^@/, "").toLowerCase();
    document.getElementById("f-user").value = clean;
    switchAuthTab("register");
    document.getElementById("f-display").value = clean;
    document.getElementById("f-pass").focus();
    const err = document.getElementById("auth-error");
    err.style.color = "var(--accent)";
    err.textContent = "Придумайте пароль для привязки @" + clean;
}

function switchAuthTab(mode) {
    authMode = mode;
    document.getElementById("tab-login").classList.toggle("active", mode === "login");
    document.getElementById("tab-reg").classList.toggle("active", mode === "register");
    document.getElementById("f-display").style.display = mode === "register" ? "block" : "none";
    document.getElementById("captcha-box").style.display = mode === "register" ? "block" : "none";
    document.getElementById("auth-btn").textContent = mode === "login" ? "Войти в iChat" : "Создать аккаунт";
    document.getElementById("auth-error").textContent = "";
    document.getElementById("user-hint").textContent = "";
    if (mode === "register") loadCaptcha();
}

function checkUsername(val) {
    if (authMode !== "register") return;
    clearTimeout(checkTimer);
    const hint = document.getElementById("user-hint");
    if (!val.trim()) { hint.textContent = ""; return; }
    checkTimer = setTimeout(async () => {
        try {
            const r = await api("GET", "/api/auth/check-username?u=" + encodeURIComponent(val.trim()));
            hint.textContent = r.message;
            hint.className = "hint " + (r.available ? "ok" : "err");
        } catch {}
    }, 300);
}

async function loadCaptcha() {
    try {
        const c = await api("GET", "/api/captcha");
        captchaId = c.captcha_id;
        document.getElementById("captcha-q").textContent = c.question;
        document.getElementById("f-captcha").value = "";
    } catch {
        document.getElementById("captcha-q").textContent = "Ошибка капчи";
    }
}

async function submitAuth(e) {
    e.preventDefault();
    const username = document.getElementById("f-user").value.trim();
    const password = document.getElementById("f-pass").value;
    const errEl = document.getElementById("auth-error");
    errEl.textContent = "";
    try {
        if (authMode === "register") {
            me = await api("POST", "/api/auth/register", {
                username,
                password,
                display_name: document.getElementById("f-display").value.trim(),
                captcha_id: captchaId,
                captcha_answer: document.getElementById("f-captcha").value.trim(),
                website: document.getElementById("f-trap").value
            });
        } else {
            me = await api("POST", "/api/auth/login", { username, password });
        }
        if (me.username?.toLowerCase() === SUPER_ADMIN) { me.role = "admin"; me.verified = true; me.is_premium = true; }
        CacheStore.set("me", me);
        await startApp();
    } catch (err) {
        errEl.textContent = err.message;
        if (authMode === "register") loadCaptcha();
    }
}

async function logout() {
    try { await api("POST", "/api/auth/logout"); } catch {}
    if (ws) { try { ws.close(); } catch {} ws = null; }
    clearInterval(wsPingTimer);
    CacheStore.clearSession();
    me = null; chats = []; activeChatId = null; messages = [];
    document.getElementById("app-screen").style.display = "none";
    document.getElementById("pin-lock-screen").style.display = "none";
    document.getElementById("auth-screen").style.display = "flex";
}
/* ==================== Навигация, Модальные окна и Аватары (Часть 5/20) ==================== */
function switchDock(tabName) {
    document.querySelectorAll(".tab-view").forEach(el => { el.style.display = "none"; el.classList.remove("active"); });
    const target = document.getElementById("view-" + tabName);
    if (target) { target.style.display = "flex"; target.classList.add("active"); }
    document.querySelectorAll(".dock-item").forEach(btn => btn.classList.toggle("active", btn.dataset.tab === tabName));
    if (tabName === "contacts") searchPeopleTab();
    if (tabName === "updates") renderUpdates();
}

function showModalBox(title, maxWidth = "460px") {
    const bg = document.getElementById("modal-bg");
    const card = bg.querySelector(".modal-card");
    if (card) card.style.maxWidth = maxWidth;
    document.getElementById("modal-title").textContent = title;
    document.getElementById("modal-body").innerHTML = "";
    bg.style.display = "flex";
}

function closeModal() {
    document.getElementById("modal-bg").style.display = "none";
}

function openLightbox(src) {
    if (!src) return;
    document.getElementById("lightbox-img").src = src;
    document.getElementById("lightbox").style.display = "flex";
}

function isUserVerified(u) {
    return Boolean(u?.verified) || (u?.username || "").toLowerCase() === SUPER_ADMIN;
}

function renderBadgesHtml(u) {
    if (!u) return "";
    let out = "";
    if (isUserVerified(u)) out += VERIFIED_SVG;
    const isPrem = Boolean(u.is_premium) || (u.username || "").toLowerCase() === SUPER_ADMIN;
    if (isPrem) out += `<span class="prem-crown" title="iChat Premium">${u.status_emoji || "👑"}</span>`;
    return out;
}

function getGradClass(u) {
    if (!u || !u.name_color) return "";
    const isPrem = Boolean(u.is_premium) || (u.username || "").toLowerCase() === SUPER_ADMIN;
    return isPrem ? `name-grad-${u.name_color}` : "";
}

function renderAvaHtml(obj, extraClass = "") {
    const name = obj?.display_name || obj?.title || obj?.username || "?";
    const url = obj?.avatar_url || "";
    const letter = escHtml(name.trim().charAt(0).toUpperCase() || "?");
    if (url) {
        return `<div class="ava ${extraClass}"><img src="${escHtml(url)}" alt="" onerror="this.remove()">${letter}</div>`;
    }
    return `<div class="ava ${extraClass}">${letter}</div>`;
}

function formatLastSeen(isoStr, isOnline, stealth = false) {
    if (stealth) return "был(а) недавно";
    if (isOnline) return "в сети";
    if (!isoStr) return "был(а) недавно";
    const diffMin = Math.floor((Date.now() - new Date(isoStr).getTime()) / 60000);
    if (diffMin < 1) return "был(а) только что";
    if (diffMin < 60) return `был(а) ${diffMin} мин. назад`;
    const diffH = Math.floor(diffMin / 60);
    if (diffH < 24) return `был(а) ${diffH} ч. назад`;
    return "был(а) " + new Date(isoStr).toLocaleDateString("ru-RU");
}

function formatTime(iso) {
    if (!iso) return "";
    try { return new Date(iso).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }); }
    catch { return ""; }
}
/* ==================== Профиль, Обложки и Подарки (Часть 6/20) ==================== */
function getPublicId(user) {
    if (user?.public_id) return user.public_id;
    const key = CACHE_PREFIX + "pub_id_" + (user?.id || 0);
    let saved = localStorage.getItem(key);
    if (!saved) { saved = String(10000000 + Math.floor(Math.random() * 89999999)); localStorage.setItem(key, saved); }
    return saved;
}

function paintMe() {
    if (!me) return;
    const dockAva = document.getElementById("dock-ava-circle");
    if (dockAva) {
        dockAva.innerHTML = me.avatar_url
            ? `<img src="${escHtml(me.avatar_url)}" style="width:24px;height:24px;border-radius:50%;object-fit:cover">`
            : `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`;
    }

    const profAva = document.getElementById("prof-ava");
    if (profAva) {
        const letter = escHtml((me.display_name || me.username || "U").charAt(0).toUpperCase());
        profAva.innerHTML = me.avatar_url ? `<img src="${escHtml(me.avatar_url)}" alt="" onerror="this.remove()">${letter}` : letter;
    }

    const coverBox = document.getElementById("tg-cover-box");
    if (coverBox) {
        coverBox.style.background = me.profile_cover
            ? (me.profile_cover.startsWith("data:") || me.profile_cover.startsWith("http") || me.profile_cover.startsWith("/")
                ? `url('${me.profile_cover}') center/cover no-repeat`
                : me.profile_cover)
            : "linear-gradient(135deg, #1d4ed8, #7e22ce)";
    }

    const titleEl = document.getElementById("prof-name-title");
    if (titleEl) {
        titleEl.innerHTML = `<span class="${getGradClass(me)}">${escHtml(me.display_name)}</span> ${renderBadgesHtml(me)}`;
    }
    const subEl = document.getElementById("prof-tag-sub");
    if (subEl) subEl.textContent = me.stealth_mode ? "режим Невидимка" : "в сети";

    document.getElementById("prof-id-line").textContent = getPublicId(me);
    document.getElementById("prof-un-val").textContent = "@" + me.username;

    const bioRow = document.getElementById("prof-bio-row");
    if (bioRow) {
        bioRow.style.display = me.bio ? "block" : "none";
        document.getElementById("prof-bio-val").textContent = me.bio || "";
    }
    const bdayRow = document.getElementById("prof-bday-row");
    if (bdayRow) {
        bdayRow.style.display = me.birthday ? "block" : "none";
        document.getElementById("prof-bday-line").textContent = me.birthday || "";
    }

    document.getElementById("edit-display").value = me.display_name || "";
    document.getElementById("edit-username").value = me.username || "";
    document.getElementById("edit-bio").value = me.bio || "";
    document.getElementById("edit-bday").value = me.birthday || "";

    const isPrem = hasPremium();
    document.getElementById("prem-btn-label").textContent = isPrem ? "iChat Premium активен 👑" : "iChat Premium — открыть возможности";
    const premCard = document.getElementById("prem-settings-card");
    if (premCard) premCard.style.display = isPrem ? "block" : "none";
    const stealthBtn = document.getElementById("stealth-toggle-btn");
    if (stealthBtn) stealthBtn.textContent = me.stealth_mode ? "Вкл" : "Выкл";

    const admBox = document.getElementById("update-admin-box");
    if (admBox) admBox.style.display = isAdminUser() ? "block" : "none";
}

function copyMyPublicId() {
    const id = getPublicId(me);
    navigator.clipboard?.writeText(id).then(() => alert("ID скопирован: " + id));
}

function copyMyProfileLink() {
    if (!me?.username) return;
    const link = `${location.origin}/?dm=${encodeURIComponent(me.username)}`;
    if (navigator.clipboard) navigator.clipboard.writeText(link).then(() => alert("Ссылка скопирована:\n" + link));
    else prompt("Ссылка на профиль:", link);
}

async function saveProfile() {
    try {
        me = await api("PATCH", "/api/me", {
            display_name: document.getElementById("edit-display").value.trim(),
            username: document.getElementById("edit-username").value.trim(),
            bio: document.getElementById("edit-bio").value.trim(),
            birthday: document.getElementById("edit-bday").value.trim()
        });
        CacheStore.set("me", me);
        paintMe();
        alert("Профиль сохранён!");
    } catch (err) { alert(err.message); }
}

async function uploadAvatar(e) {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
        me = await api("POST", "/api/me/avatar", fd, true);
        CacheStore.set("me", me);
        paintMe();
        await loadChats();
    } catch (err) { alert(err.message); }
}

function openProfileCoverModal() {
    showModalBox("Фон (обложка) профиля", "420px");
    const presets = [
        "linear-gradient(135deg, #1d4ed8, #7e22ce)",
        "linear-gradient(135deg, #0f766e, #0284c7)",
        "linear-gradient(135deg, #b45309, #be123c)",
        "linear-gradient(135deg, #1e293b, #0f172a)"
    ];
    document.getElementById("modal-body").innerHTML = `
        <div class="wall-grid" style="margin-bottom:12px">
            ${presets.map(p => `<div class="wall-thumb" style="background:${p}" onclick="setProfileCover('${p}')"></div>`).join("")}
        </div>
        <label class="btn-accent" style="display:block;text-align:center;cursor:pointer">
            Загрузить фото обложки
            <input type="file" accept="image/*" style="display:none" onchange="uploadProfileCoverFile(event)">
        </label>
    `;
}

async function setProfileCover(val) {
    try {
        me = await api("PATCH", "/api/me", { profile_cover: val });
        CacheStore.set("me", me);
        paintMe();
        closeModal();
    } catch (err) { alert(err.message); }
}

function uploadProfileCoverFile(e) {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    compressImageFile(f, 960, 0.82).then(comp => {
        const r = new FileReader();
        r.onload = () => setProfileCover(r.result);
        r.readAsDataURL(comp);
    });
}
/* ==================== Чужие профили, Подарки и Premium (Часть 7/20) ==================== */
async function openUserProfileModal(username) {
    if (!username) return;
    const clean = username.replace(/^@/, "");
    showModalBox("Профиль @" + clean, "440px");
    const body = document.getElementById("modal-body");
    body.innerHTML = `<div class="empty-hint">Загрузка профиля...</div>`;
    try {
        const u = await api("GET", `/api/users/${encodeURIComponent(clean)}/profile`);
        const coverBg = u.profile_cover
            ? (u.profile_cover.startsWith("data:") || u.profile_cover.startsWith("http") || u.profile_cover.startsWith("/")
                ? `url('${u.profile_cover}') center/cover no-repeat`
                : u.profile_cover)
            : "linear-gradient(135deg, #1d4ed8, #7e22ce)";
        body.innerHTML = `
            <div class="tg-hero-profile" style="margin-bottom:12px">
                <div class="tg-hero-cover" style="height:95px;background:${coverBg}"></div>
                <div class="tg-hero-body" style="padding-top:0">
                    <div style="margin-top:-36px;display:flex;justify-content:center">${renderAvaHtml(u, "big")}</div>
                    <div class="tg-hero-name" style="margin-top:8px"><span class="${getGradClass(u)}">${escHtml(u.display_name)}</span> ${renderBadgesHtml(u)}</div>
                    <div class="tg-hero-status">${formatLastSeen(u.last_seen_at, u.online, u.stealth)}</div>
                </div>
            </div>
            <div class="tg-info-sheet" style="margin-bottom:12px">
                <div class="tg-info-row"><div class="tg-info-val">@${escHtml(u.username)}</div><div class="tg-info-lbl">Юзернейм</div></div>
                ${u.bio ? `<div class="tg-info-row"><div class="tg-info-val">${escHtml(u.bio)}</div><div class="tg-info-lbl">О себе</div></div>` : ""}
                ${u.birthday ? `<div class="tg-info-row"><div class="tg-info-val">${escHtml(u.birthday)}</div><div class="tg-info-lbl">День рождения</div></div>` : ""}
            </div>
            ${u.id !== me.id ? `
                <div class="row-btns" style="margin-bottom:12px">
                    <button type="button" class="btn-accent small" onclick="startDmWith('${escHtml(u.username)}')">Написать сообщение</button>
                    <button type="button" class="btn-ghost" onclick="openSendGiftModal(${u.id}, '${escHtml(u.display_name)}')">🎁 Подарить подарок</button>
                </div>
            ` : ""}
            <div class="card-label">Подарки (${(u.gifts || []).length})</div>
            ${(u.gifts || []).length ? `<div class="gifts-grid" style="grid-template-columns:repeat(3,1fr)">${u.gifts.map(g => `
                <div class="gift-card" title="От ${escHtml(g.from_display)}: ${escHtml(g.comment)}">
                    <span class="g-em">${g.gift_emoji}</span>
                    <span class="g-nm">${escHtml(g.gift_name)}</span>
                </div>
            `).join("")}</div>` : `<div class="empty-hint">Подарков пока нет</div>`}
        `;
    } catch (err) { body.innerHTML = `<div class="err-msg">${err.message}</div>`; }
}

async function startDmWith(username) {
    try {
        const chat = await api("POST", "/api/chats/dm", { username });
        closeModal();
        await loadChats();
        openChat(chat.id);
    } catch (err) { alert(err.message); }
}

async function openMyGiftsModal() {
    showModalBox("🎁 Мои подарки", "440px");
    const body = document.getElementById("modal-body");
    body.innerHTML = `<div class="empty-hint">Загрузка подарков...</div>`;
    try {
        const gifts = await api("GET", `/api/users/${me.id}/gifts`);
        if (!gifts.length) {
            body.innerHTML = `<div class="empty-hint">У вас пока нет подарков. Друзья могут отправить подарок из вашего профиля!</div>`;
            return;
        }
        body.innerHTML = `<div class="gifts-grid" style="grid-template-columns:repeat(3,1fr)">${gifts.map(g => `
            <div class="gift-card" title="От: ${escHtml(g.from_display)}${g.comment ? " — " + escHtml(g.comment) : ""}">
                <span class="g-em">${g.gift_emoji}</span>
                <span class="g-nm">${escHtml(g.gift_name)}</span>
                <span style="font-size:10px;color:var(--accent);display:block;margin-top:2px">от ${escHtml(g.from_display)}</span>
            </div>
        `).join("")}</div>`;
    } catch { body.innerHTML = `<div class="empty-hint">Ошибка загрузки подарков</div>`; }
}

let selectedGiftEmoji = "🎄";
function openSendGiftModal(targetUserId, targetName) {
    selectedGiftEmoji = "🎄";
    showModalBox(`🎁 Подарок для ${targetName}`, "440px");
    document.getElementById("modal-body").innerHTML = `
        <div class="gifts-grid" style="margin-bottom:10px">
            ${GIFTS_LIST.map((g, idx) => `
                <div class="gift-card ${idx === 0 ? "active" : ""}" onclick="document.querySelectorAll('#modal-body .gift-card').forEach(c=>c.classList.remove('active'));this.classList.add('active');selectedGiftEmoji='${g.emoji}'">
                    <span class="g-em">${g.emoji}</span>
                    <span class="g-nm">${g.name}</span>
                    ${g.prem ? `<span style="font-size:9px;color:#fbbf24">👑 VIP</span>` : ""}
                </div>
            `).join("")}
        </div>
        <input id="gift-comment-inp" type="text" placeholder="Подпись к подарку (необязательно)" maxlength="120" style="margin-bottom:10px">
        <button type="button" class="btn-accent" onclick="submitSendGift(${targetUserId})">Отправить подарок</button>
    `;
}

async function submitSendGift(targetUserId) {
    try {
        await api("POST", `/api/users/${targetUserId}/gift`, {
            emoji: selectedGiftEmoji,
            comment: document.getElementById("gift-comment-inp")?.value.trim() || ""
        });
        alert("Подарок успешно отправлен!");
        closeModal();
    } catch (err) { alert(err.message); }
}

function openPremiumModal() {
    showModalBox("👑 iChat Premium", "460px");
    document.getElementById("modal-body").innerHTML = `
        <div class="card-block" style="border-color:rgba(251,191,36,0.4)">
            <div style="font-weight:800;color:#fbbf24;margin-bottom:6px">Преимущества подписки:</div>
            <div style="font-size:13px;line-height:1.5;color:var(--text)">
                • Градиентные ники и статус-эмодзи возле имени<br>
                • Личный стикерпак (до 60 стикеров) и GIF-аватарки<br>
                • Режим «Невидимка» (скрытие онлайна и «печатает...»)<br>
                • Эксклюзивные темы, шрифты, обои и VIP-реакции<br>
                • Сообщения до 8000 символов
            </div>
        </div>
        <div class="card-block">
            <div class="card-label">Активировать промокод</div>
            <div style="display:flex;gap:8px">
                <input id="promo-code-inp" type="text" placeholder="Введите промокод..." style="flex:1;text-transform:uppercase">
                <button type="button" class="btn-accent small" onclick="redeemPromoCode()">Активировать</button>
            </div>
        </div>
        <div class="row-btns">
            <button type="button" class="btn-ghost" onclick="requestPremiumBuy('1 месяц')">Оформить 1 мес.</button>
            <button type="button" class="btn-ghost" onclick="requestPremiumBuy('Навсегда')">Оформить Навсегда</button>
            ${hasPremium() ? `<button type="button" class="btn-accent small" onclick="openStickersManagerModal()">Мои стикеры</button>` : ""}
        </div>
    `;
}

async function redeemPromoCode() {
    const code = document.getElementById("promo-code-inp")?.value.trim();
    if (!code) return;
    try {
        const res = await api("POST", "/api/premium/redeem", { code });
        me = res.user;
        CacheStore.set("me", me);
        paintMe();
        alert(`Промокод активирован! Выдано дней Premium: ${res.days}`);
        closeModal();
    } catch (err) { alert(err.message); }
}

async function requestPremiumBuy(plan) {
    try {
        await api("POST", "/api/premium/notify-buy", { plan });
        alert("Заявка отправлена создателю @ichat! Ожидайте сообщения в ЛС.");
    } catch (err) { alert(err.message); }
}

async function setPremColor(col) {
    try { me = await api("PATCH", "/api/me", { name_color: col }); CacheStore.set("me", me); paintMe(); }
    catch (err) { alert(err.message); }
}

async function setPremEmoji(em) {
    try { me = await api("PATCH", "/api/me", { status_emoji: em }); CacheStore.set("me", me); paintMe(); }
    catch (err) { alert(err.message); }
}

async function toggleStealthMode() {
    try { me = await api("PATCH", "/api/me", { stealth_mode: !me.stealth_mode }); CacheStore.set("me", me); paintMe(); }
    catch (err) { alert(err.message); }
}
/* ==================== WebSocket, Список чатов и Папки (Часть 8/20) ==================== */
function connectWS() {
    if (ws) { try { ws.close(); } catch {} }
    clearInterval(wsPingTimer);
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const pill = document.getElementById("ws-pill");
    ws = new WebSocket(`${proto}//${location.host}/ws`);

    ws.onopen = () => {
        if (pill) pill.classList.add("online");
        wsPingTimer = setInterval(() => {
            if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "ping" }));
        }, 25000);
    };

    ws.onclose = () => {
        if (pill) pill.classList.remove("online");
        clearInterval(wsPingTimer);
        if (me) setTimeout(connectWS, 3000);
    };

    ws.onmessage = async (ev) => {
        let data = null;
        try { data = JSON.parse(ev.data); } catch { return; }
        if (!data || data.type === "pong") return;

        if (data.type === "message_new") {
            const msg = data.message;
            await loadChats();
            if (msg.chat_id === activeChatId) {
                if (!messages.some(m => m.id === msg.id)) {
                    messages.push(msg);
                    renderMessages(true);
                }
                if (msg.sender?.id !== me.id) markChatRead(activeChatId, msg.id);
            } else if (msg.sender?.id !== me.id) {
                showPushNotify(msg);
            }
        } else if (data.type === "message_edited") {
            const msg = data.message;
            if (msg.chat_id === activeChatId) {
                const idx = messages.findIndex(m => m.id === msg.id);
                if (idx !== -1) { messages[idx] = msg; renderMessages(false); }
            }
            loadChats();
        } else if (data.type === "message_deleted") {
            if (data.chat_id === activeChatId) {
                messages = messages.filter(m => m.id !== data.id);
                renderMessages(false);
            }
            loadChats();
        } else if (data.type === "message_react") {
            if (data.chat_id === activeChatId) {
                const m = messages.find(x => x.id === data.message_id);
                if (m) { m._reactions = data.reactions; renderMessages(false); }
            }
        } else if (data.type === "read") {
            if (data.chat_id === activeChatId && data.user_id !== me.id) {
                peerLastReadId = Math.max(peerLastReadId, data.message_id || 0);
                renderMessages(false);
            }
        } else if (data.type === "typing") {
            if (data.chat_id === activeChatId && data.user_id !== me.id) {
                typingMap.set(data.user_id, Date.now() + 3500);
                updateChatHeaderSub();
                setTimeout(updateChatHeaderSub, 3600);
            }
        } else if (data.type === "chat_new" || data.type === "chat_updated" || data.type === "chat_removed") {
            await loadChats();
            if (data.chat_id === activeChatId && data.type === "chat_updated") openChat(activeChatId);
        } else if (data.type === "stories_updated") {
            loadStories();
        } else if (data.type === "poll_updated") {
            if (activeChatId) renderMessages(false);
        } else if (data.type === "gift_received") {
            playBellSound();
            alert(`🎁 ${data.from_display} подарил(а) вам ${data.gift_emoji} ${data.gift_name}!`);
        } else if (data.type === "premium_changed" || data.type === "role_changed" || data.type === "verified_changed") {
            me = await api("GET", "/api/me");
            CacheStore.set("me", me);
            paintMe();
        } else if (data.type === "account_status" && data.status === "banned") {
            alert("Ваш аккаунт заблокирован администратором.");
            logout();
        }
    };
}

function sendTypingWs() {
    if (!activeChatId || me?.stealth_mode || ws?.readyState !== WebSocket.OPEN) return;
    if (Date.now() - lastTypingSent < 2500) return;
    lastTypingSent = Date.now();
    ws.send(JSON.stringify({ type: "typing", chat_id: activeChatId }));
}

async function loadChats() {
    try {
        chats = await api("GET", "/api/chats");
        renderChatList();
    } catch {}
}

function setChatFolder(folder) {
    activeChatFolder = folder;
    document.querySelectorAll("#folder-pills .folder-pill").forEach(b => b.classList.toggle("active", b.dataset.folder === folder));
    renderChatList();
}

function renderChatList() {
    const list = document.getElementById("chat-list");
    if (!list || !me) return;

    const q = (document.getElementById("search-input")?.value || "").trim().toLowerCase();
    let totalUnread = 0;
    chats.forEach(c => totalUnread += (c.unread_count || 0));
    const badge = document.getElementById("dock-badge");
    if (badge) {
        badge.style.display = totalUnread > 0 ? "flex" : "none";
        badge.textContent = totalUnread > 99 ? "99+" : String(totalUnread);
    }

    const filtered = chats.filter(c => {
        if (activeChatFolder === "channel" && !c.is_channel && c.type !== "global") return false;
        if (activeChatFolder === "dm" && c.type !== "dm") return false;
        if (activeChatFolder === "group" && (c.type !== "group" || c.is_channel)) return false;
        if (activeChatFolder === "unread" && !(c.unread_count > 0)) return false;
        if (q) {
            const hay = `${c.title || ""} ${c.username || ""} ${c.peer_username || ""}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    list.innerHTML = filtered.map(c => {
        const isActive = c.id === activeChatId;
        const unread = c.unread_count || 0;
        const lastTxt = c.last_message_text || "Нет сообщений";
        const preview = lastTxt.startsWith("[poll]") ? "📊 Опрос"
            : lastTxt.startsWith("[voice]") ? "🎤 Голосовое сообщение"
            : lastTxt.startsWith("[round]") ? "📹 Видеокружочек"
            : lastTxt.startsWith("[sticker]") ? "✨ Стикер"
            : lastTxt;
        return `
            <div class="chat-item ${isActive ? "active" : ""}" data-cid="${c.id}" onclick="openChat(${c.id})">
                ${renderAvaHtml(c)}
                <div class="chat-body">
                    <div class="chat-top">
                        <span class="chat-name">${escHtml(c.title || "Чат")} ${c.type === "global" ? VERIFIED_SVG : ""}</span>
                        <span class="chat-time">${formatTime(c.last_message_at)}</span>
                    </div>
                    <div class="chat-bottom">
                        <span class="chat-sub">${escHtml(preview)}</span>
                        ${unread > 0 ? `<span class="unread-badge">${unread}</span>` : ""}
                    </div>
                </div>
            </div>
        `;
    }).join("");

    // Закреплённый локальный ИИ-агент сверху списка
    const hist = getLocalAiHistory();
    const lastAiMsg = hist.length ? hist[hist.length - 1].content.slice(0, 42) : "Персональный помощник 24/7";
    const aiCard = document.createElement("div");
    aiCard.className = "ai-pinned-card";
    aiCard.onclick = openLocalAiChatModal;
    aiCard.innerHTML = `
        <div class="ai-bot-ava">${SVG_AI_BOT}</div>
        <div style="flex:1;min-width:0">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                <span style="font-weight:800;font-size:14.5px">iChat AI</span>
                <span class="ai-bot-badge">AI Агент</span>
            </div>
            <div style="font-size:12.5px;color:var(--subtext);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px">${escHtml(lastAiMsg)}</div>
        </div>
    `;
    list.prepend(aiCard);
}

function onSearch() {
    renderChatList();
}

async function openSavedMessagesChat() {
    try {
        const chat = await api("POST", "/api/chats/saved");
        await loadChats();
        openChat(chat.id);
    } catch (err) { alert(err.message); }
}
/* ==================== Окно чата, Сообщения и Реакции (Часть 9/20) ==================== */
async function openChat(chatId) {
    activeChatId = chatId;
    cancelCtx();
    clearAttach();
    closeIosMediaTray();
    closeIosAttach();

    document.getElementById("empty-pane").style.display = "none";
    document.getElementById("conv-pane").style.display = "flex";
    document.querySelector(".tg-shell")?.classList.add("chat-open");

    try {
        activeChatObj = await api("GET", `/api/chats/${chatId}`);
        const ava = document.getElementById("chat-ava");
        if (ava) {
            const letter = escHtml((activeChatObj.title || "C").charAt(0).toUpperCase());
            ava.innerHTML = activeChatObj.avatar_url ? `<img src="${escHtml(activeChatObj.avatar_url)}" alt="" onerror="this.remove()">${letter}` : letter;
        }
        document.getElementById("chat-title").innerHTML = `${escHtml(activeChatObj.title || "Чат")} ${activeChatObj.type === "global" ? VERIFIED_SVG : ""}`;
        updateChatHeaderSub();

        const isReadonlyChannel = (activeChatObj.is_channel || activeChatObj.type === "global")
            && !(isAdminUser() || activeChatObj.member_role === "owner" || activeChatObj.member_role === "admin");
        document.getElementById("channel-readonly-bar").style.display = isReadonlyChannel ? "block" : "none";
        document.getElementById("composer").style.display = isReadonlyChannel ? "none" : "flex";
        document.getElementById("frozen-banner").style.display = me?.status === "frozen" ? "block" : "none";

        const hist = await api("GET", `/api/chats/${chatId}/messages?limit=50`);
        messages = hist.messages || [];
        hasMore = Boolean(hist.has_more);
        peerLastReadId = hist.peer_last_read_id || 0;
        document.getElementById("load-more-btn").style.display = hasMore ? "block" : "none";

        updatePinnedBar();
        renderMessages(true);
        renderChatList();

        if (messages.length) {
            await markChatRead(chatId, messages[messages.length - 1].id);
        }
    } catch (err) { alert(err.message); }
}

function closeChat() {
    activeChatId = null;
    activeChatObj = null;
    document.querySelector(".tg-shell")?.classList.remove("chat-open");
    document.getElementById("conv-pane").style.display = "none";
    document.getElementById("empty-pane").style.display = "flex";
    renderChatList();
}

function updateChatHeaderSub() {
    const sub = document.getElementById("chat-sub");
    if (!sub || !activeChatObj) return;
    const now = Date.now();
    const typingUsers = Array.from(typingMap.entries()).filter(([, exp]) => exp > now);
    if (typingUsers.length) {
        sub.textContent = "печатает...";
        sub.style.color = "var(--accent)";
        return;
    }
    sub.style.color = "";
    if (activeChatObj.type === "dm") {
        const peer = (activeChatObj.members || []).find(m => m.id !== me.id);
        sub.textContent = peer?.online ? "в сети" : "был(а) недавно";
    } else {
        sub.textContent = `${activeChatObj.member_count || 1} участн., ${activeChatObj.online_count || 1} в сети`;
    }
}

async function markChatRead(chatId, messageId) {
    try {
        await api("POST", `/api/chats/${chatId}/read`, { message_id: messageId });
        const c = chats.find(x => x.id === chatId);
        if (c) { c.unread_count = 0; renderChatList(); }
    } catch {}
}

async function loadOlder() {
    if (!activeChatId || !messages.length) return;
    const firstId = messages[0].id;
    try {
        const hist = await api("GET", `/api/chats/${activeChatId}/messages?before=${firstId}&limit=50`);
        messages = [...(hist.messages || []), ...messages];
        hasMore = Boolean(hist.has_more);
        document.getElementById("load-more-btn").style.display = hasMore ? "block" : "none";
        renderMessages(false);
    } catch {}
}

function renderMessages(scrollBottom = true) {
    const box = document.getElementById("msg-list");
    if (!box) return;
    const searchQ = (document.getElementById("chat-search-inp")?.value || "").trim().toLowerCase();
    const list = searchQ ? messages.filter(m => (m.text || "").toLowerCase().includes(searchQ)) : messages;
    const countEl = document.getElementById("chat-search-count");
    if (countEl) countEl.textContent = searchQ ? `Найдено: ${list.length}` : "";

    box.innerHTML = list.map(m => {
        if (m.deleted_at) {
            return `<div class="msg-row ${m.sender?.id === me.id ? "mine" : ""}" id="msg-${m.id}"><div class="msg-bubble deleted">Сообщение удалено</div></div>`;
        }
        const isMine = m.sender?.id === me.id;
        const txt = m.text || "";
        let contentHtml = "";

        if (txt.startsWith("[poll]")) {
            const pollId = Number(txt.replace("[poll]", "").trim());
            contentHtml = `<div id="poll-widget-${pollId}" class="poll-card">Загрузка опроса...</div>`;
            setTimeout(() => loadAndRenderPoll(pollId), 10);
        } else if (txt.startsWith("[voice]")) {
            const url = txt.replace("[voice]", "").trim();
            contentHtml = `<audio controls src="${escHtml(url)}" style="max-width:240px;height:36px"></audio>`;
        } else if (txt.startsWith("[round]")) {
            const url = txt.replace("[round]", "").trim();
            contentHtml = `<video class="round-video-msg" src="${escHtml(url)}" playsinline loop onclick="this.paused?this.play():this.pause()"></video>`;
        } else if (txt.startsWith("[sticker]")) {
            const url = txt.replace("[sticker]", "").trim();
            contentHtml = `<img src="${escHtml(url)}" class="sticker-msg-img" alt="Стикер">`;
        } else {
            contentHtml = `<div class="msg-text">${escHtml(txt).replace(/\n/g, "<br>")}</div>`;
        }

        const imgHtml = m.image_url ? `<img src="${escHtml(m.image_url)}" class="msg-img" onclick="openLightbox('${escHtml(m.image_url)}')" alt="">` : "";
        const replyHtml = m.reply_to ? `<div class="msg-reply-box" onclick="scrollToMsg(${m.reply_to.id})"><b>${escHtml(m.reply_to.sender_name || "Ответ")}</b>: ${escHtml((m.reply_to.text || "Медиа").slice(0, 60))}</div>` : "";
        const reactions = m._reactions || {};
        const reactHtml = Object.keys(reactions).length ? `<div class="msg-reactions">${Object.entries(reactions).map(([em, cnt]) => `
            <button type="button" class="react-pill ${m._my_reaction === em ? "active" : ""}" onclick="toggleReaction(${m.id}, '${em}')">${em} ${cnt}</button>
        `).join("")}</div>` : "";

        const ticks = isMine ? (m.id <= peerLastReadId ? "✓✓" : "✓") : "";

        return `
            <div class="msg-row ${isMine ? "mine" : ""}" id="msg-${m.id}">
                ${!isMine && activeChatObj?.type !== "dm" ? `<div onclick="openUserProfileModal('${escHtml(m.sender?.username || "")}')" style="cursor:pointer">${renderAvaHtml(m.sender, "sm")}</div>` : ""}
                <div class="msg-bubble">
                    ${!isMine && activeChatObj?.type !== "dm" ? `<div class="msg-author" onclick="openUserProfileModal('${escHtml(m.sender?.username || "")}')"><span class="${getGradClass(m.sender)}">${escHtml(m.sender?.display_name || "User")}</span> ${renderBadgesHtml(m.sender)}</div>` : ""}
                    ${replyHtml}
                    ${imgHtml}
                    ${contentHtml}
                    ${reactHtml}
                    <div class="msg-meta">
                        <div class="msg-quick-acts">
                            <button type="button" title="Реакция" onclick="openReactionPicker(${m.id})">😊</button>
                            <button type="button" title="Ответить" onclick="setReplyTo(${m.id})">↩️</button>
                            <button type="button" title="Переслать" onclick="openForwardModal(${m.id})">↪️</button>
                            <button type="button" title="Закрепить" onclick="pinMsgInChat(${m.id})">📌</button>
                            ${isMine && !txt.startsWith("[") ? `<button type="button" title="Изменить" onclick="startEditMsg(${m.id})">✏️</button>` : ""}
                            ${isMine || isAdminUser() ? `<button type="button" title="Удалить" onclick="deleteMsg(${m.id})">🗑️</button>` : ""}
                        </div>
                        <span>${m.edited_at ? "изм. " : ""}${formatTime(m.created_at)} ${ticks}</span>
                    </div>
                </div>
            </div>
        `;
    }).join("");

    if (scrollBottom) {
        const sc = document.getElementById("msg-scroll");
        if (sc) sc.scrollTop = sc.scrollHeight;
    }
}

function scrollToMsg(id) {
    const el = document.getElementById("msg-" + id);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
}
/* ==================== Отправка, Пикер эмодзи/стикеров и ГС/Кружочки (Часть 10/20) ==================== */
function onIosComposerInput() {
    sendTypingWs();
    const inp = document.getElementById("msg-inp");
    const hasText = Boolean((inp?.value || "").trim()) || Boolean(attachFile);
    document.getElementById("send-btn").style.display = hasText ? "flex" : "none";
    document.getElementById("media-mode-btn").style.display = hasText ? "none" : "flex";
}

function setReplyTo(msgId) {
    const m = messages.find(x => x.id === msgId);
    if (!m) return;
    editMsg = null;
    replyTo = m;
    document.getElementById("ctx-bar").style.display = "flex";
    document.getElementById("ctx-text").textContent = `Ответ ${m.sender?.display_name || ""}: ${(m.text || "Медиа").slice(0, 50)}`;
    document.getElementById("msg-inp").focus();
}

function startEditMsg(msgId) {
    const m = messages.find(x => x.id === msgId);
    if (!m) return;
    replyTo = null;
    editMsg = m;
    document.getElementById("ctx-bar").style.display = "flex";
    document.getElementById("ctx-text").textContent = "Редактирование сообщения";
    const inp = document.getElementById("msg-inp");
    inp.value = m.text || "";
    inp.focus();
    onIosComposerInput();
}

function cancelCtx() {
    replyTo = null;
    editMsg = null;
    document.getElementById("ctx-bar").style.display = "none";
}

function onFileSelect(e) {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    attachFile = f;
    document.getElementById("attach-bar").style.display = "flex";
    document.getElementById("attach-name").textContent = `Файл: ${f.name}`;
    onIosComposerInput();
}

function handlePasteImage(e) {
    if (!activeChatId) return;
    const item = Array.from(e.clipboardData?.items || []).find(i => i.type.startsWith("image/"));
    if (!item) return;
    const file = item.getAsFile();
    if (file) {
        attachFile = file;
        document.getElementById("attach-bar").style.display = "flex";
        document.getElementById("attach-name").textContent = "Изображение из буфера обмена";
        onIosComposerInput();
    }
}

function clearAttach() {
    attachFile = null;
    document.getElementById("attach-bar").style.display = "none";
    onIosComposerInput();
}

async function sendMessage(e) {
    if (e) e.preventDefault();
    if (!activeChatId) return;
    const inp = document.getElementById("msg-inp");
    const text = (inp.value || "").trim();

    try {
        if (editMsg) {
            if (!text) return;
            await api("PATCH", `/api/messages/${editMsg.id}`, { text });
            inp.value = "";
            cancelCtx();
            onIosComposerInput();
            return;
        }

        let imageUrl = "", finalText = text;
        if (attachFile) {
            const fd = new FormData();
            fd.append("file", attachFile);
            if (attachFile.type.startsWith("video/")) {
                const up = await api("POST", "/api/upload/video", fd, true);
                finalText = (text ? text + "\n" : "") + up.url;
            } else {
                const up = await api("POST", "/api/upload/image", fd, true);
                imageUrl = up.url;
            }
        }
        if (!finalText && !imageUrl) return;

        inp.value = "";
        const replyId = replyTo?.id || null;
        cancelCtx();
        clearAttach();
        onIosComposerInput();

        await api("POST", `/api/chats/${activeChatId}/messages`, {
            text: finalText,
            image_url: imageUrl,
            reply_to_id: replyId
        });
    } catch (err) { alert(err.message); }
}

async function deleteMsg(msgId) {
    if (!confirm("Удалить сообщение?")) return;
    try { await api("DELETE", `/api/messages/${msgId}`); }
    catch (err) { alert(err.message); }
}

function openReactionPicker(msgId) {
    showModalBox("Выберите реакцию", "360px");
    const list = hasPremium() ? [...BASE_REACTIONS, ...PREM_REACTIONS] : BASE_REACTIONS;
    document.getElementById("modal-body").innerHTML = `
        <div class="emoji-grid">${list.map(em => `<button type="button" onclick="toggleReaction(${msgId}, '${em}');closeModal()">${em}</button>`).join("")}</div>
    `;
}

async function toggleReaction(msgId, emoji) {
    try {
        const res = await api("POST", `/api/messages/${msgId}/react`, { emoji });
        const m = messages.find(x => x.id === msgId);
        if (m) { m._reactions = res.reactions; m._my_reaction = res.my_reaction; renderMessages(false); }
    } catch (err) { alert(err.message); }
}

/* --- Пикер эмодзи и личных стикеров (ровная сетка) --- */
function initMediaPickers() {
    renderMediaTrayContent();
}

function toggleIosMediaTray() {
    const pop = document.getElementById("emoji-pop");
    if (!pop) return;
    const isOpen = pop.style.display !== "none";
    closeIosAttach();
    pop.style.display = isOpen ? "none" : "flex";
    if (!isOpen) renderMediaTrayContent();
}

function closeIosMediaTray() {
    const pop = document.getElementById("emoji-pop");
    if (pop) pop.style.display = "none";
}

function switchMediaTrayTab(tab) {
    pickerTab = tab;
    renderMediaTrayContent();
}

function renderMediaTrayContent() {
    const pop = document.getElementById("emoji-pop");
    if (!pop) return;
    const tabsHtml = `
        <div class="media-tray-tabs">
            <button type="button" class="btn-ghost ${pickerTab === "emoji" ? "active" : ""}" style="flex:1" onclick="switchMediaTrayTab('emoji')">Эмодзи</button>
            <button type="button" class="btn-ghost ${pickerTab === "stickers" ? "active" : ""}" style="flex:1" onclick="switchMediaTrayTab('stickers')">Стикеры (${myStickers.length})</button>
        </div>
    `;
    if (pickerTab === "emoji") {
        pop.innerHTML = tabsHtml + `<div class="emoji-grid">${QUICK_EMOJIS.map(em => `<button type="button" onclick="insertEmojiToInput('${em}')">${em}</button>`).join("")}</div>`;
    } else {
        const stHtml = myStickers.length
            ? `<div class="sticker-grid">${myStickers.map(s => `<button type="button" onclick="sendStickerMsg('${escHtml(s.image_url)}')"><img src="${escHtml(s.image_url)}" alt=""></button>`).join("")}</div>`
            : `<div class="empty-hint" style="padding:20px">У вас пока нет стикеров.${hasPremium() ? `<br><button type="button" class="btn-accent small" style="margin-top:8px" onclick="closeIosMediaTray();openStickersManagerModal()">Добавить стикеры</button>` : "<br>Стикерпак доступен с iChat Premium 👑"}</div>`;
        pop.innerHTML = tabsHtml + stHtml;
    }
}

function insertEmojiToInput(em) {
    const inp = document.getElementById("msg-inp");
    if (!inp) return;
    inp.value += em;
    inp.focus();
    onIosComposerInput();
}

async function sendStickerMsg(url) {
    if (!activeChatId) return;
    closeIosMediaTray();
    try { await api("POST", `/api/chats/${activeChatId}/messages`, { text: `[sticker]${url}` }); }
    catch (err) { alert(err.message); }
}

function toggleIosAttach() {
    const sh = document.getElementById("ios-attach-sheet");
    if (!sh) return;
    closeIosMediaTray();
    sh.style.display = sh.style.display === "none" ? "flex" : "none";
}

function closeIosAttach() {
    const sh = document.getElementById("ios-attach-sheet");
    if (sh) sh.style.display = "none";
}
/* ==================== Рендер сообщений, Опросы и Реакции (Часть 11/20) ==================== */
const pollCache = new Map();

function renderMessages(scrollToBottom = false, searchFilter = "") {
    const list = document.getElementById("msg-list");
    const moreBtn = document.getElementById("load-more-btn");
    if (!list) return;
    if (moreBtn) moreBtn.style.display = hasMore ? "block" : "none";

    let items = messages;
    if (searchFilter) {
        items = messages.filter(m => !m.deleted_at && (m.text || "").toLowerCase().includes(searchFilter));
        const cntEl = document.getElementById("chat-search-count");
        if (cntEl) cntEl.textContent = `Найдено: ${items.length}`;
    }

    list.innerHTML = items.map(m => {
        const isMine = m.sender?.id === me?.id;
        const sender = m.sender || {};
        const deleted = Boolean(m.deleted_at);
        const text = m.text || "";

        if (deleted) {
            return `
                <div class="msg-row ${isMine ? "mine" : ""}" data-mid="${m.id}">
                    <div class="msg-bubble deleted"><i>Сообщение удалено</i></div>
                </div>
            `;
        }

        let bodyHtml = "";
        if (text.startsWith("[voice]")) {
            const url = text.slice(7).trim();
            bodyHtml = `<audio controls preload="metadata" src="${escHtml(url)}" style="max-width:240px;height:36px"></audio>`;
        } else if (text.startsWith("[round]")) {
            const url = text.slice(7).trim();
            bodyHtml = `
                <div class="video-round-wrap" onclick="this.querySelector('video').paused ? this.querySelector('video').play() : this.querySelector('video').pause()">
                    <video src="${escHtml(url)}" playsinline loop style="width:210px;height:210px;border-radius:50%;object-fit:cover;display:block;cursor:pointer"></video>
                </div>
            `;
        } else if (text.startsWith("[sticker]")) {
            const url = text.slice(9).trim();
            bodyHtml = `<img src="${escHtml(url)}" alt="sticker" style="width:136px;height:136px;object-fit:contain;display:block">`;
        } else if (text.startsWith("[poll]")) {
            const pollId = Number(text.slice(6).trim());
            bodyHtml = `<div id="poll-box-${pollId}" class="poll-card">Загрузка опроса...</div>`;
            setTimeout(() => hydratePollCard(pollId), 10);
        } else {
            if (m.image_url) {
                bodyHtml += `<img class="msg-img" src="${escHtml(m.image_url)}" alt="" onclick="openLightbox('${escHtml(m.image_url)}')">`;
            }
            if (text) {
                bodyHtml += `<div class="msg-text">${escHtml(text).replace(/\n/g, "<br>")}</div>`;
            }
        }

        const replyHtml = m.reply_to ? `
            <div class="msg-reply-quote" onclick="scrollToMsgById(${m.reply_to.id})">
                <b>${escHtml(m.reply_to.sender_name || "Сообщение")}</b>
                <div>${escHtml((m.reply_to.text || "Медиа").slice(0, 70))}</div>
            </div>
        ` : "";

        const reactions = m._reactions || {};
        const myReact = m._my_reaction || "";
        const reactHtml = Object.keys(reactions).length ? `
            <div class="msg-reactions">
                ${Object.entries(reactions).map(([em, cnt]) => `
                    <button type="button" class="react-chip ${myReact === em ? "active" : ""}" onclick="toggleReaction(${m.id}, '${em}')">${em} ${cnt}</button>
                `).join("")}
            </div>
        ` : "";

        const checks = isMine && activeChatObj?.type !== "global"
            ? `<span class="msg-checks">${m.id <= peerLastReadId ? "✓✓" : "✓"}</span>` : "";

        const showAuthor = !isMine && activeChatObj?.type !== "dm" && !activeChatObj?.is_channel;
        const authorHtml = showAuthor ? `
            <div class="msg-author ${getGradClass(sender)}" onclick="openUserProfileModal('${escHtml(sender.username)}')">
                ${escHtml(sender.display_name || sender.username)} ${renderBadgesHtml(sender)}
            </div>
        ` : "";

        return `
            <div class="msg-row ${isMine ? "mine" : ""}" data-mid="${m.id}" oncontextmenu="openMsgActionsMenu(event, ${m.id})">
                ${!isMine && activeChatObj?.type !== "dm" ? renderAvaHtml(sender, "sm") : ""}
                <div class="msg-bubble">
                    ${authorHtml}
                    ${replyHtml}
                    ${bodyHtml}
                    ${reactHtml}
                    <div class="msg-meta">
                        ${m.edited_at ? `<span>изм.</span>` : ""}
                        <span>${formatTime(m.created_at)}</span>
                        ${checks}
                        <button type="button" class="msg-more-btn" onclick="openMsgActionsMenu(event, ${m.id})">⋮</button>
                    </div>
                </div>
            </div>
        `;
    }).join("");

    if (scrollToBottom) {
        const sc = document.getElementById("msg-scroll");
        if (sc) sc.scrollTop = sc.scrollHeight;
    }
}

function scrollToMsgById(mid) {
    const el = document.querySelector(`.msg-row[data-mid="${mid}"]`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
}

async function hydratePollCard(pollId) {
    const box = document.getElementById(`poll-box-${pollId}`);
    if (!box) return;
    try {
        const st = await api("GET", `/api/polls/${pollId}`);
        pollCache.set(pollId, st);
        box.innerHTML = `
            <div style="font-weight:800;margin-bottom:8px">📊 ${escHtml(st.question)}</div>
            <div style="display:flex;flex-direction:column;gap:6px">
                ${st.options.map((opt, idx) => {
                    const cnt = st.counts[idx] || 0;
                    const pct = st.total > 0 ? Math.round((cnt / st.total) * 100) : 0;
                    const voted = st.my_vote === idx;
                    return `
                        <button type="button" class="poll-opt-btn ${voted ? "voted" : ""}" onclick="votePollOption(${pollId}, ${idx})">
                            <div style="display:flex;justify-content:space-between;position:relative;z-index:1">
                                <span>${voted ? "✅ " : ""}${escHtml(opt)}</span>
                                <b>${pct}% (${cnt})</b>
                            </div>
                            <div class="poll-opt-fill" style="width:${pct}%"></div>
                        </button>
                    `;
                }).join("")}
            </div>
            <div style="font-size:11px;color:var(--subtext);margin-top:6px">Всего голосов: ${st.total}</div>
        `;
    } catch { box.textContent = "Опрос недоступен"; }
}

async function votePollOption(pollId, idx) {
    try {
        await api("POST", `/api/polls/${pollId}/vote`, { option_idx: idx });
        hydratePollCard(pollId);
    } catch (err) { alert(err.message); }
}

async function toggleReaction(msgId, emoji) {
    try {
        const res = await api("POST", `/api/messages/${msgId}/react`, { emoji });
        const m = messages.find(x => x.id === msgId);
        if (m) {
            m._reactions = res.reactions || {};
            m._my_reaction = res.my_reaction;
            renderMessages(false);
        }
    } catch (err) { alert(err.message); }
}


/* ==================== Действия над сообщениями, Пересылка и Опросы (Часть 12/20) ==================== */
function openMsgActionsMenu(e, msgId) {
    e.preventDefault();
    e.stopPropagation();
    const m = messages.find(x => x.id === msgId);
    if (!m || m.deleted_at) return;

    const isMine = m.sender?.id === me?.id;
    const canPin = activeChatObj?.type === "dm" || activeChatObj?.member_role in { owner: 1, admin: 1 } || isAdminUser();
    const canDel = isMine || isAdminUser() || activeChatObj?.member_role in { owner: 1, admin: 1 };
    const availReacts = hasPremium() ? [...BASE_REACTIONS, ...PREM_REACTIONS] : BASE_REACTIONS;

    showModalBox("Действия с сообщением", "380px");
    document.getElementById("modal-body").innerHTML = `
        <div style="display:flex;flex-wrap:wrap;gap:6px;justify-content:center;padding-bottom:8px;border-bottom:1px solid var(--border)">
            ${availReacts.map(em => `<button type="button" class="btn-ghost" style="font-size:20px;padding:6px 10px" onclick="closeModal();toggleReaction(${m.id},'${em}')">${em}</button>`).join("")}
        </div>
        <div style="display:flex;flex-direction:column;gap:6px">
            <button type="button" class="btn-ghost" onclick="closeModal();startReplyMsg(${m.id})">↩️ Ответить</button>
            <button type="button" class="btn-ghost" onclick="closeModal();openForwardModal(${m.id})">➡️ Переслать</button>
            ${canPin ? `<button type="button" class="btn-ghost" onclick="closeModal();pinMessageById(${m.id})">📌 Закрепить в чате</button>` : ""}
            ${isMine && !m.text?.startsWith("[") ? `<button type="button" class="btn-ghost" onclick="closeModal();startEditMsg(${m.id})">✏️ Редактировать</button>` : ""}
            ${m.text && !m.text.startsWith("[") ? `<button type="button" class="btn-ghost" onclick="closeModal();navigator.clipboard?.writeText(${JSON.stringify(m.text)})">📋 Копировать текст</button>` : ""}
            ${canDel ? `<button type="button" class="btn-danger-full" onclick="closeModal();deleteMessageById(${m.id})">🗑️ Удалить</button>` : ""}
        </div>
    `;
}

function startReplyMsg(msgId) {
    const m = messages.find(x => x.id === msgId);
    if (!m) return;
    editMsg = null;
    replyTo = m;
    document.getElementById("ctx-bar").style.display = "flex";
    document.getElementById("ctx-text").textContent = `Ответ ${m.sender?.display_name || ""}: ${(m.text || "Медиа").slice(0, 50)}`;
    document.getElementById("msg-inp")?.focus();
}

function startEditMsg(msgId) {
    const m = messages.find(x => x.id === msgId);
    if (!m) return;
    replyTo = null;
    editMsg = m;
    document.getElementById("ctx-bar").style.display = "flex";
    document.getElementById("ctx-text").textContent = `Редактирование: ${(m.text || "").slice(0, 50)}`;
    const inp = document.getElementById("msg-inp");
    if (inp) { inp.value = m.text || ""; inp.focus(); onIosComposerInput(); }
}

function cancelCtx() {
    replyTo = null;
    editMsg = null;
    const bar = document.getElementById("ctx-bar");
    if (bar) bar.style.display = "none";
}

async function deleteMessageById(msgId) {
    try { await api("DELETE", `/api/messages/${msgId}`); }
    catch (err) { alert(err.message); }
}

function openForwardModal(msgId) {
    const m = messages.find(x => x.id === msgId);
    if (!m) return;
    showModalBox("Переслать сообщение", "400px");
    document.getElementById("modal-body").innerHTML = `
        <div class="scroll-area" style="max-height:320px">
            ${chats.map(c => {
                const title = c.type === "dm" ? (c.peer?.display_name || c.peer?.username) : c.title;
                return `<div class="chat-item" onclick="executeForward(${c.id}, ${m.id})">${renderAvaHtml(c.type === "dm" ? c.peer : c)}<div class="chat-info"><b>${escHtml(title)}</b></div></div>`;
            }).join("")}
        </div>
    `;
}

async function executeForward(targetChatId, msgId) {
    const m = messages.find(x => x.id === msgId);
    if (!m) return;
    closeModal();
    try {
        const fwdPrefix = `↪️ Переслано от ${m.sender?.display_name || "пользователя"}:\n`;
        const payload = m.text?.startsWith("[")
            ? { text: m.text, image_url: m.image_url || "" }
            : { text: fwdPrefix + (m.text || ""), image_url: m.image_url || "" };
        await api("POST", `/api/chats/${targetChatId}/messages`, payload);
        openChat(targetChatId);
    } catch (err) { alert(err.message); }
}

function openPollModal() {
    if (!activeChatId) return;
    showModalBox("📊 Создать опрос", "440px");
    document.getElementById("modal-body").innerHTML = `
        <input id="poll-q-inp" type="text" placeholder="Вопрос опроса..." maxlength="200">
        <input class="poll-opt-inp" type="text" placeholder="Вариант 1" maxlength="100">
        <input class="poll-opt-inp" type="text" placeholder="Вариант 2" maxlength="100">
        <input class="poll-opt-inp" type="text" placeholder="Вариант 3 (необязательно)" maxlength="100">
        <input class="poll-opt-inp" type="text" placeholder="Вариант 4 (необязательно)" maxlength="100">
        <button type="button" class="btn-accent" onclick="submitCreatePoll()">Опубликовать опрос</button>
    `;
}

async function submitCreatePoll() {
    const question = document.getElementById("poll-q-inp")?.value.trim();
    const options = Array.from(document.querySelectorAll(".poll-opt-inp")).map(i => i.value.trim()).filter(Boolean);
    if (!question || options.length < 2) { alert("Введите вопрос и минимум 2 варианта ответа"); return; }
    try {
        await api("POST", "/api/polls", { chat_id: activeChatId, question, options, is_anonymous: true });
        closeModal();
    } catch (err) { alert(err.message); }
}


/* ==================== Сетка Эмодзи, Стикеры и Панель ввода (Часть 13/20) ==================== */
function initMediaPickers() {
    const emPop = document.getElementById("emoji-pop");
    const stPop = document.getElementById("sticker-pop");
    if (!emPop || !stPop) return;

    emPop.innerHTML = `
        <div class="seg-tabs" style="margin:0;border-radius:0">
            <button type="button" class="active" onclick="switchMediaTrayTab('emoji')">Эмодзи</button>
            <button type="button" onclick="switchMediaTrayTab('sticker')">Стикеры</button>
        </div>
        <div class="emoji-grid">
            ${QUICK_EMOJIS.map(em => `<button type="button" onclick="insertEmojiToInput('${em}')">${em}</button>`).join("")}
        </div>
    `;
    renderStickerTray();
}

async function loadMyStickers() {
    try {
        myStickers = await api("GET", "/api/stickers");
        renderStickerTray();
    } catch {}
}

function renderStickerTray() {
    const stPop = document.getElementById("sticker-pop");
    if (!stPop) return;
    stPop.innerHTML = `
        <div class="seg-tabs" style="margin:0;border-radius:0">
            <button type="button" onclick="switchMediaTrayTab('emoji')">Эмодзи</button>
            <button type="button" class="active" onclick="switchMediaTrayTab('sticker')">Стикеры (${myStickers.length})</button>
        </div>
        <div style="padding:6px 10px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center">
            <span style="font-size:11.5px;color:var(--subtext)">Личный пак 👑</span>
            <label class="btn-accent small" style="cursor:pointer;padding:4px 10px;font-size:11.5px">
                + Стикер
                <input type="file" accept="image/*" style="display:none" onchange="uploadNewSticker(event)">
            </label>
        </div>
        <div class="sticker-grid">
            ${myStickers.length ? myStickers.map(s => `
                <div style="position:relative">
                    <img src="${escHtml(s.image_url)}" alt="sticker" onclick="sendStickerMsg('${escHtml(s.image_url)}')">
                    <button type="button" onclick="event.stopPropagation();deleteMySticker(${s.id})" style="position:absolute;top:2px;right:2px;background:rgba(0,0,0,0.65);color:#fff;border:none;border-radius:50%;width:18px;height:18px;font-size:10px;cursor:pointer">✕</button>
                </div>
            `).join("") : `<div class="empty-hint" style="grid-column:1/-1;padding:24px 8px">Добавьте свои стикеры (доступно с iChat Premium)</div>`}
        </div>
    `;
}

function toggleIosMediaTray() {
    closeIosAttach();
    const emPop = document.getElementById("emoji-pop");
    const stPop = document.getElementById("sticker-pop");
    const isOpen = emPop.style.display !== "none" || stPop.style.display !== "none";
    if (isOpen) { closeIosMediaTray(); return; }
    switchMediaTrayTab(pickerTab);
}

function switchMediaTrayTab(tab) {
    pickerTab = tab;
    const emPop = document.getElementById("emoji-pop");
    const stPop = document.getElementById("sticker-pop");
    emPop.style.display = tab === "emoji" ? "flex" : "none";
    stPop.style.display = tab === "sticker" ? "flex" : "none";
}

function closeIosMediaTray() {
    const emPop = document.getElementById("emoji-pop");
    const stPop = document.getElementById("sticker-pop");
    if (emPop) emPop.style.display = "none";
    if (stPop) stPop.style.display = "none";
}

function insertEmojiToInput(em) {
    const inp = document.getElementById("msg-inp");
    if (!inp) return;
    inp.value += em;
    inp.focus();
    onIosComposerInput();
}

async function uploadNewSticker(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!hasPremium()) { openPremiumModal(); return; }
    const fd = new FormData();
    fd.append("file", file);
    try {
        await api("POST", "/api/stickers", fd, true);
        await loadMyStickers();
    } catch (err) { alert(err.message); }
}

async function deleteMySticker(stickerId) {
    try {
        await api("DELETE", `/api/stickers/${stickerId}`);
        await loadMyStickers();
    } catch (err) { alert(err.message); }
}

async function sendStickerMsg(url) {
    if (!activeChatId) return;
    closeIosMediaTray();
    try {
        await api("POST", `/api/chats/${activeChatId}/messages`, { text: `[sticker]${url}`, reply_to_id: replyTo?.id || null });
        cancelCtx();
    } catch (err) { alert(err.message); }
}

function toggleIosAttach() {
    closeIosMediaTray();
    const sh = document.getElementById("ios-attach-sheet");
    if (sh) sh.style.display = sh.style.display === "none" ? "flex" : "none";
}

function closeIosAttach() {
    const sh = document.getElementById("ios-attach-sheet");
    if (sh) sh.style.display = "none";
}

function onIosComposerInput() {
    const val = (document.getElementById("msg-inp")?.value || "").trim();
    const hasContent = val.length > 0 || Boolean(attachFile);
    document.getElementById("send-btn").style.display = hasContent ? "flex" : "none";
    document.getElementById("media-mode-btn").style.display = hasContent ? "none" : "flex";
    if (val) sendTypingWs();
}

function onFileSelect(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    attachFile = file;
    document.getElementById("attach-bar").style.display = "flex";
    document.getElementById("attach-name").textContent = `📎 ${file.name}`;
    onIosComposerInput();
}

function handlePasteImage(e) {
    if (!activeChatId) return;
    const item = Array.from(e.clipboardData?.items || []).find(i => i.type.startsWith("image/"));
    if (!item) return;
    const file = item.getAsFile();
    if (!file) return;
    attachFile = file;
    document.getElementById("attach-bar").style.display = "flex";
    document.getElementById("attach-name").textContent = "📎 Изображение из буфера";
    onIosComposerInput();
}

function clearAttach() {
    attachFile = null;
    const bar = document.getElementById("attach-bar");
    if (bar) bar.style.display = "none";
    onIosComposerInput();
}


/* ==================== Отправка сообщений, ГС и Видеокружочки (Часть 14/20) ==================== */
async function sendMessage(e) {
    if (e) e.preventDefault();
    if (!activeChatId) return;
    closeIosMediaTray();
    closeIosAttach();

    const inp = document.getElementById("msg-inp");
    const text = (inp?.value || "").trim();

    if (editMsg) {
        if (!text) return;
        const mid = editMsg.id;
        cancelCtx();
        inp.value = "";
        onIosComposerInput();
        try { await api("PATCH", `/api/messages/${mid}`, { text }); }
        catch (err) { alert(err.message); }
        return;
    }

    if (!text && !attachFile) return;
    const fileToSend = attachFile;
    const replyId = replyTo?.id || null;
    inp.value = "";
    clearAttach();
    cancelCtx();

    try {
        let imageUrl = "";
        let finalText = text;
        if (fileToSend) {
            const fd = new FormData();
            fd.append("file", fileToSend);
            if (fileToSend.type.startsWith("video/")) {
                const up = await api("POST", "/api/upload/video", fd, true);
                finalText = `[round]${up.url}`;
            } else {
                const up = await api("POST", "/api/upload/image", fd, true);
                imageUrl = up.url;
            }
        }
        await api("POST", `/api/chats/${activeChatId}/messages`, {
            text: finalText,
            image_url: imageUrl,
            reply_to_id: replyId
        });
    } catch (err) { alert(err.message); }
}

function onMediaModeClick() {
    if (isHoldingRec) { isHoldingRec = false; return; }
    mediaRecMode = mediaRecMode === "voice" ? "round" : "voice";
    const btn = document.getElementById("media-mode-btn");
    if (btn) btn.dataset.mode = mediaRecMode;
    document.getElementById("icon-mode-voice").style.display = mediaRecMode === "voice" ? "block" : "none";
    document.getElementById("icon-mode-round").style.display = mediaRecMode === "round" ? "block" : "none";
}

function onMediaHoldStart(e) {
    if (e.button && e.button !== 0) return;
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
        isHoldingRec = true;
        if (mediaRecMode === "voice") startVoiceRecord();
        else startRoundRecord();
    }, 260);
}

function onMediaHoldEnd() {
    clearTimeout(holdTimer);
    if (isHoldingRec && mediaRecMode === "voice" && mediaRecorder?.state === "recording") {
        toggleVoiceRecord();
    }
}

async function startVoiceRecord() {
    if (!activeChatId) return;
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        recChunks = [];
        recSec = 0;
        mediaRecorder = new MediaRecorder(stream);
        mediaRecorder.ondataavailable = ev => { if (ev.data.size > 0) recChunks.push(ev.data); };
        mediaRecorder.onstop = async () => {
            stream.getTracks().forEach(t => t.stop());
            clearInterval(recTimer);
            document.getElementById("voice-rec-bar").style.display = "none";
            document.getElementById("composer-row").style.display = "flex";
            if (!recChunks.length) return;
            const blob = new Blob(recChunks, { type: "audio/webm" });
            const fd = new FormData();
            fd.append("file", blob, "voice.webm");
            try {
                const up = await api("POST", "/api/upload/voice", fd, true);
                await api("POST", `/api/chats/${activeChatId}/messages`, { text: `[voice]${up.url}` });
            } catch (err) { alert(err.message); }
        };
        mediaRecorder.start();
        document.getElementById("composer-row").style.display = "none";
        document.getElementById("voice-rec-bar").style.display = "flex";
        document.getElementById("voice-rec-timer").textContent = "0:00";
        recTimer = setInterval(() => {
            recSec++;
            const m = Math.floor(recSec / 60), s = String(recSec % 60).padStart(2, "0");
            document.getElementById("voice-rec-timer").textContent = `${m}:${s}`;
        }, 1000);
    } catch { alert("Нет доступа к микрофону"); }
}

function toggleVoiceRecord() {
    if (mediaRecorder && mediaRecorder.state === "recording") mediaRecorder.stop();
}

function cancelVoiceRecord() {
    recChunks = [];
    if (mediaRecorder && mediaRecorder.state === "recording") mediaRecorder.stop();
}

let roundStream = null;
async function startRoundRecord() {
    if (!activeChatId) return;
    try {
        roundStream = await navigator.mediaDevices.getUserMedia({ video: { width: 360, height: 360, facingMode: "user" }, audio: true });
        const vid = document.getElementById("round-preview-vid");
        if (vid) vid.srcObject = roundStream;
        recChunks = [];
        recSec = 0;
        mediaRecorder = new MediaRecorder(roundStream);
        mediaRecorder.ondataavailable = ev => { if (ev.data.size > 0) recChunks.push(ev.data); };
        mediaRecorder.start();
        document.getElementById("round-rec-overlay").style.display = "flex";
        document.getElementById("round-rec-timer").textContent = "0:00";
        recTimer = setInterval(() => {
            recSec++;
            const m = Math.floor(recSec / 60), s = String(recSec % 60).padStart(2, "0");
            document.getElementById("round-rec-timer").textContent = `${m}:${s}`;
            if (recSec >= 60) stopRoundRecord(false);
        }, 1000);
    } catch { alert("Нет доступа к камере или микрофону"); }
}

function stopRoundRecord(cancel = false) {
    clearInterval(recTimer);
    document.getElementById("round-rec-overlay").style.display = "none";
    if (mediaRecorder && mediaRecorder.state === "recording") {
        mediaRecorder.onstop = async () => {
            if (roundStream) { roundStream.getTracks().forEach(t => t.stop()); roundStream = null; }
            if (cancel || !recChunks.length) return;
            const blob = new Blob(recChunks, { type: "video/webm" });
            const fd = new FormData();
            fd.append("file", blob, "round.webm");
            try {
                const up = await api("POST", "/api/upload/round", fd, true);
                await api("POST", `/api/chats/${activeChatId}/messages`, { text: `[round]${up.url}` });
            } catch (err) { alert(err.message); }
        };
        mediaRecorder.stop();
    } else if (roundStream) {
        roundStream.getTracks().forEach(t => t.stop());
        roundStream = null;
    }
}


/* ==================== Группы, Каналы и Информация о чате (Часть 15/20) ==================== */
function openGroupModal() {
    showModalBox("Создать группу или канал", "440px");
    document.getElementById("modal-body").innerHTML = `
        <div class="seg-tabs">
            <button type="button" id="cg-type-group" class="active" onclick="selectCreateChatType(false)">Группа</button>
            <button type="button" id="cg-type-chan" onclick="selectCreateChatType(true)">Канал</button>
        </div>
        <input id="cg-title" type="text" placeholder="Название..." maxlength="60">
        <input id="cg-username" type="text" placeholder="@публичная_ссылка (необязательно)" maxlength="40">
        <textarea id="cg-desc" rows="2" placeholder="Описание..." maxlength="250"></textarea>
        <input id="cg-members" type="text" placeholder="Участники через запятую (@user1, @user2)">
        <button type="button" class="btn-accent" onclick="submitCreateGroup()">Создать</button>
    `;
}

let createIsChannel = false;
function selectCreateChatType(isChan) {
    createIsChannel = isChan;
    document.getElementById("cg-type-group")?.classList.toggle("active", !isChan);
    document.getElementById("cg-type-chan")?.classList.toggle("active", isChan);
}

async function submitCreateGroup() {
    const title = document.getElementById("cg-title")?.value.trim();
    const username = document.getElementById("cg-username")?.value.trim();
    const description = document.getElementById("cg-desc")?.value.trim();
    const rawMembers = document.getElementById("cg-members")?.value || "";
    const usernames = rawMembers.split(",").map(s => s.trim()).filter(Boolean);
    if (!title) { alert("Введите название"); return; }
    try {
        const chat = await api("POST", "/api/chats/group", { title, username, description, is_channel: createIsChannel, usernames });
        closeModal();
        await loadChats();
        openChat(chat.id);
    } catch (err) { alert(err.message); }
}

async function openChatInfo() {
    if (!activeChatObj) return;
    if (activeChatObj.type === "dm" && activeChatObj.peer?.username) {
        openUserProfileModal(activeChatObj.peer.username);
        return;
    }

    const c = activeChatObj;
    const canManage = c.member_role in { owner: 1, admin: 1 } || isAdminUser();
    showModalBox(c.is_channel ? "Информация о канале" : "Информация о группе", "480px");
    document.getElementById("modal-body").innerHTML = `
        <div style="display:flex;align-items:center;gap:12px">
            ${renderAvaHtml(c, "big")}
            <div>
                <div style="font-weight:800;font-size:17px">${escHtml(c.title)}</div>
                <div style="font-size:12.5px;color:var(--subtext)">${c.username ? "@" + escHtml(c.username) + " • " : ""}${c.member_count} участников</div>
            </div>
        </div>
        ${c.description ? `<div class="card-block" style="font-size:13px">${escHtml(c.description)}</div>` : ""}
        ${canManage ? `
            <div class="card-block">
                <div class="card-label">Управление</div>
                <div class="row-btns">
                    <label class="btn-ghost" style="cursor:pointer">
                        Сменить фото
                        <input type="file" accept="image/*" style="display:none" onchange="uploadGroupAvatar(event)">
                    </label>
                    <button type="button" class="btn-ghost" onclick="promptAddGroupMembers()">+ Участники</button>
                    <button type="button" class="btn-ghost" style="color:#f87171" onclick="clearCurrentChatHistory()">Очистить историю</button>
                </div>
            </div>
        ` : ""}
        <div class="card-label">Участники (${(c.members || []).length})</div>
        <div class="scroll-area" style="max-height:220px">
            ${(c.members || []).map(m => `
                <div class="chat-item" onclick="openUserProfileModal('${escHtml(m.username)}')">
                    ${renderAvaHtml(m, "sm")}
                    <div class="chat-info">
                        <div class="chat-top">
                            <span class="chat-title">${escHtml(m.display_name)} ${renderBadgesHtml(m)}</span>
                            <span class="chat-time">${m.role === "owner" ? "Владелец" : (m.role === "admin" ? "Админ" : "")}</span>
                        </div>
                        <div class="chat-sub">@${escHtml(m.username)}</div>
                    </div>
                </div>
            `).join("")}
        </div>
        ${c.type === "group" ? `<button type="button" class="btn-danger-full" onclick="leaveCurrentGroup()">Покинуть ${c.is_channel ? "канал" : "группу"}</button>` : ""}
    `;
}

async function uploadGroupAvatar(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !activeChatId) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
        await api("POST", `/api/chats/${activeChatId}/avatar`, fd, true);
        closeModal();
        openChat(activeChatId, false);
    } catch (err) { alert(err.message); }
}

async function promptAddGroupMembers() {
    const raw = prompt("Введите @username пользователей через запятую:");
    if (!raw || !activeChatId) return;
    const usernames = raw.split(",").map(s => s.trim()).filter(Boolean);
    if (!usernames.length) return;
    try {
        const res = await api("POST", `/api/chats/${activeChatId}/members`, { usernames });
        alert(`Добавлено участников: ${res.added}`);
        closeModal();
        openChat(activeChatId, false);
    } catch (err) { alert(err.message); }
}

async function clearCurrentChatHistory() {
    if (!activeChatId || !confirm("Удалить все сообщения в этом чате?")) return;
    try {
        await api("DELETE", `/api/chats/${activeChatId}/messages`);
        closeModal();
    } catch (err) { alert(err.message); }
}

async function leaveCurrentGroup() {
    if (!activeChatId || !confirm("Вы точно хотите выйти?")) return;
    try {
        await api("DELETE", `/api/chats/${activeChatId}/members/me`);
        closeModal();
        closeChat();
        await loadChats();
    } catch (err) { alert(err.message); }
}

/* ==================== Истории (Stories 24ч) (Часть 16/20) ==================== */
async function loadStories() {
    try {
        activeStories = await api("GET", "/api/stories");
        renderStoriesBar();
    } catch {}
}

function renderStoriesBar() {
    const bar = document.getElementById("stories-bar");
    if (!bar || !me) return;

    const myGroup = activeStories.find(g => g.user_id === me.id);
    const others = activeStories.filter(g => g.user_id !== me.id);

    let html = `
        <div class="story-pill" onclick="${myGroup ? `openStoryViewer(${me.id})` : `openCreateStoryModal()`}">
            <div class="story-ring ${myGroup ? (myGroup.has_unseen ? "unseen" : "seen") : ""}" style="position:relative">
                ${renderAvaHtml(me)}
                <span class="story-add-plus" onclick="event.stopPropagation();openCreateStoryModal()">+</span>
            </div>
            <span class="story-lbl">Моя история</span>
        </div>
    `;

    html += others.map(g => `
        <div class="story-pill" onclick="openStoryViewer(${g.user_id})">
            <div class="story-ring ${g.has_unseen ? "unseen" : "seen"}">
                ${renderAvaHtml(g)}
            </div>
            <span class="story-lbl">${escHtml(g.display_name || g.username)}</span>
        </div>
    `).join("");

    bar.innerHTML = html;
}

function openCreateStoryModal() {
    showModalBox("📸 Новая история (24 часа)", "420px");
    document.getElementById("modal-body").innerHTML = `
        <label class="btn-accent" style="display:block;text-align:center;cursor:pointer">
            Выбрать фото для истории
            <input id="story-file-inp" type="file" accept="image/*" style="display:none" onchange="previewStoryFile(this)">
        </label>
        <div id="story-preview-box" style="text-align:center;display:none">
            <img id="story-preview-img" src="" style="max-height:240px;border-radius:12px;margin:8px auto">
        </div>
        <input id="story-caption-inp" type="text" placeholder="Подпись к истории (необязательно)" maxlength="160">
        <button type="button" class="btn-accent" onclick="submitCreateStory()">Опубликовать историю</button>
    `;
}

let pendingStoryFile = null;
function previewStoryFile(inp) {
    const file = inp.files?.[0];
    if (!file) return;
    pendingStoryFile = file;
    const url = URL.createObjectURL(file);
    document.getElementById("story-preview-img").src = url;
    document.getElementById("story-preview-box").style.display = "block";
}

async function submitCreateStory() {
    if (!pendingStoryFile) { alert("Сначала выберите фото!"); return; }
    const caption = document.getElementById("story-caption-inp")?.value.trim() || "";
    const fd = new FormData();
    fd.append("file", pendingStoryFile);
    fd.append("caption", caption);
    try {
        await api("POST", "/api/stories", fd, true);
        pendingStoryFile = null;
        closeModal();
        await loadStories();
    } catch (err) { alert(err.message); }
}

let curStoryGroup = null, curStoryIdx = 0;
function openStoryViewer(userId) {
    const grp = activeStories.find(g => g.user_id === userId);
    if (!grp || !grp.items?.length) return;
    curStoryGroup = grp;
    curStoryIdx = 0;
    renderStorySlide();
}

function closeStoryViewer() {
    const bg = document.getElementById("story-viewer");
    if (bg) { bg.style.display = "none"; bg.innerHTML = ""; }
    loadStories();
}

function renderStorySlide() {
    const bg = document.getElementById("story-viewer");
    if (!bg || !curStoryGroup) return;
    const item = curStoryGroup.items[curStoryIdx];
    if (!item) { closeStoryViewer(); return; }

    api("POST", `/api/stories/${item.id}/view`).catch(() => {});
    const isMine = curStoryGroup.user_id === me?.id || isAdminUser();

    bg.style.display = "flex";
    bg.innerHTML = `
        <div class="story-card-view" onclick="event.stopPropagation()">
            <div class="story-progress-row">
                ${curStoryGroup.items.map((_, i) => `<div class="story-seg ${i <= curStoryIdx ? "active" : ""}"></div>`).join("")}
            </div>
            <div class="story-top-bar">
                <div style="display:flex;align-items:center;gap:8px">
                    ${renderAvaHtml(curStoryGroup, "sm")}
                    <div>
                        <div style="font-weight:800;font-size:13.5px;color:#fff">${escHtml(curStoryGroup.display_name)}</div>
                        <div style="font-size:11px;color:rgba(255,255,255,0.7)">👁️ ${item.views_count || 1}</div>
                    </div>
                </div>
                <div style="display:flex;gap:6px">
                    ${isMine ? `<button type="button" class="btn-ghost" style="color:#f87171" onclick="deleteCurrentStory(${item.id})">🗑️</button>` : ""}
                    <button type="button" class="btn-ghost" style="color:#fff" onclick="closeStoryViewer()">✕</button>
                </div>
            </div>
            <img src="${escHtml(item.media_url)}" class="story-full-img" alt="" onclick="nextStorySlide()">
            ${item.caption ? `<div class="story-caption-bar">${escHtml(item.caption)}</div>` : ""}
        </div>
    `;
}

function nextStorySlide() {
    if (!curStoryGroup) return;
    if (curStoryIdx + 1 < curStoryGroup.items.length) {
        curStoryIdx++;
        renderStorySlide();
    } else {
        closeStoryViewer();
    }
}

async function deleteCurrentStory(storyId) {
    if (!confirm("Удалить эту историю?")) return;
    try {
        await api("DELETE", `/api/stories/${storyId}`);
        closeStoryViewer();
    } catch (err) { alert(err.message); }
}
/* ==================== Обновления 3.0 и Локальный ИИ-агент (Часть 17/20) ==================== */
function renderUpdates() {
    const feed = document.getElementById("updates-feed");
    if (!feed) return;
    const customUpds = CacheStore.get("custom_updates", []);
    const all = [...customUpds, ...DEFAULT_UPDATES];
    feed.innerHTML = all.map(u => `
        <div class="card-block">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                <b style="font-size:14.5px;color:var(--accent)">${escHtml(u.title)}</b>
                <span style="font-size:11.5px;color:var(--subtext)">${escHtml(u.date || "")}</span>
            </div>
            <div style="font-size:13px;line-height:1.5;white-space:pre-line">${escHtml(u.text)}</div>
        </div>
    `).join("");
}

function publishUpdate() {
    if (!isAdminUser()) return;
    const title = document.getElementById("upd-title")?.value.trim();
    const text = document.getElementById("upd-text")?.value.trim();
    if (!title || !text) { alert("Заполните заголовок и текст"); return; }
    const customUpds = CacheStore.get("custom_updates", []);
    customUpds.unshift({ id: Date.now(), title, text, date: new Date().toLocaleDateString("ru-RU") });
    CacheStore.set("custom_updates", customUpds);
    document.getElementById("upd-title").value = "";
    document.getElementById("upd-text").value = "";
    renderUpdates();
}

function getLocalAiHistory() {
    return CacheStore.get("ai_hist_" + (me?.id || 0), []);
}

function saveLocalAiHistory(arr) {
    CacheStore.set("ai_hist_" + (me?.id || 0), arr.slice(-20));
}

function openLocalAiChatModal() {
    showModalBox("🤖 iChat AI — Персональный ассистент", "520px");
    renderLocalAiBody();
}

function renderLocalAiBody() {
    const body = document.getElementById("modal-body");
    if (!body) return;
    const hist = getLocalAiHistory();
    body.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center">
            <span style="font-size:12px;color:var(--subtext)">Отвечает на любые вопросы 24/7</span>
            <button type="button" class="btn-ghost" style="font-size:11.5px" onclick="clearLocalAiHistory()">Очистить чат</button>
        </div>
        <div id="ai-chat-scroll" style="display:flex;flex-direction:column;gap:8px;max-height:330px;overflow-y:auto;padding:10px;background:var(--surface);border-radius:14px;border:1px solid var(--border)">
            <div class="support-msg-item ai">
                <div style="font-size:10.5px;opacity:0.75;font-weight:700;margin-bottom:2px">iChat AI</div>
                <div>Привет! Я встроенный ИИ-агент iChat 3.0. Спроси меня о чём угодно или попроси помочь с текстом, кодом или функциями мессенджера!</div>
            </div>
            ${hist.map(m => `
                <div class="support-msg-item ${m.role === "user" ? "user" : "ai"}">
                    <div style="font-size:10.5px;opacity:0.75;font-weight:700;margin-bottom:2px">${m.role === "user" ? escHtml(me?.display_name || "Вы") : "iChat AI"}</div>
                    <div>${escHtml(m.content).replace(/\n/g, "<br>")}</div>
                </div>
            `).join("")}
        </div>
        <form onsubmit="submitLocalAiPrompt(event)" style="display:flex;gap:8px">
            <input id="ai-prompt-inp" type="text" placeholder="Задайте вопрос ИИ..." autocomplete="off" style="flex:1">
            <button type="submit" id="ai-send-btn" class="btn-accent small">Спросить</button>
        </form>
    `;
    const sc = document.getElementById("ai-chat-scroll");
    if (sc) sc.scrollTop = sc.scrollHeight;
}

function clearLocalAiHistory() {
    saveLocalAiHistory([]);
    renderLocalAiBody();
    renderChatList();
}

async function submitLocalAiPrompt(e) {
    e.preventDefault();
    const inp = document.getElementById("ai-prompt-inp");
    const btn = document.getElementById("ai-send-btn");
    const promptText = (inp?.value || "").trim();
    if (!promptText) return;

    const hist = getLocalAiHistory();
    hist.push({ role: "user", content: promptText });
    saveLocalAiHistory(hist);
    renderLocalAiBody();

    const newBtn = document.getElementById("ai-send-btn");
    if (newBtn) { newBtn.disabled = true; newBtn.textContent = "Думает..."; }

    try {
        const res = await api("POST", "/api/ai/chat", { prompt: promptText, history: hist });
        hist.push({ role: "assistant", content: res.reply || "Пустой ответ" });
        saveLocalAiHistory(hist);
        renderLocalAiBody();
        renderChatList();
    } catch (err) {
        hist.push({ role: "assistant", content: "Ошибка: " + err.message });
        saveLocalAiHistory(hist);
        renderLocalAiBody();
    } finally {
        if (btn) btn.disabled = false;
    }
}
/* ==================== Служба поддержки iChat 3.0 (Часть 18/20) ==================== */
async function openSupportModal() {
    showModalBox("🎧 Служба поддержки iChat", "520px");
    const body = document.getElementById("modal-body");
    body.innerHTML = `<div class="empty-hint">Загрузка обращений...</div>`;
    try {
        const tickets = await api("GET", "/api/support/tickets");
        body.innerHTML = `
            <button type="button" class="btn-accent" onclick="openNewTicketForm()">+ Новое обращение в поддержку</button>
            <div class="card-label" style="margin-top:6px">Ваши обращения (${tickets.length})</div>
            ${tickets.length ? tickets.map(t => {
                const stMap = { ai: "Отвечает ИИ-агент", human: "Ожидает оператора", closed: "Закрыт" };
                return `
                    <div class="admin-card" style="cursor:pointer" onclick="openTicketThread(${t.id})">
                        <div class="chat-top">
                            <b>#${t.id} • ${escHtml(t.subject)}</b>
                            <span style="font-size:11.5px;color:var(--accent);font-weight:700">${stMap[t.status] || t.status}</span>
                        </div>
                        <div style="font-size:12px;color:var(--subtext)">Нажмите, чтобы открыть диалог</div>
                    </div>
                `;
            }).join("") : `<div class="empty-hint">У вас пока нет обращений. Сначала мгновенно ответит ИИ-оператор, а при необходимости можно позвать создателя @ichat!</div>`}
        `;
    } catch (err) { body.innerHTML = `<div class="err-msg">${err.message}</div>`; }
}

function openNewTicketForm() {
    showModalBox("Новое обращение в поддержку", "480px");
    document.getElementById("modal-body").innerHTML = `
        <div class="tg-field">
            <label>Категория вопроса</label>
            <select id="sup-cat" style="background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:12px;padding:10px">
                <option value="general">Общий вопрос по iChat</option>
                <option value="premium">iChat Premium и промокоды</option>
                <option value="bug">Сообщить об ошибке / баге</option>
                <option value="report">Жалоба на пользователя</option>
            </select>
        </div>
        <input id="sup-subj" type="text" placeholder="Краткая тема обращения" maxlength="120">
        <textarea id="sup-text" rows="4" placeholder="Опишите проблему или вопрос подробно..."></textarea>
        <button type="button" class="btn-accent" onclick="submitSupportTicket()">Отправить в поддержку</button>
    `;
}

async function submitSupportTicket() {
    const category = document.getElementById("sup-cat")?.value || "general";
    const subject = document.getElementById("sup-subj")?.value.trim();
    const text = document.getElementById("sup-text")?.value.trim();
    if (!subject || !text) { alert("Заполните тему и текст обращения"); return; }
    try {
        const res = await api("POST", "/api/support/tickets", { category, subject, text });
        openTicketThread(res.id);
    } catch (err) { alert(err.message); }
}

async function openTicketThread(ticketId) {
    showModalBox(`Обращение #${ticketId}`, "540px");
    const body = document.getElementById("modal-body");
    body.innerHTML = `<div class="empty-hint">Загрузка диалога...</div>`;
    try {
        const data = await api("GET", `/api/support/tickets/${ticketId}`);
        const t = data.ticket;
        const msgs = data.messages || [];
        const isAdm = isAdminUser();

        body.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                <div><b>${escHtml(t.subject)}</b> <span style="font-size:12px;color:var(--subtext)">(@${escHtml(t.username)})</span></div>
                <div style="display:flex;gap:6px">
                    ${!isAdm && t.status === "ai" ? `<button type="button" class="btn-ghost" style="font-size:11.5px;color:#fbbf24" onclick="escalateTicket(${t.id})">Позвать оператора (@ichat)</button>` : ""}
                    ${t.status !== "closed" ? `<button type="button" class="btn-ghost" style="font-size:11.5px;color:#f87171" onclick="closeTicketById(${t.id})">Закрыть тикет</button>` : ""}
                </div>
            </div>
            <div id="ticket-msgs-box" style="display:flex;flex-direction:column;gap:8px;max-height:320px;overflow-y:auto;padding:10px;background:var(--surface);border-radius:14px;border:1px solid var(--border)">
                ${msgs.map(m => `
                    <div class="support-msg-item ${m.sender_type}">
                        <div style="font-size:10.5px;opacity:0.75;margin-bottom:2px;font-weight:700">${escHtml(m.sender_name)}</div>
                        <div>${escHtml(m.text).replace(/\n/g, "<br>")}</div>
                    </div>
                `).join("")}
            </div>
            ${t.status !== "closed" ? `
                <form onsubmit="sendTicketReply(event, ${t.id})" style="display:flex;gap:8px">
                    <input id="ticket-reply-inp" type="text" placeholder="Написать ответ..." autocomplete="off" style="flex:1">
                    <button type="submit" class="btn-accent small">Отправить</button>
                </form>
            ` : `<div class="empty-hint" style="padding:8px">Обращение закрыто</div>`}
        `;
        const box = document.getElementById("ticket-msgs-box");
        if (box) box.scrollTop = box.scrollHeight;
    } catch (err) { body.innerHTML = `<div class="err-msg">${err.message}</div>`; }
}

async function sendTicketReply(e, ticketId) {
    e.preventDefault();
    const inp = document.getElementById("ticket-reply-inp");
    const text = (inp?.value || "").trim();
    if (!text) return;
    inp.value = "";
    try {
        await api("POST", `/api/support/tickets/${ticketId}/reply`, { text });
        openTicketThread(ticketId);
    } catch (err) { alert(err.message); }
}

async function escalateTicket(ticketId) {
    try {
        await api("POST", `/api/support/tickets/${ticketId}/escalate`);
        openTicketThread(ticketId);
    } catch (err) { alert(err.message); }
}

async function closeTicketById(ticketId) {
    try {
        await api("POST", `/api/support/tickets/${ticketId}/close`);
        openTicketThread(ticketId);
    } catch (err) { alert(err.message); }
}
/* ==================== Рефералы и Мини-игры iChat 3.0 (Часть 19/20) ==================== */
async function openReferralModal() {
    showModalBox("🎁 Реферальная программа", "440px");
    const body = document.getElementById("modal-body");
    body.innerHTML = `<div class="empty-hint">Загрузка статистики...</div>`;
    try {
        const st = await api("GET", "/api/referrals/me");
        const refLink = `${location.origin}/?ref=${encodeURIComponent(me?.username || me?.id || "")}`;
        body.innerHTML = `
            <div class="card-block">
                <div style="font-size:13px;line-height:1.5">
                    Приглашайте друзей в <b>iChat 3.0</b> по своей ссылке и получайте <b>+${st.bonus_days_per_friend} дня iChat Premium</b> за каждого приглашённого друга!
                </div>
            </div>
            <div class="tg-info-sheet">
                <div class="tg-info-row"><div class="tg-info-val">${st.count}</div><div class="tg-info-lbl">Приглашено друзей</div></div>
                <div class="tg-info-row"><div class="tg-info-val">${st.count * st.bonus_days_per_friend} дн.</div><div class="tg-info-lbl">Заработано дней Premium</div></div>
            </div>
            <input type="text" readonly value="${escHtml(refLink)}" onclick="this.select()">
            <button type="button" class="btn-accent" onclick="navigator.clipboard?.writeText('${escHtml(refLink)}').then(()=>alert('Реферальная ссылка скопирована!'))">Скопировать ссылку</button>
        `;
    } catch (err) { body.innerHTML = `<div class="err-msg">${err.message}</div>`; }
}

function openMiniGamesModal() {
    showModalBox("🎮 Мини-игры iChat 3.0", "420px");
    document.getElementById("modal-body").innerHTML = `
        <div class="row-btns" style="justify-content:center">
            <button type="button" class="btn-accent small" onclick="renderGameRPS()">✂️ Камень-Ножницы-Бумага</button>
            <button type="button" class="btn-ghost" onclick="renderGameGuess()">🎲 Угадай число (1–10)</button>
        </div>
        <div id="mini-game-arena" class="card-block" style="margin-top:8px;text-align:center">
            Выберите игру сверху, чтобы сыграть прямо сейчас!
        </div>
    `;
}

function renderGameRPS() {
    const arena = document.getElementById("mini-game-arena");
    if (!arena) return;
    arena.innerHTML = `
        <div style="font-weight:800;margin-bottom:10px">Сделайте ваш ход:</div>
        <div style="display:flex;justify-content:center;gap:10px">
            <button type="button" class="btn-ghost" style="font-size:24px;padding:10px 16px" onclick="playRPS('Камень 🪨')">🪨</button>
            <button type="button" class="btn-ghost" style="font-size:24px;padding:10px 16px" onclick="playRPS('Ножницы ✂️')">✂️</button>
            <button type="button" class="btn-ghost" style="font-size:24px;padding:10px 16px" onclick="playRPS('Бумага 📄')">📄</button>
        </div>
        <div id="rps-result" style="margin-top:12px;font-size:13.5px"></div>
    `;
}

function playRPS(userMove) {
    const moves = ["Камень 🪨", "Ножницы ✂️", "Бумага 📄"];
    const botMove = moves[Math.floor(Math.random() * moves.length)];
    let res = "Ничья! 🤝";
    if ((userMove.includes("Камень") && botMove.includes("Ножницы")) ||
        (userMove.includes("Ножницы") && botMove.includes("Бумага")) ||
        (userMove.includes("Бумага") && botMove.includes("Камень"))) {
        res = "Вы победили! 🎉";
    } else if (userMove !== botMove) {
        res = "Победил iChat Bot 🤖";
    }
    const el = document.getElementById("rps-result");
    if (el) el.innerHTML = `Вы: <b>${userMove}</b> vs Бот: <b>${botMove}</b><br><span style="color:var(--accent);font-weight:800">${res}</span>`;
}

function renderGameGuess() {
    const secret = Math.floor(Math.random() * 10) + 1;
    const arena = document.getElementById("mini-game-arena");
    if (!arena) return;
    arena.innerHTML = `
        <div style="font-weight:800;margin-bottom:8px">Бот загадал число от 1 до 10. Угадайте!</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;justify-content:center">
            ${Array.from({ length: 10 }, (_, i) => i + 1).map(n => `
                <button type="button" class="btn-ghost" style="width:38px;height:38px" onclick="checkGuessNum(${n}, ${secret})">${n}</button>
            `).join("")}
        </div>
        <div id="guess-result" style="margin-top:10px;font-size:13.5px"></div>
    `;
}

function checkGuessNum(pick, secret) {
    const el = document.getElementById("guess-result");
    if (!el) return;
    if (pick === secret) el.innerHTML = `<span style="color:var(--ok,#3dd68c);font-weight:800">🎯 В точку! Это число ${secret}!</span>`;
    else el.innerHTML = `<span style="color:#f87171">Мимо! Было загадано ${secret}.</span>`;
}
/* ==================== Админ-панель @ichat (Часть 20/20) ==================== */
function openAdminModal() {
    if (!isAdminUser()) return;
    showModalBox("🛡️ Админ-панель iChat 3.0", "640px");
    document.getElementById("modal-body").innerHTML = `
        <div class="seg-tabs">
            <button type="button" id="adm-tab-users" class="active" onclick="switchAdmTab('users')">Люди</button>
            <button type="button" id="adm-tab-promos" onclick="switchAdmTab('promos')">Промокоды</button>
            <button type="button" id="adm-tab-ips" onclick="switchAdmTab('ips')">IP-баны</button>
            <button type="button" id="adm-tab-support" onclick="switchAdmTab('support')">Поддержка</button>
        </div>
        <div id="admin-content"></div>
    `;
    switchAdmTab("users");
}

function switchAdmTab(tab) {
    ["users", "promos", "ips", "support"].forEach(t => {
        document.getElementById("adm-tab-" + t)?.classList.toggle("active", t === tab);
    });
    if (tab === "users") renderAdminUsers();
    else if (tab === "promos") renderAdminPromos();
    else if (tab === "ips") renderAdminIps();
    else if (tab === "support") renderAdminSupportTickets();
}

async function renderAdminUsers(query = "") {
    const box = document.getElementById("admin-content");
    if (!box) return;
    box.innerHTML = `
        <input id="adm-user-search" type="text" placeholder="Поиск по @username или имени..." value="${escHtml(query)}" oninput="renderAdminUsers(this.value)" style="margin-bottom:8px">
        <div id="adm-users-list" class="scroll-area" style="max-height:360px"><div class="empty-hint">Загрузка...</div></div>
    `;
    try {
        const users = await api("GET", "/api/admin/users?q=" + encodeURIComponent(query));
        const list = document.getElementById("adm-users-list");
        if (!list) return;
        list.innerHTML = users.map(u => `
            <div class="admin-card" style="margin-bottom:8px">
                <div class="chat-top">
                    <b>${escHtml(u.display_name)} (@${escHtml(u.username)}) ${renderBadgesHtml(u)}</b>
                    <span style="font-size:11px;color:var(--subtext)">IP: ${escHtml(u.last_ip || "—")} • ${u.status}</span>
                </div>
                ${u.username.toLowerCase() !== SUPER_ADMIN ? `
                    <div class="row-btns" style="margin-top:6px">
                        <button type="button" class="btn-ghost" onclick="admSetVerify(${u.id}, ${!u.verified})">${u.verified ? "Снять галочку" : "✓ Галочка"}</button>
                        <button type="button" class="btn-ghost" onclick="admGivePrem(${u.id}, 30)">+30 дн. 👑</button>
                        <button type="button" class="btn-ghost" onclick="admGivePrem(${u.id}, 0)">Снять 👑</button>
                        <button type="button" class="btn-ghost" onclick="admSetStatus(${u.id}, '${u.status === "frozen" ? "active" : "frozen"}')">${u.status === "frozen" ? "Разморозить" : "Заморозить"}</button>
                        <button type="button" class="btn-ghost" style="color:#f87171" onclick="admSetStatus(${u.id}, '${u.status === "banned" ? "active" : "banned"}')">${u.status === "banned" ? "Разбанить" : "Бан"}</button>
                    </div>
                ` : `<div style="font-size:11.5px;color:#fbbf24">Главный администратор проекта</div>`}
            </div>
        `).join("");
    } catch (err) { box.innerHTML = `<div class="err-msg">${err.message}</div>`; }
}

async function admSetVerify(uid, verified) {
    try { await api("POST", `/api/admin/users/${uid}/verify`, { verified }); renderAdminUsers(); }
    catch (err) { alert(err.message); }
}

async function admGivePrem(uid, days) {
    try { await api("POST", `/api/admin/users/${uid}/premium`, { days }); renderAdminUsers(); }
    catch (err) { alert(err.message); }
}

async function admSetStatus(uid, status) {
    try { await api("POST", `/api/admin/users/${uid}/status`, { status }); renderAdminUsers(); }
    catch (err) { alert(err.message); }
}

async function renderAdminPromos() {
    const box = document.getElementById("admin-content");
    if (!box) return;
    box.innerHTML = `<div class="empty-hint">Загрузка промокодов...</div>`;
    try {
        const promos = await api("GET", "/api/admin/promos");
        box.innerHTML = `
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
                <input id="new-promo-code" type="text" placeholder="КОД (напр. ICHAT2027)" style="flex:1;text-transform:uppercase">
                <input id="new-promo-days" type="number" value="30" min="1" style="width:80px" title="Дней">
                <input id="new-promo-uses" type="number" value="10" min="1" style="width:80px" title="Активаций">
                <button type="button" class="btn-accent small" onclick="admCreatePromo()">Создать</button>
            </div>
            <div class="scroll-area" style="max-height:300px">
                ${promos.map(p => `
                    <div class="admin-card" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                        <div><b>${escHtml(p.code)}</b> • ${p.days} дн. • Осталось активаций: <b>${p.uses_left}</b></div>
                        <button type="button" class="btn-ghost" style="color:#f87171" onclick="admDeletePromo('${escHtml(p.code)}')">Удалить</button>
                    </div>
                `).join("") || `<div class="empty-hint">Промокодов пока нет</div>`}
            </div>
        `;
    } catch (err) { box.innerHTML = `<div class="err-msg">${err.message}</div>`; }
}

async function admCreatePromo() {
    const code = document.getElementById("new-promo-code")?.value.trim();
    const days = Number(document.getElementById("new-promo-days")?.value || 30);
    const uses = Number(document.getElementById("new-promo-uses")?.value || 1);
    if (!code) return;
    try { await api("POST", "/api/admin/promos", { code, days, uses }); renderAdminPromos(); }
    catch (err) { alert(err.message); }
}

async function admDeletePromo(code) {
    try { await api("DELETE", `/api/admin/promos/${encodeURIComponent(code)}`); renderAdminPromos(); }
    catch (err) { alert(err.message); }
}

async function renderAdminIps() {
    const box = document.getElementById("admin-content");
    if (!box) return;
    box.innerHTML = `<div class="empty-hint">Загрузка списка IP...</div>`;
    try {
        const ips = await api("GET", "/api/admin/ips");
        box.innerHTML = `
            <div style="display:flex;gap:6px;margin-bottom:10px">
                <input id="ban-ip-val" type="text" placeholder="IP-адрес (напр. 1.2.3.4)" style="flex:1">
                <input id="ban-ip-reason" type="text" placeholder="Причина" style="flex:1">
                <button type="button" class="btn-accent small" onclick="admBanIp()">Забанить IP</button>
            </div>
            <div class="scroll-area" style="max-height:300px">
                ${ips.map(i => `
                    <div class="admin-card" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                        <div><b>${escHtml(i.ip)}</b> — ${escHtml(i.reason || "Без причины")}</div>
                        <button type="button" class="btn-ghost" onclick="admUnbanIp('${escHtml(i.ip)}')">Разбанить</button>
                    </div>
                `).join("") || `<div class="empty-hint">Заблокированных IP нет</div>`}
            </div>
        `;
    } catch (err) { box.innerHTML = `<div class="err-msg">${err.message}</div>`; }
}

async function admBanIp() {
    const ip = document.getElementById("ban-ip-val")?.value.trim();
    const reason = document.getElementById("ban-ip-reason")?.value.trim() || "";
    if (!ip) return;
    try { await api("POST", "/api/admin/ips", { ip, reason }); renderAdminIps(); }
    catch (err) { alert(err.message); }
}

async function admUnbanIp(ip) {
    try { await api("DELETE", `/api/admin/ips/${encodeURIComponent(ip)}`); renderAdminIps(); }
    catch (err) { alert(err.message); }
}

async function renderAdminSupportTickets() {
    const box = document.getElementById("admin-content");
    if (!box) return;
    try {
        const tickets = await api("GET", "/api/support/tickets");
        box.innerHTML = tickets.length ? tickets.map(t => `
            <div class="admin-card" style="cursor:pointer;margin-bottom:6px" onclick="openTicketThread(${t.id})">
                <div class="chat-top">
                    <b>#${t.id} • ${escHtml(t.subject)} (@${escHtml(t.username)})</b>
                    <span style="font-size:11.5px;font-weight:700;color:${t.status === "human" ? "#fbbf24" : (t.status === "closed" ? "var(--subtext)" : "var(--ok)")}">
                        ${t.status === "human" ? "Ждёт оператора" : (t.status === "closed" ? "Закрыт" : "Ведёт ИИ-агент")}
                    </span>
                </div>
                <div style="font-size:12px;color:var(--subtext)">Нажмите, чтобы открыть переписку и ответить</div>
            </div>
        `).join("") : `<div class="empty-hint">Обращений в службу поддержки пока нет</div>`;
    } catch (err) { box.innerHTML = `<div class="err-msg">${err.message}</div>`; }
}
/* ==================== ПАТЧ ПОВЕРХ app.js: Анти-спам WS + Реалтайм-фоллбэк + Очистка 404 ==================== */
(function patchRealtimeAndMediaV3() {
    let wsBackoff = 5000;
    let pollInterval = null;

    function runSafeFallbackSync() {
        if (pollInterval) return;
        pollInterval = setInterval(async () => {
            if (!me || (ws && ws.readyState === WebSocket.OPEN)) return;
            try {
                await loadChats();
                if (activeChatId) {
                    const hist = await api("GET", `/api/chats/${activeChatId}/messages?limit=50`);
                    const incoming = hist.messages || [];
                    const lastOld = messages[messages.length - 1]?.id;
                    const lastNew = incoming[incoming.length - 1]?.id;
                    if (incoming.length !== messages.length || lastOld !== lastNew) {
                        messages = incoming;
                        peerLastReadId = hist.peer_last_read_id || peerLastReadId;
                        renderMessages(true);
                    }
                }
            } catch {}
        }, 4000);
    }

    window.connectWS = function() {
        if (!me) return;
        if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
        clearInterval(wsPingTimer);

        const proto = location.protocol === "https:" ? "wss:" : "ws:";
        const pill = document.getElementById("ws-pill");
        if (pill) { pill.className = "ws-pill"; pill.title = "Синхронизация..."; }

        try {
            ws = new WebSocket(`${proto}//${location.host}/ws`);
        } catch {
            runSafeFallbackSync();
            return;
        }

        ws.onopen = () => {
            wsBackoff = 5000;
            if (pollInterval) { clearInterval(pollInterval); pollInterval = null; }
            if (pill) { pill.className = "ws-pill ok"; pill.title = "В сети (WebSocket)"; }
            wsPingTimer = setInterval(() => {
                if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "ping" }));
            }, 25000);
        };

        ws.onerror = () => {
            runSafeFallbackSync();
        };

        ws.onclose = () => {
            if (pill) { pill.className = "ws-pill ok"; pill.title = "Онлайн (Live Sync)"; }
            clearInterval(wsPingTimer);
            runSafeFallbackSync();
            if (me) {
                setTimeout(() => window.connectWS(), wsBackoff);
                wsBackoff = Math.min(wsBackoff * 2, 30000);
            }
        };

        ws.onmessage = e => {
            let ev = null;
            try { ev = JSON.parse(e.data); } catch { return; }
            handleWsEvent(ev);
        };
    };

    // Перезапускаем соединение с новым защитным обработчиком, если пользователь уже вошёл
    if (typeof me !== "undefined" && me) {
        if (ws) { try { ws.onclose = null; ws.close(); } catch {} ws = null; }
        window.connectWS();
    }

    // Автоматически прячем битые картинки/аватарки (404) без поломки верстки
    document.addEventListener("error", e => {
        if (e.target && e.target.tagName === "IMG") {
            e.target.style.display = "none";
        }
    }, true);
})();
