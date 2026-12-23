/* ==================== iChat 1.0 — Full Telegram-Class Release ==================== */
const CACHE_PREFIX = "ichat_rel1_";
const SUPER_ADMIN = "ichat";

let authMode = "login", captchaId = "", checkTimer = null, searchTimer = null, peopleTimer = null;
let me = null, chats = [], activeChatId = null, messages = [], hasMore = false, peerLastReadId = 0;
let onlineSet = new Set(), typingMap = new Map(), myStickers = [];
let replyTo = null, editMsg = null, attachFile = null, ws = null, lastTypingSent = 0;
let activeChatFolder = "all", adminQuery = "", admSearchTimer = null;
let snowEnabled = localStorage.getItem(CACHE_PREFIX + "snow") !== "off";
let soundEnabled = localStorage.getItem(CACHE_PREFIX + "sound") !== "off";

const ACCENTS = ["#38bdf8", "#fbbf24", "#3dd68c", "#ff5c77", "#a855f7", "#ec4899"];
const PREMIUM_THEMES = new Set(["forest-mist", "material-peach", "ui-glass", "midnight-gold"]);
const PRESET_FONTS = {
    system: { label: "Системный", css: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif", size: "15px" },
    nunito: { label: "Округлый (Nunito)", css: "'Nunito', system-ui, sans-serif", size: "15px" },
    minecraft: { label: "Minecraft (Пиксельный)", css: "'Press Start 2P', monospace", size: "12px" },
    mono: { label: "JetBrains Mono", css: "'JetBrains Mono', monospace", size: "14px" },
    serif: { label: "Элегантный (Playfair)", css: "'Playfair Display', Georgia, serif", size: "15px" }
};
const WALLPAPERS = [
    { name: "По умолчанию", css: "", thumb: "#111829" },
    { name: "Северное сияние", css: "radial-gradient(circle at 20% 15%, #0f3642 0%, #0b101d 80%)", thumb: "linear-gradient(135deg, #0f3642, #0b101d)" },
    { name: "Новогодняя ночь", css: "radial-gradient(circle at 80% 10%, #2e183b 0%, #0b101d 75%)", thumb: "linear-gradient(135deg, #2e183b, #0b101d)" },
    { name: "Золотой иней", css: "radial-gradient(circle at 50% 0%, #332712 0%, #0b101d 80%)", thumb: "linear-gradient(135deg, #332712, #0b101d)" }
];
const QUICK_EMOJIS = ["🎄", "🥂", "❄️", "✨", "🎁", "❤️", "🔥", "😂", "👍", "😭", "😮", "🎉", "😎", "🤝", "💯", "🚀", "👑", "💎", "⚡", "🤯"];
const BASE_REACTIONS = ["🎄", "❤️", "🔥", "🥂", "😂", "👍"];
const PREM_REACTIONS = ["👑", "💎", "🚀", "⚡"];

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

const DEFAULT_UPDATES = [
    {
        id: 1000,
        title: "Релиз iChat 1.0 — Выход из беты! 🚀👑",
        date: "20.12.2026",
        text: "• Главный официальный канал iChat Official вместо общего чата\n• Полноценные каналы и группы как в Telegram (создание, админы, описание, аватарки, @ссылки)\n• Закрепление сообщений сверху чата и видеокружочки с камеры\n• Звёздные подарки на профиль, точное время «был(а) в сети» и iChat Premium"
    }
];

const CacheStore = {
    MAX_CHATS: 15,
    get(key, fallback = null) {
        try { const raw = localStorage.getItem(CACHE_PREFIX + key); return raw ? JSON.parse(raw) : fallback; }
        catch { return fallback; }
    },
    set(key, val) {
        try { localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(val)); } catch {}
    },
    saveChatMsgs(chatId, incoming) {
        if (!chatId || !Array.isArray(incoming) || !incoming.length) return;
        const key = "msgs_" + chatId;
        const map = new Map();
        this.get(key, []).forEach(m => { if (m && m.id && !m._pending) map.set(m.id, m); });
        incoming.forEach(m => { if (m && m.id && !m._pending) map.set(m.id, m); });
        const merged = Array.from(map.values()).sort((a, b) => Number(a.id) - Number(b.id)).slice(-100);
        let recent = this.get("recent", []).filter(id => id !== chatId);
        recent.unshift(chatId);
        if (recent.length > this.MAX_CHATS) {
            recent.slice(this.MAX_CHATS).forEach(old => localStorage.removeItem(CACHE_PREFIX + "msgs_" + old));
            recent = recent.slice(0, this.MAX_CHATS);
        }
        this.set("recent", recent);
        this.set(key, merged);
    },
    clearSession() {
        try {
            Object.keys(localStorage)
                .filter(k => k.startsWith(CACHE_PREFIX + "me") || k.startsWith(CACHE_PREFIX + "msgs_") || k === CACHE_PREFIX + "recent")
                .forEach(k => localStorage.removeItem(k));
        } catch {}
    }
};

function compressImageFile(file, maxSide = 1440, quality = 0.84) {
    return new Promise(resolve => {
        if (!file || !file.type.startsWith("image/") || file.type === "image/gif" || file.size < 450 * 1024) return resolve(file);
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
    if (isForm && body instanceof FormData && (url === "/api/upload/image" || url.endsWith("/avatar"))) {
        const rawFile = body.get("file");
        if (rawFile instanceof File) {
            const maxS = url.endsWith("/avatar") ? 512 : 1440;
            const comp = await compressImageFile(rawFile, maxS, 0.85);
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

window.addEventListener("DOMContentLoaded", async () => {
    restoreCustomization();
    initCustomStudio();
    initEmojiPicker();
    initSnowfall();
    initMobileUX();
    updateCountdown();
    setInterval(updateCountdown, 60000);
    document.addEventListener("paste", handlePasteImage);

    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/static/sw.js").catch(() => {});

    const cachedMe = CacheStore.get("me");
    if (cachedMe) { me = cachedMe; startApp(true); }

    try {
        me = await api("GET", "/api/me");
        if (me.username?.toLowerCase() === SUPER_ADMIN) { me.role = "admin"; me.verified = true; me.is_premium = true; }
        CacheStore.set("me", me);
        if (!cachedMe) await startApp(false);
        else { paintMe(); await loadChats(); }

        const params = new URLSearchParams(location.search);
        const dmUser = params.get("dm");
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

function hasPremium() {
    return Boolean(me?.is_premium) || (me?.username || "").toLowerCase() === SUPER_ADMIN;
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
    const flakes = Array.from({ length: 42 }, () => ({ x: Math.random() * w, y: Math.random() * h, r: Math.random() * 2.4 + 1, s: Math.random() * 0.7 + 0.35, d: Math.random() * 1.5 }));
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
    r.onload = () => { try { localStorage.setItem(CACHE_PREFIX + "font_data", r.result); localStorage.setItem(CACHE_PREFIX + "font_name", f.name); } catch {} injectFontFace(r.result, f.name); };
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
    r.onload = () => { const css = `url('${r.result}')`; try { localStorage.setItem(CACHE_PREFIX + "wall", css); } catch {} document.documentElement.style.setProperty("--chat-wall", css); };
    r.readAsDataURL(f);
}

function resetCustom() { applySiteTheme("new-year", true); applyPresetFont("system"); }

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
    const n = new Notification(msg.sender?.display_name || "iChat 1.0", { body: msg.text || "Новое сообщение", tag: "ichat-" + msg.chat_id });
    n.onclick = () => { window.focus(); openChat(msg.chat_id); n.close(); };
}

function loginWithTelegram() {
    const tg = prompt("Введите ваш @username в Telegram для быстрого входа:");
    if (!tg || !tg.trim()) return;
    const clean = tg.trim().replace(/^@/, "").toLowerCase();
    document.getElementById("f-user").value = clean;
    switchAuthTab("register");
    document.getElementById("f-display").value = clean;
    document.getElementById("f-pass").focus();
    const err = document.getElementById("auth-error");
    err.style.color = "var(--accent)"; err.textContent = "Придумайте пароль для привязки @" + clean;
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
            hint.textContent = r.message; hint.className = "hint " + (r.available ? "ok" : "err");
        } catch {}
    }, 300);
}

async function loadCaptcha() {
    try {
        const c = await api("GET", "/api/captcha");
        captchaId = c.captcha_id; document.getElementById("captcha-q").textContent = c.question; document.getElementById("f-captcha").value = "";
    } catch { document.getElementById("captcha-q").textContent = "Ошибка капчи"; }
}

async function submitAuth(e) {
    e.preventDefault();
    const username = document.getElementById("f-user").value.trim(), password = document.getElementById("f-pass").value;
    const errEl = document.getElementById("auth-error"); errEl.textContent = "";
    try {
        if (authMode === "register") {
            me = await api("POST", "/api/auth/register", {
                username, password, display_name: document.getElementById("f-display").value.trim(),
                captcha_id: captchaId, captcha_answer: document.getElementById("f-captcha").value.trim(),
                website_trap: document.getElementById("f-trap").value
            });
        } else {
            me = await api("POST", "/api/auth/login", { username, password });
        }
        if (me.username?.toLowerCase() === SUPER_ADMIN) { me.role = "admin"; me.verified = true; me.is_premium = true; }
        CacheStore.set("me", me);
        await startApp(false);
    } catch (err) {
        errEl.textContent = err.message;
        if (authMode === "register") loadCaptcha();
    }
}
/* --- Навигация, Бейджи, Профиль и Подарки --- */
function switchDock(tabName) {
    document.querySelectorAll(".tab-view").forEach(el => { el.style.display = "none"; el.classList.remove("active"); });
    const target = document.getElementById("view-" + tabName);
    if (target) { target.style.display = "flex"; target.classList.add("active"); }
    document.querySelectorAll(".dock-item").forEach(btn => btn.classList.toggle("active", btn.dataset.tab === tabName));
    if (tabName === "contacts") searchPeopleTab();
    if (tabName === "updates") renderUpdates();
}

function isUserVerified(u) { return Boolean(u?.verified) || (u?.username || "").toLowerCase() === SUPER_ADMIN; }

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

function getPublicId(user) {
    if (user?.public_id) return user.public_id;
    const key = CACHE_PREFIX + "pub_id_" + (user?.id || 0);
    let saved = localStorage.getItem(key);
    if (!saved) { saved = String(10000000 + Math.floor(Math.random() * 89999999)); localStorage.setItem(key, saved); }
    return saved;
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

function copyMyProfileLink() {
    if (!me?.username) return;
    const link = `${location.origin}/?dm=${encodeURIComponent(me.username)}`;
    if (navigator.clipboard) navigator.clipboard.writeText(link).then(() => alert("Ссылка на ваш профиль скопирована:\n" + link));
    else prompt("Скопируйте ссылку на ваш профиль:", link);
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
            <div class="gift-card" title="От: ${g.from_display}${g.comment ? " — " + g.comment : ""}">
                <span class="g-em">${g.gift_emoji}</span>
                <span class="g-nm">${g.gift_name}</span>
                <span style="font-size:10px;color:var(--accent);display:block;margin-top:2px">от ${g.from_display}</span>
            </div>
        `).join("")}</div>`;
    } catch { body.innerHTML = `<div class="empty-hint">Ошибка загрузки подарков</div>`; }
}

async function openSendGiftModal(targetUserId, targetName) {
    showModalBox(`🎁 Подарок для ${targetName}`, "440px");
    const body = document.getElementById("modal-body");
    const isPrem = hasPremium();
    body.innerHTML = `
        <div class="gifts-grid">
            ${GIFTS_LIST.map((g, idx) => `
                <div class="gift-card ${idx === 0 ? "active" : ""}" data-em="${g.emoji}" onclick="selectGiftCard(this, '${g.emoji}', ${g.prem})">
                    <span class="g-em">${g.emoji}</span>
                    <span class="g-nm">${g.name}</span>
                    ${g.prem ? `<span style="font-size:9px;color:#fbbf24">👑 VIP</span>` : ""}
                </div>
            `).join("")}
        </div>
        <input id="gift-comment-inp" type="text" placeholder="Подпись к подарку (необязательно)" maxlength="120">
        <button type="button" class="btn-accent" onclick="confirmSendGift(${targetUserId})">Отправить подарок</button>
    `;
    window._selectedGiftEmoji = GIFTS_LIST[0].emoji;
}

function selectGiftCard(el, emoji, premOnly) {
    if (premOnly && !hasPremium()) { openPremiumModal(); return; }
    window._selectedGiftEmoji = emoji;
    document.querySelectorAll(".gift-card").forEach(c => c.style.borderColor = "var(--border)");
    el.style.borderColor = "var(--accent)";
}

async function confirmSendGift(targetUserId) {
    const emoji = window._selectedGiftEmoji || "🎄";
    const comment = document.getElementById("gift-comment-inp")?.value.trim() || "";
    try {
        await api("POST", `/api/users/${targetUserId}/gift`, { emoji, comment });
        closeModal();
        alert(`Подарок ${emoji} успешно отправлен!`);
    } catch (err) { alert(err.message); }
}

async function startApp(fromCache = false) {
    document.getElementById("auth-screen").style.display = "none";
    document.getElementById("app-screen").style.display = "flex";
    const pushBtn = document.getElementById("push-btn"); if (pushBtn) pushBtn.textContent = soundEnabled ? "🔔" : "🔕";
    paintMe(); renderUpdates();
    if (!fromCache) await loadChats();
    connectWS();
}

function paintMe() {
    const isSuper = me.username?.toLowerCase() === SUPER_ADMIN;
    if (isSuper) { me.role = "admin"; me.verified = true; me.is_premium = true; }
    const isPrem = hasPremium();

    const titleEl = document.getElementById("prof-name-title");
    if (titleEl) titleEl.innerHTML = `<span class="${getGradClass(me)}">${me.display_name}</span>${renderBadgesHtml(me)}`;
    document.getElementById("prof-tag-sub").textContent = "@" + me.username + " • в сети";
    const idEl = document.getElementById("prof-id-line"); if (idEl) idEl.textContent = `ID: ${getPublicId(me)}`;

    document.getElementById("edit-display").value = me.display_name;
    document.getElementById("edit-username").value = me.username;
    const bioInp = document.getElementById("edit-bio"); if (bioInp) bioInp.value = localStorage.getItem(CACHE_PREFIX + "bio_" + me.id) || "";

    const avaEl = document.getElementById("prof-ava");
    setAva(avaEl, me.avatar_url, me.display_name);
    avaEl.classList.toggle("prem-ring", isPrem);

    const dockAva = document.getElementById("dock-ava-circle");
    if (me.avatar_url) dockAva.innerHTML = `<img src="${me.avatar_url}" alt="">`;
    else dockAva.textContent = (me.display_name || "U")[0].toUpperCase();

    const premBtnLabel = document.getElementById("prem-btn-label");
    if (premBtnLabel) premBtnLabel.textContent = isPrem ? "👑 iChat Premium активен — управление" : "👑 iChat Premium — открыть возможности (149 ₽)";

    const premCard = document.getElementById("prem-settings-card");
    if (premCard) {
        premCard.style.display = isPrem ? "flex" : "none";
        document.querySelectorAll("#prem-color-btns button").forEach(b => b.classList.toggle("active", b.dataset.col === (me.name_color || "")));
        const stBtn = document.getElementById("stealth-toggle-btn"); if (stBtn) stBtn.textContent = me.stealth_mode ? "Вкл (скрыт)" : "Выкл";
    }

    document.getElementById("admin-open-btn").style.display = me.role === "admin" ? "flex" : "none";
    const updBox = document.getElementById("update-admin-box"); if (updBox) updBox.style.display = isSuper ? "block" : "none";

    const frozen = me.status === "frozen" && !isSuper;
    document.getElementById("frozen-banner").style.display = frozen ? "block" : "none";
    document.getElementById("composer").style.display = frozen ? "none" : "block";
}

function setAva(el, url, name) {
    if (!el) return;
    if (url) {
        el.innerHTML = `<img src="${url}" alt="">`;
        const img = el.querySelector("img");
        if (img) img.onerror = () => { el.textContent = (name || "U")[0].toUpperCase(); };
    } else el.textContent = (name || "U")[0].toUpperCase();
}

async function saveProfile() {
    try {
        const display_name = document.getElementById("edit-display").value.trim(), username = document.getElementById("edit-username").value.trim();
        localStorage.setItem(CACHE_PREFIX + "bio_" + me.id, document.getElementById("edit-bio")?.value.trim() || "");
        me = await api("PATCH", "/api/me", { display_name, username });
        CacheStore.set("me", me); paintMe(); alert("Профиль сохранён");
    } catch (err) { alert(err.message); }
}

async function uploadAvatar(e) {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    try {
        const fd = new FormData(); fd.append("file", file);
        me = await api("POST", "/api/me/avatar", fd, true);
        CacheStore.set("me", me); paintMe(); loadChats();
    } catch (err) { alert(err.message); }
}

async function logout() { try { await api("POST", "/api/auth/logout"); } catch {} CacheStore.clearSession(); location.reload(); }
/* --- Обновления и iChat Premium --- */
function getUpdatesList() {
    try { const s = localStorage.getItem(CACHE_PREFIX + "changelog"); return s ? JSON.parse(s) : DEFAULT_UPDATES; }
    catch { return DEFAULT_UPDATES; }
}

function renderUpdates() {
    const feed = document.getElementById("updates-feed");
    if (!feed) return;
    const isSuper = me?.username?.toLowerCase() === SUPER_ADMIN;
    feed.innerHTML = getUpdatesList().map(u => `
        <div class="upd-card">
            <div class="upd-head">
                <span class="upd-title">${u.title}</span>
                <span class="upd-date">${u.date} ${isSuper ? `<button onclick="deleteUpdate(${u.id})" style="color:var(--danger);margin-left:6px">✖</button>` : ""}</span>
            </div>
            <div class="upd-body">${u.text}</div>
        </div>
    `).join("");
}

function publishUpdate() {
    if (me?.username?.toLowerCase() !== SUPER_ADMIN) return;
    const title = document.getElementById("upd-title").value.trim(), text = document.getElementById("upd-text").value.trim();
    if (!title || !text) return;
    const list = getUpdatesList();
    list.unshift({ id: Date.now(), title, date: new Date().toLocaleDateString("ru-RU"), text });
    localStorage.setItem(CACHE_PREFIX + "changelog", JSON.stringify(list));
    document.getElementById("upd-title").value = ""; document.getElementById("upd-text").value = "";
    renderUpdates();
}

function deleteUpdate(id) {
    if (me?.username?.toLowerCase() !== SUPER_ADMIN) return;
    localStorage.setItem(CACHE_PREFIX + "changelog", JSON.stringify(getUpdatesList().filter(u => u.id !== id)));
    renderUpdates();
}

let selectedPremPlan = "1 месяц — 149 ₽ (~85 ⭐️)";

function selectPremPlan(el, planText) {
    selectedPremPlan = planText;
    document.querySelectorAll(".prem-plan-card").forEach(c => c.classList.remove("active"));
    el.classList.add("active");
}

async function buyPremiumInTelegram() {
    const pubId = getPublicId(me);
    const tgText = encodeURIComponent(`Привет! Хочу оформить iChat Premium (${selectedPremPlan}). Мой ник: @${me.username}, ID: ${pubId}`);
    try { await api("POST", "/api/premium/notify-buy", { plan: selectedPremPlan }); } catch {}
    window.open("https://t.me" + tgText, "_blank", "noopener");
}

async function redeemPromoCode() {
    const inp = document.getElementById("promo-code-inp"), statusEl = document.getElementById("promo-status");
    const code = inp?.value.trim();
    if (!code) return;
    try {
        const res = await api("POST", "/api/premium/redeem", { code });
        if (res.user) { me = res.user; CacheStore.set("me", me); paintMe(); }
        if (statusEl) { statusEl.style.color = "var(--ok)"; statusEl.textContent = `Успешно! Активирован iChat Premium на ${res.days} дн.`; }
        setTimeout(() => openPremiumModal(), 1200);
    } catch (err) {
        if (statusEl) { statusEl.style.color = "var(--danger)"; statusEl.textContent = err.message; }
    }
}

function openPremiumModal() {
    showModalBox("👑 iChat Premium", "470px");
    const body = document.getElementById("modal-body");
    const isPrem = hasPremium();
    const untilText = me.premium_until
        ? (new Date(me.premium_until).getFullYear() >= 2090 ? "Активна бессрочно" : `Активна до ${new Date(me.premium_until).toLocaleDateString("ru-RU")}`)
        : "Не активна";

    body.innerHTML = `
        <div class="prem-hero-box">
            <div style="font-size:28px;margin-bottom:4px">👑</div>
            <div style="font-size:18px;font-weight:800;color:#fde68a">iChat Premium 1.0</div>
            <div style="font-size:12.5px;color:var(--subtext);margin-top:4px">Статус: <b style="color:${isPrem ? "var(--ok)" : "var(--text)"}">${isPrem ? untilText : "Базовый аккаунт"}</b></div>
        </div>
        <div class="prem-plans">
            <div class="prem-plan-card active" onclick="selectPremPlan(this, '1 месяц — 149 ₽ (~85 ⭐️)')">
                <div style="font-size:12px;color:var(--subtext)">1 месяц</div>
                <div style="font-size:16px;font-weight:800;color:#fde68a;margin:3px 0">149 ₽</div>
                <div style="font-size:11px;color:var(--subtext)">~85 ⭐️</div>
            </div>
            <div class="prem-plan-card" onclick="selectPremPlan(this, '3 месяца — 399 ₽ (~225 ⭐️)')">
                <div style="font-size:12px;color:var(--subtext)">3 месяца</div>
                <div style="font-size:16px;font-weight:800;color:#fde68a;margin:3px 0">399 ₽</div>
                <div style="font-size:11px;color:var(--ok)">Выгода 10%</div>
            </div>
            <div class="prem-plan-card" onclick="selectPremPlan(this, 'Навсегда — 899 ₽ (~500 ⭐️)')">
                <div style="font-size:12px;color:var(--subtext)">Навсегда</div>
                <div style="font-size:16px;font-weight:800;color:#fde68a;margin:3px 0">899 ₽</div>
                <div style="font-size:11px;color:var(--subtext)">~500 ⭐️</div>
            </div>
        </div>
        <button type="button" class="btn-accent" style="background:linear-gradient(135deg,#fbbf24,#f59e0b);color:#1c1202" onclick="buyPremiumInTelegram()">
            💎 Оплатить в Telegram (@moggerasik)
        </button>
        <div class="prem-perks">
            <div class="prem-perk-item"><span>✨</span><span><b>Градиентный ник, корона и статус-эмодзи</b> в чатах и каналах</span></div>
            <div class="prem-perk-item"><span>🎭</span><span><b>Личный стикерпак</b> (загрузка стикеров из Telegram, PNG/WEBP/GIF)</span></div>
            <div class="prem-perk-item"><span>🖼️</span><span><b>GIF-аватарки, золотая рамка</b> и 4 эксклюзивные темы дизайна</span></div>
            <div class="prem-perk-item"><span>🎙️</span><span><b>Голосовые до 5 минут</b>, сообщения до 8000 знаков и VIP-подарки</span></div>
            <div class="prem-perk-item"><span>🥷</span><span><b>Режим «Невидимка»</b> (скрытие онлайна и «печатает...») и свои обои/шрифты</span></div>
        </div>
        <div class="admin-card" style="margin-top:4px">
            <div class="card-label">Есть промокод?</div>
            <div style="display:flex;gap:8px">
                <input id="promo-code-inp" type="text" placeholder="Введите промокод" style="text-transform:uppercase">
                <button type="button" class="btn-ghost" onclick="redeemPromoCode()">Активировать</button>
            </div>
            <div id="promo-status" style="font-size:12px;margin-top:4px"></div>
        </div>
    `;
}

async function setPremColor(color) {
    try { me = await api("PATCH", "/api/me", { name_color: color }); CacheStore.set("me", me); paintMe(); }
    catch (err) { alert(err.message); }
}

async function setPremEmoji(emoji) {
    try { me = await api("PATCH", "/api/me", { status_emoji: emoji }); CacheStore.set("me", me); paintMe(); }
    catch (err) { alert(err.message); }
}

async function toggleStealthMode() {
    try { me = await api("PATCH", "/api/me", { stealth_mode: !me.stealth_mode }); CacheStore.set("me", me); paintMe(); }
    catch (err) { alert(err.message); }
}
/* --- Список чатов, Каналы, Контакты и Закрепы --- */
async function loadChats() {
    chats = await api("GET", "/api/chats");
    renderChatList();
    if (activeChatId) {
        renderHeader();
        updateChatComposerAccess();
    }
    const totalUnread = chats.reduce((s, c) => s + (c.unread || 0), 0);
    const badge = document.getElementById("dock-badge");
    badge.style.display = totalUnread > 0 ? "inline-block" : "none";
    badge.textContent = totalUnread > 99 ? "99+" : totalUnread;
}

function setChatFolder(folder) {
    activeChatFolder = folder;
    document.querySelectorAll(".folder-pill").forEach(btn => btn.classList.toggle("active", btn.dataset.folder === folder));
    renderChatList();
}

function onSearch() { clearTimeout(searchTimer); searchTimer = setTimeout(renderChatList, 250); }

async function renderChatList() {
    const list = document.getElementById("chat-list");
    const q = document.getElementById("search-input").value.trim();
    list.innerHTML = "";
    const needle = q.replace(/^@/, "").toLowerCase();

    let filtered = q ? chats.filter(c => c.title.toLowerCase().includes(needle) || (c.chat_username || "").includes(needle) || c.peer?.username.includes(needle)) : chats;
    if (activeChatFolder === "channel") filtered = filtered.filter(c => c.is_channel || c.type === "global");
    else if (activeChatFolder === "dm") filtered = filtered.filter(c => c.type === "dm");
    else if (activeChatFolder === "group") filtered = filtered.filter(c => c.type === "group" && !c.is_channel);
    else if (activeChatFolder === "unread") filtered = filtered.filter(c => (c.unread || 0) > 0);

    filtered.forEach(c => {
        const item = document.createElement("div");
        item.className = "chat-item" + (c.id === activeChatId ? " active" : "");
        item.onclick = () => openChat(c.id);

        const isChan = c.is_channel || c.type === "global";
        const last = c.last_message;
        let preview = c.type === "dm" ? "Напишите первым" : (isChan ? `${c.member_count || 0} подписчиков` : `${c.member_count || 0} участников`);
        if (last) {
            if (last.deleted) preview = "Пост удалён";
            else if ((last.text || "").startsWith("[sticker]")) preview = "🎭 Стикер";
            else if ((last.text || "").startsWith("[voice]")) preview = "🎙️ Голосовое сообщение";
            else if ((last.text || "").startsWith("[round]")) preview = "📹 Видеокружочек";
            else preview = last.text || (last.has_image ? "📷 Фото" : "");
        }

        const avaUrl = c.type === "dm" && c.peer ? c.peer.avatar_url : c.avatar_url;
        const letter = (c.title && c.title[0]) ? c.title[0].toUpperCase() : "#";
        const peerObj = c.type === "dm" && c.peer ? c.peer : { verified: c.type === "global" || c.verified };
        const isPeerPrem = Boolean(peerObj?.is_premium) || (peerObj?.username || "").toLowerCase() === SUPER_ADMIN;
        const iconPrefix = c.type === "global" ? "📌 " : (isChan ? "📢 " : "");

        item.innerHTML = `
            <div class="ava ${isPeerPrem ? "prem-ring" : ""}">${avaUrl ? `<img src="${avaUrl}">` : letter}</div>
            <div class="chat-meta">
                <div class="chat-top">
                    <span class="chat-name"><span class="${getGradClass(peerObj)}"></span>${renderBadgesHtml(peerObj)}</span>
                    ${c.unread > 0 ? `<span class="unread-pill">${c.unread}</span>` : ""}
                </div>
                <div class="chat-prev"></div>
            </div>
        `;
        item.querySelector(".chat-name span").textContent = iconPrefix + c.title;
        item.querySelector(".chat-prev").textContent = preview;
        const img = item.querySelector(".ava img");
        if (img) img.onerror = () => { img.parentElement.textContent = letter; };
        list.appendChild(item);
    });

    if (needle.length >= 2) {
        try {
            const [users, channels] = await Promise.all([
                api("GET", "/api/users/search?q=" + encodeURIComponent(needle)).catch(() => []),
                api("GET", "/api/channels/search?q=" + encodeURIComponent(needle)).catch(() => [])
            ]);
            const knownChatIds = new Set(chats.map(c => c.id));
            channels.filter(ch => !knownChatIds.has(ch.id)).forEach(ch => list.appendChild(buildChannelRow(ch)));
            const knownUserIds = new Set(chats.filter(c => c.type === "dm" && c.peer).map(c => c.peer.id));
            users.filter(u => !knownUserIds.has(u.id)).forEach(u => list.appendChild(buildUserRow(u)));
        } catch {}
    }
}

function buildChannelRow(ch) {
    const item = document.createElement("div");
    item.className = "chat-item";
    item.onclick = async () => {
        const joined = await api("POST", `/api/chats/${ch.id}/join`);
        document.getElementById("search-input").value = "";
        switchDock("chats");
        await loadChats();
        openChat(joined.id);
    };
    const letter = (ch.title && ch.title[0]) ? ch.title[0].toUpperCase() : "C";
    item.innerHTML = `
        <div class="ava">${ch.avatar_url ? `<img src="${ch.avatar_url}">` : letter}</div>
        <div class="chat-meta">
            <div class="chat-name">${ch.is_channel ? "📢 " : "👥 "}${ch.title}</div>
            <div class="chat-prev">@${ch.username} • ${ch.member_count} уч. (нажмите, чтобы вступить)</div>
        </div>
    `;
    return item;
}

function buildUserRow(u) {
    const item = document.createElement("div");
    item.className = "chat-item";
    item.onclick = async () => {
        const chat = await api("POST", "/api/chats/dm", { username: u.username });
        document.getElementById("search-input").value = "";
        switchDock("chats");
        await loadChats();
        openChat(chat.id);
    };
    const letter = (u.display_name && u.display_name[0]) ? u.display_name[0].toUpperCase() : "U";
    const isPrem = Boolean(u.is_premium) || (u.username || "").toLowerCase() === SUPER_ADMIN;
    item.innerHTML = `
        <div class="ava ${isPrem ? "prem-ring" : ""}">${u.avatar_url ? `<img src="${u.avatar_url}">` : letter}</div>
        <div class="chat-meta">
            <div class="chat-name"><span class="${getGradClass(u)}"></span>${renderBadgesHtml(u)}</div>
            <div class="chat-prev">@${u.username}</div>
        </div>
    `;
    item.querySelector(".chat-name span").textContent = u.display_name;
    return item;
}

function searchPeopleTab() {
    clearTimeout(peopleTimer);
    peopleTimer = setTimeout(async () => {
        const q = document.getElementById("people-search").value.trim().replace(/^@/, "");
        const box = document.getElementById("people-list");
        if (!q) { box.innerHTML = `<div class="empty-hint">Введите @юзернейм сверху, чтобы найти друзей или каналы</div>`; return; }
        try {
            const [users, channels] = await Promise.all([
                api("GET", "/api/users/search?q=" + encodeURIComponent(q)).catch(() => []),
                api("GET", "/api/channels/search?q=" + encodeURIComponent(q)).catch(() => [])
            ]);
            box.innerHTML = "";
            if (!users.length && !channels.length) { box.innerHTML = `<div class="empty-hint">Ничего не найдено</div>`; return; }
            channels.forEach(ch => box.appendChild(buildChannelRow(ch)));
            users.forEach(u => box.appendChild(buildUserRow(u)));
        } catch {}
    }, 250);
}
/* --- Открытие диалога, Закреплённые посты, Лента сообщений и Кружочки --- */
function canPostInChat(chat) {
    if (!chat) return false;
    const isChan = Boolean(chat.is_channel) || chat.type === "global";
    if (!isChan) return true;
    if (chat.type === "global") return me.username?.toLowerCase() === SUPER_ADMIN || me.role === "admin";
    return chat.member_role === "owner" || chat.member_role === "admin";
}

function canManageChat(chat) {
    if (!chat) return false;
    if (chat.type === "dm") return true;
    if (chat.type === "global") return me.username?.toLowerCase() === SUPER_ADMIN || me.role === "admin";
    return chat.member_role === "owner" || chat.member_role === "admin";
}

function updateChatComposerAccess() {
    const chat = chats.find(c => c.id === activeChatId);
    if (!chat) return;
    const isFrozen = me.status === "frozen" && me.username?.toLowerCase() !== SUPER_ADMIN;
    const allowedToPost = canPostInChat(chat);

    const roBar = document.getElementById("channel-readonly-bar");
    const comp = document.getElementById("composer");
    if (isFrozen) {
        if (roBar) roBar.style.display = "none";
        if (comp) comp.style.display = "none";
    } else if (!allowedToPost) {
        if (roBar) roBar.style.display = "block";
        if (comp) comp.style.display = "none";
    } else {
        if (roBar) roBar.style.display = "none";
        if (comp) comp.style.display = "block";
    }

    const pinBar = document.getElementById("pinned-bar");
    const pinText = document.getElementById("pinned-bar-text");
    const unpinBtn = document.getElementById("unpin-btn");
    if (pinBar && chat.pinned_message) {
        pinBar.style.display = "flex";
        pinBar.dataset.msgId = chat.pinned_message.id;
        if (pinText) {
            let cleanPin = chat.pinned_message.text || "";
            if (cleanPin.startsWith("[sticker]")) cleanPin = "🎭 Стикер";
            else if (cleanPin.startsWith("[voice]")) cleanPin = "🎙️ Голосовое сообщение";
            else if (cleanPin.startsWith("[round]")) cleanPin = "📹 Видеокружочек";
            pinText.textContent = cleanPin;
        }
        if (unpinBtn) unpinBtn.style.display = canManageChat(chat) ? "inline-block" : "none";
    } else if (pinBar) {
        pinBar.style.display = "none";
    }
}

async function pinMessageInChat(messageId) {
    if (!activeChatId) return;
    try {
        await api("POST", `/api/chats/${activeChatId}/pin`, { message_id: messageId });
        await loadChats();
    } catch (err) { alert(err.message); }
}

async function unpinCurrentChat() {
    if (!activeChatId) return;
    try {
        await api("POST", `/api/chats/${activeChatId}/pin`, { message_id: null });
        await loadChats();
    } catch (err) { alert(err.message); }
}

function scrollToPinnedMsg() {
    const pinBar = document.getElementById("pinned-bar");
    const targetId = Number(pinBar?.dataset.msgId);
    if (!targetId) return;
    const el = document.querySelector(`.msg-row[data-mid="${targetId}"]`);
    if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.style.transition = "background 0.4s";
        el.style.background = "rgba(56, 189, 248, 0.16)";
        setTimeout(() => { el.style.background = ""; }, 1200);
    }
}

async function openChat(chatId) {
    activeChatId = chatId;
    replyTo = null; editMsg = null; clearAttach(); cancelCtx();
    document.querySelector(".tg-shell").classList.add("in-chat");
    document.getElementById("empty-pane").style.display = "none";
    document.getElementById("conv-pane").style.display = "flex";
    renderChatList();
    renderHeader();
    updateChatComposerAccess();

    const chat = chats.find(c => c.id === chatId);
    peerLastReadId = chat?.peer?.last_read_message_id || chat?.peer_last_read_id || 0;

    messages = CacheStore.get("msgs_" + chatId, []);
    hasMore = false;
    renderMessages(true);

    try {
        const data = await api("GET", `/api/chats/${chatId}/messages?limit=50`);
        if (activeChatId !== chatId) return;
        messages = data.messages || [];
        hasMore = Boolean(data.has_more);
        if (data.peer_last_read_id) peerLastReadId = data.peer_last_read_id;
        CacheStore.saveChatMsgs(chatId, messages);
        renderMessages(true);
        if (messages.length) markRead(messages[messages.length - 1].id);
    } catch {}
}

function closeChat() {
    activeChatId = null;
    document.querySelector(".tg-shell").classList.remove("in-chat");
    document.getElementById("conv-pane").style.display = "none";
    document.getElementById("empty-pane").style.display = "flex";
    renderChatList();
}

function renderHeader() {
    const chat = chats.find(c => c.id === activeChatId);
    if (!chat) return;
    const isChan = Boolean(chat.is_channel) || chat.type === "global";
    const peerObj = chat.type === "dm" && chat.peer ? chat.peer : { verified: chat.type === "global" || chat.verified };
    const titleEl = document.getElementById("chat-title");
    titleEl.innerHTML = `<span class="${getGradClass(peerObj)}"></span>${renderBadgesHtml(peerObj)}`;
    titleEl.querySelector("span").textContent = (isChan ? "📢 " : "") + chat.title;

    const avaUrl = chat.type === "dm" && chat.peer ? chat.peer.avatar_url : chat.avatar_url;
    const avaEl = document.getElementById("chat-ava");
    setAva(avaEl, avaUrl, chat.title);
    const isPeerPrem = Boolean(peerObj?.is_premium) || (peerObj?.username || "").toLowerCase() === SUPER_ADMIN;
    avaEl.classList.toggle("prem-ring", isPeerPrem);

    const typers = Array.from(typingMap.get(chat.id)?.values() || []);
    const sub = document.getElementById("chat-sub");
    if (typers.length && !isChan) {
        sub.textContent = typers.join(", ") + " печатает...";
        sub.style.color = "var(--accent)";
    } else if (chat.type === "dm" && chat.peer) {
        const isOnline = !chat.peer.stealth && (onlineSet.has(chat.peer.id) || chat.peer.online);
        sub.textContent = formatLastSeen(chat.peer.last_seen_at, isOnline, chat.peer.stealth);
        sub.style.color = isOnline ? "var(--ok)" : "var(--subtext)";
    } else if (isChan) {
        sub.textContent = `${chat.member_count || 0} подписчиков`;
        sub.style.color = "var(--subtext)";
    } else {
        sub.textContent = `${chat.member_count || 0} участников • ${chat.online_count || 0} в сети`;
        sub.style.color = "var(--subtext)";
    }
}

async function loadOlder() {
    if (!activeChatId || !messages.length) return;
    const firstId = messages[0].id, sc = document.getElementById("msg-scroll"), prevH = sc.scrollHeight;
    const data = await api("GET", `/api/chats/${activeChatId}/messages?before=${firstId}&limit=50`);
    messages = [...(data.messages || []), ...messages];
    hasMore = Boolean(data.has_more);
    CacheStore.saveChatMsgs(activeChatId, data.messages || []);
    renderMessages(false);
    sc.scrollTop = sc.scrollHeight - prevH;
}

function buildVoicePlayerHtml(url) {
    const bars = Array.from({ length: 24 }, (_, i) => 25 + ((i * 37) % 70));
    const barsHtml = bars.map((h, i) => `<span class="vp-bar" data-idx="${i}" style="height:${h}%"></span>`).join("");
    return `
        <div class="voice-player" data-src="${url}">
            <button type="button" class="vp-play-btn" onclick="toggleVoicePlay(this)">▶</button>
            <div class="vp-track">
                <div class="vp-bars" onclick="seekVoiceBar(event, this)">${barsHtml}</div>
                <div class="vp-meta">
                    <span class="vp-time">0:00</span>
                    <span class="vp-label">Голосовое</span>
                </div>
            </div>
        </div>
    `;
}

function toggleRoundVideo(wrap) {
    const vid = wrap.querySelector("video");
    if (!vid) return;
    if (vid.paused) {
        vid.muted = false;
        vid.play().catch(() => {});
    } else {
        vid.pause();
    }
}

function renderMessages(scrollBottom = false) {
    const list = document.getElementById("msg-list"), sc = document.getElementById("msg-scroll");
    const wasBottom = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 100;
    document.getElementById("load-more-btn").style.display = hasMore ? "block" : "none";
    list.innerHTML = "";

    const chat = chats.find(c => c.id === activeChatId);
    const isChan = Boolean(chat?.is_channel) || chat?.type === "global";
    const isGroup = chat && chat.type !== "dm" && !isChan;
    const availReacts = hasPremium() ? [...BASE_REACTIONS, ...PREM_REACTIONS] : BASE_REACTIONS;
    const managerAllowed = canManageChat(chat);

    messages.forEach(m => {
        const isOut = !isChan && m.sender.id === me.id;
        const row = document.createElement("div");
        row.className = "msg-row " + (isOut ? "out" : "in");
        row.dataset.mid = m.id;

        const bubble = document.createElement("div");
        bubble.className = "bubble" + (m.deleted ? " deleted" : "");

        if (isChan && !m.deleted) {
            const auth = document.createElement("div");
            auth.className = "b-author";
            auth.innerHTML = `<span class="${getGradClass(chat)}"></span>${renderBadgesHtml({ verified: chat.type === "global" || chat.verified })}`;
            auth.querySelector("span").textContent = chat.title;
            bubble.appendChild(auth);
        } else if (!isOut && isGroup && !m.deleted) {
            const auth = document.createElement("div");
            auth.className = "b-author";
            auth.innerHTML = `<span class="${getGradClass(m.sender)}"></span>${renderBadgesHtml(m.sender)}`;
            auth.querySelector("span").textContent = m.sender.display_name;
            bubble.appendChild(auth);
        }

        if (m.reply_to && !m.deleted) {
            const rep = document.createElement("div");
            rep.className = "b-reply";
            rep.innerHTML = `<b>${m.reply_to.sender_display}</b><div>${m.reply_to.deleted ? "Удалено" : (m.reply_to.text || "📷 Фото")}</div>`;
            bubble.appendChild(rep);
        }

        if (m.deleted) {
            bubble.appendChild(document.createTextNode("Сообщение удалено"));
        } else {
            if (m.image_url) {
                const img = document.createElement("img");
                img.className = "b-img"; img.src = m.image_url;
                img.onclick = () => openLightbox(m.image_url);
                bubble.appendChild(img);
            }
            if (m.text) {
                const txt = document.createElement("div");
                if (m.text.startsWith("[sticker]")) {
                    const url = m.text.slice(9).trim();
                    bubble.classList.add("is-sticker");
                    txt.innerHTML = `<img class="msg-sticker-img" src="${url}" onclick="openLightbox('${url}')">`;
                } else if (m.text.startsWith("[voice]")) {
                    txt.innerHTML = buildVoicePlayerHtml(m.text.slice(7).trim());
                } else if (m.text.startsWith("[round]")) {
                    const url = m.text.slice(7).trim();
                    bubble.classList.add("is-round");
                    txt.innerHTML = `
                        <div class="round-video-wrap" onclick="toggleRoundVideo(this)">
                            <video src="${url}" playsinline loop muted autoplay></video>
                            <span class="round-badge">📹 Нажми для звука</span>
                        </div>
                    `;
                } else {
                    txt.textContent = m.text;
                }
                bubble.appendChild(txt);
            }
        }

        const meta = document.createElement("div");
        meta.className = "b-meta";
        const timeStr = new Date(m.created_at).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
        let checks = "";
        if (isOut && !m.deleted) checks = m._pending ? " 🕒" : (peerLastReadId >= m.id ? ` <span class="read-tick">✓✓</span>` : " ✓");
        meta.innerHTML = `${m.edited_at && !m.deleted ? "ред. " : ""}${timeStr}${checks}`;
        bubble.appendChild(meta);

        if (m._reactions && Object.keys(m._reactions).length && !m.deleted) {
            const rRow = document.createElement("div");
            rRow.className = "react-row";
            for (const [em, cnt] of Object.entries(m._reactions)) {
                const pill = document.createElement("span");
                pill.className = "react-pill" + (m._my_reaction === em ? " active" : "");
                pill.textContent = `${em} ${cnt}`;
                pill.onclick = () => sendReaction(m.id, em);
                rRow.appendChild(pill);
            }
            bubble.appendChild(rRow);
        }

        row.appendChild(bubble);

        if (!m.deleted && !m._pending) {
            const acts = document.createElement("div");
            acts.className = "msg-actions";
            availReacts.forEach(em => {
                const rb = document.createElement("button"); rb.textContent = em;
                rb.onclick = () => sendReaction(m.id, em);
                acts.appendChild(rb);
            });
            if (!isChan) {
                const repBtn = document.createElement("button"); repBtn.textContent = "Ответить"; repBtn.onclick = () => startReply(m);
                acts.appendChild(repBtn);
            }
            if (managerAllowed) {
                const pinBtn = document.createElement("button"); pinBtn.textContent = "📌 Закрепить"; pinBtn.onclick = () => pinMessageInChat(m.id);
                acts.appendChild(pinBtn);
            }
            if (m.sender.id === me.id && m.text && !m.text.startsWith("[")) {
                const edBtn = document.createElement("button"); edBtn.textContent = "Изм."; edBtn.onclick = () => startEdit(m);
                acts.appendChild(edBtn);
            }
            if (m.sender.id === me.id || me.role === "admin" || managerAllowed) {
                const delBtn = document.createElement("button"); delBtn.textContent = "Удалить"; delBtn.onclick = () => deleteMsg(m.id);
                acts.appendChild(delBtn);
            }
            row.appendChild(acts);
        }
        list.appendChild(row);
    });

    if (scrollBottom || wasBottom) sc.scrollTop = sc.scrollHeight;
}
async function sendReaction(msgId, emoji) {
    const m = messages.find(x => x.id === msgId);
    if (!m) return;
    m._reactions = m._reactions || {};
    const prev = m._my_reaction;
    if (prev === emoji) {
        m._reactions[emoji] = Math.max(0, (m._reactions[emoji] || 1) - 1);
        if (m._reactions[emoji] === 0) delete m._reactions[emoji];
        m._my_reaction = null;
    } else {
        if (prev && m._reactions[prev]) {
            m._reactions[prev] = Math.max(0, m._reactions[prev] - 1);
            if (m._reactions[prev] === 0) delete m._reactions[prev];
        }
        m._reactions[emoji] = (m._reactions[emoji] || 0) + 1;
        m._my_reaction = emoji;
    }
    renderMessages(false);
    try {
        const res = await api("POST", `/api/messages/${msgId}/react`, { emoji });
        if (res?.reactions) { m._reactions = res.reactions; m._my_reaction = res.my_reaction || null; renderMessages(false); }
    } catch (err) { alert(err.message); }
}

function initEmojiPicker() {
    const pop = document.getElementById("emoji-pop");
    if (!pop) return;
    pop.innerHTML = QUICK_EMOJIS.map(em => `<button type="button" class="emoji-btn" onclick="insertEmoji('${em}')">${em}</button>`).join("");
}

function toggleEmojiPicker() {
    const pop = document.getElementById("emoji-pop"), stPop = document.getElementById("sticker-pop");
    if (stPop) stPop.style.display = "none";
    if (pop) pop.style.display = pop.style.display === "none" ? "grid" : "none";
}

function insertEmoji(em) {
    const inp = document.getElementById("msg-inp");
    inp.value += em; inp.focus();
}

async function toggleStickerPicker() {
    const pop = document.getElementById("sticker-pop"), emoPop = document.getElementById("emoji-pop");
    if (emoPop) emoPop.style.display = "none";
    if (!pop) return;
    if (pop.style.display === "block") { pop.style.display = "none"; return; }

    pop.style.display = "block";
    if (!hasPremium()) {
        pop.innerHTML = `
            <div style="text-align:center;padding:12px">
                <div style="font-size:13.5px;font-weight:700;color:#fde68a;margin-bottom:6px">👑 Личный стикерпак доступен в iChat Premium</div>
                <div style="font-size:12px;color:var(--subtext);margin-bottom:10px">Загружайте стикеры из Telegram (.webp, .png, .gif) и отправляйте их без рамки!</div>
                <button type="button" class="btn-accent small" onclick="document.getElementById('sticker-pop').style.display='none';openPremiumModal()">Открыть iChat Premium</button>
            </div>
        `;
        return;
    }
    pop.innerHTML = `<div class="empty-hint" style="padding:10px">Загрузка стикеров...</div>`;
    try { myStickers = await api("GET", "/api/stickers"); renderStickerGrid(); }
    catch { pop.innerHTML = `<div class="empty-hint">Не удалось загрузить стикеры</div>`; }
}

function renderStickerGrid() {
    const pop = document.getElementById("sticker-pop");
    if (!pop) return;
    const itemsHtml = myStickers.map(s => `<div class="sticker-thumb" onclick="sendStickerMsg('${s.image_url}')"><img src="${s.image_url}" alt=""></div>`).join("");
    pop.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center">
            <span style="font-size:12px;font-weight:700;color:var(--accent)">Мои стикеры (${myStickers.length})</span>
            <label class="btn-ghost" style="cursor:pointer;font-size:11.5px;padding:4px 10px">
                + Добавить стикер
                <input type="file" accept="image/*" style="display:none" onchange="uploadNewSticker(event)">
            </label>
        </div>
        <div class="sticker-grid">
            ${itemsHtml || `<div style="grid-column:1/-1;font-size:12px;color:var(--subtext);text-align:center;padding:12px">Нажмите «+ Добавить стикер», чтобы загрузить картинку или стикер из Telegram</div>`}
        </div>
    `;
}

async function uploadNewSticker(e) {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    try {
        const fd = new FormData(); fd.append("file", file);
        const st = await api("POST", "/api/stickers", fd, true);
        myStickers.unshift(st); renderStickerGrid();
    } catch (err) { alert(err.message); }
}

async function sendStickerMsg(url) {
    if (!activeChatId) return;
    document.getElementById("sticker-pop").style.display = "none";
    try {
        const realMsg = await api("POST", `/api/chats/${activeChatId}/messages`, { text: "[sticker]" + url, image_url: "", reply_to_id: null });
        messages.push(realMsg); CacheStore.saveChatMsgs(activeChatId, [realMsg]);
        renderMessages(true); loadChats();
    } catch (err) { alert(err.message); }
}
/* --- Отправка сообщений, Запись голосовых и Видеокружочков --- */
function startReply(m) {
    editMsg = null; replyTo = m;
    document.getElementById("ctx-bar").style.display = "flex";
    document.getElementById("ctx-text").textContent = "Ответ для " + m.sender.display_name + ": " + (m.text || "📷 Фото");
    document.getElementById("msg-inp").focus();
}

function startEdit(m) {
    replyTo = null; editMsg = m;
    document.getElementById("ctx-bar").style.display = "flex";
    document.getElementById("ctx-text").textContent = "Редактирование: " + m.text;
    const inp = document.getElementById("msg-inp"); inp.value = m.text; inp.focus();
}

function cancelCtx() { replyTo = null; editMsg = null; document.getElementById("ctx-bar").style.display = "none"; }

function onFileSelect(e) {
    const f = e.target.files?.[0]; if (!f) return;
    attachFile = f;
    document.getElementById("attach-bar").style.display = "flex";
    document.getElementById("attach-name").textContent = "📎 " + f.name;
}

function handlePasteImage(e) {
    if (!activeChatId) return;
    const items = e.clipboardData?.items || [];
    for (const it of items) {
        if (it.type.startsWith("image/")) {
            attachFile = it.getAsFile();
            document.getElementById("attach-bar").style.display = "flex";
            document.getElementById("attach-name").textContent = "📎 Скриншот из буфера";
            break;
        }
    }
}

function clearAttach() {
    attachFile = null;
    const inp = document.getElementById("file-inp"); if (inp) inp.value = "";
    document.getElementById("attach-bar").style.display = "none";
}

async function sendMessage(e) {
    e.preventDefault();
    if (!activeChatId) return;
    document.getElementById("emoji-pop").style.display = "none";
    document.getElementById("sticker-pop").style.display = "none";

    const inp = document.getElementById("msg-inp");
    const text = inp.value.trim();
    if (!text && !attachFile) return;

    if (editMsg) {
        if (!text) return;
        const targetId = editMsg.id; cancelCtx(); inp.value = "";
        try {
            const updated = await api("PATCH", `/api/messages/${targetId}`, { text });
            const idx = messages.findIndex(x => x.id === updated.id);
            if (idx !== -1) messages[idx] = updated;
            CacheStore.saveChatMsgs(activeChatId, [updated]); renderMessages(false);
        } catch (err) { alert(err.message); }
        return;
    }

    const fileToUpload = attachFile, replyObj = replyTo, chatId = activeChatId;
    inp.value = ""; clearAttach(); cancelCtx();

    const tempId = "tmp_" + Date.now();
    const optimistic = {
        id: tempId, chat_id: chatId,
        sender: { id: me.id, username: me.username, display_name: me.display_name, avatar_url: me.avatar_url, verified: isUserVerified(me), is_premium: hasPremium(), name_color: me.name_color, status_emoji: me.status_emoji },
        text, image_url: fileToUpload ? URL.createObjectURL(fileToUpload) : "",
        reply_to: replyObj ? { id: replyObj.id, text: replyObj.text, sender_display: replyObj.sender.display_name, deleted: false } : null,
        created_at: new Date().toISOString(), edited_at: null, deleted: false, _pending: true
    };
    messages.push(optimistic); renderMessages(true);

    try {
        let image_url = "";
        if (fileToUpload) {
            const fd = new FormData(); fd.append("file", fileToUpload);
            const up = await api("POST", "/api/upload/image", fd, true);
            image_url = up.url;
        }
        const realMsg = await api("POST", `/api/chats/${chatId}/messages`, { text, image_url, reply_to_id: replyObj ? replyObj.id : null });
        const idx = messages.findIndex(x => x.id === tempId);
        if (idx !== -1) messages[idx] = realMsg;
        CacheStore.saveChatMsgs(chatId, [realMsg]); renderMessages(true); loadChats();
    } catch (err) {
        messages = messages.filter(x => x.id !== tempId); renderMessages(false); alert(err.message);
    }
}

async function deleteMsg(id) {
    if (!confirm("Удалить сообщение?")) return;
    try { await api("DELETE", `/api/messages/${id}`); } catch (err) { alert(err.message); }
}

async function markRead(messageId) {
    if (!activeChatId) return;
    try { await api("POST", `/api/chats/${activeChatId}/read`, { message_id: messageId }); loadChats(); } catch {}
}

function sendTypingEvent() {
    if (hasPremium() && me?.stealth_mode) return;
    if (!activeChatId || !ws || ws.readyState !== 1) return;
    const now = Date.now();
    if (now - lastTypingSent < 2500) return;
    lastTypingSent = now;
    ws.send(JSON.stringify({ type: "typing", chat_id: activeChatId }));
}
/* --- Голосовые сообщения (Запись и Плеер) --- */
let mediaRec = null, voiceChunks = [], voiceTimerInt = null, voiceSeconds = 0, voiceCancelled = false;

function formatVoiceSec(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

async function toggleVoiceRecord() {
    if (!activeChatId) return;
    if (mediaRec && mediaRec.state === "recording") { voiceCancelled = false; mediaRec.stop(); return; }
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        voiceChunks = []; voiceSeconds = 0; voiceCancelled = false;
        const mime = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : (MediaRecorder.isTypeSupported("audio/mp4") ? "audio/mp4" : "");
        mediaRec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);

        mediaRec.ondataavailable = e => { if (e.data && e.data.size > 0) voiceChunks.push(e.data); };
        mediaRec.onstop = async () => {
            clearInterval(voiceTimerInt);
            stream.getTracks().forEach(t => t.stop());
            document.getElementById("voice-rec-bar").style.display = "none";
            document.getElementById("composer-row").style.display = "flex";
            if (voiceCancelled || !voiceChunks.length) return;
            const blob = new Blob(voiceChunks, { type: mediaRec.mimeType || "audio/webm" });
            const ext = (mediaRec.mimeType || "").includes("mp4") ? "m4a" : "webm";
            const file = new File([blob], `voice_${Date.now()}.${ext}`, { type: blob.type });
            try {
                const fd = new FormData(); fd.append("file", file);
                const up = await api("POST", "/api/upload/voice", fd, true);
                const realMsg = await api("POST", `/api/chats/${activeChatId}/messages`, { text: "[voice]" + up.url, image_url: "", reply_to_id: replyTo ? replyTo.id : null });
                cancelCtx(); messages.push(realMsg); CacheStore.saveChatMsgs(activeChatId, [realMsg]); renderMessages(true); loadChats();
            } catch (err) { alert("Ошибка отправки ГС: " + err.message); }
        };

        mediaRec.start();
        document.getElementById("composer-row").style.display = "none";
        document.getElementById("voice-rec-bar").style.display = "flex";
        const maxSec = hasPremium() ? 300 : 60;
        const timerEl = document.getElementById("voice-rec-timer");
        timerEl.textContent = "0:00";
        voiceTimerInt = setInterval(() => {
            voiceSeconds++;
            timerEl.textContent = formatVoiceSec(voiceSeconds);
            if (voiceSeconds >= maxSec && mediaRec?.state === "recording") mediaRec.stop();
        }, 1000);
    } catch { alert("Не удалось получить доступ к микрофону"); }
}

function cancelVoiceRecord() {
    voiceCancelled = true;
    if (mediaRec && mediaRec.state === "recording") mediaRec.stop();
}

let activeAudio = null, activePlayBtn = null;

function toggleVoicePlay(btn) {
    const player = btn.closest(".voice-player"), src = player?.dataset.src;
    if (!src) return;
    if (activeAudio && activePlayBtn === btn) {
        if (activeAudio.paused) { activeAudio.play(); btn.textContent = "⏸"; }
        else { activeAudio.pause(); btn.textContent = "▶"; }
        return;
    }
    if (activeAudio) { activeAudio.pause(); if (activePlayBtn) activePlayBtn.textContent = "▶"; }
    const audio = new Audio(src);
    activeAudio = audio; activePlayBtn = btn; btn.textContent = "⏸";
    const timeEl = player.querySelector(".vp-time"), bars = player.querySelectorAll(".vp-bar");
    audio.ontimeupdate = () => {
        if (!audio.duration || isNaN(audio.duration)) return;
        const activeCount = Math.floor((audio.currentTime / audio.duration) * bars.length);
        bars.forEach((b, i) => b.classList.toggle("played", i <= activeCount));
        timeEl.textContent = `${formatVoiceSec(audio.currentTime)} / ${formatVoiceSec(audio.duration)}`;
    };
    audio.onended = () => { btn.textContent = "▶"; bars.forEach(b => b.classList.remove("played")); timeEl.textContent = formatVoiceSec(audio.duration); activeAudio = null; activePlayBtn = null; };
    audio.play().catch(() => { btn.textContent = "▶"; });
}

function seekVoiceBar(e, barsEl) {
    const player = barsEl.closest(".voice-player"), btn = player?.querySelector(".vp-play-btn");
    if (!activeAudio || activePlayBtn !== btn || !activeAudio.duration) return;
    const rect = barsEl.getBoundingClientRect();
    activeAudio.currentTime = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * activeAudio.duration;
}

/* --- Видеокружочки (Запись с камеры) --- */
let roundRec = null, roundChunks = [], roundStream = null, roundTimerInt = null, roundSec = 0, roundCancelled = false;

async function startRoundRecord() {
    if (!activeChatId) return;
    try {
        roundStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: 360, height: 360 }, audio: true });
        const overlay = document.getElementById("round-rec-overlay");
        const vid = document.getElementById("round-preview-vid");
        vid.srcObject = roundStream;
        overlay.style.display = "flex";
        roundChunks = []; roundSec = 0; roundCancelled = false;
        const timerEl = document.getElementById("round-rec-timer");
        timerEl.textContent = "0:00";

        const mime = MediaRecorder.isTypeSupported("video/webm") ? "video/webm" : (MediaRecorder.isTypeSupported("video/mp4") ? "video/mp4" : "");
        roundRec = mime ? new MediaRecorder(roundStream, { mimeType: mime }) : new MediaRecorder(roundStream);
        roundRec.ondataavailable = e => { if (e.data && e.data.size > 0) roundChunks.push(e.data); };
        roundRec.onstop = async () => {
            clearInterval(roundTimerInt);
            overlay.style.display = "none";
            if (roundStream) { roundStream.getTracks().forEach(t => t.stop()); roundStream = null; }
            if (roundCancelled || !roundChunks.length) return;
            const blob = new Blob(roundChunks, { type: roundRec.mimeType || "video/webm" });
            const ext = (roundRec.mimeType || "").includes("mp4") ? "mp4" : "webm";
            const file = new File([blob], `round_${Date.now()}.${ext}`, { type: blob.type });
            try {
                const fd = new FormData(); fd.append("file", file);
                const up = await api("POST", "/api/upload/round", fd, true);
                const realMsg = await api("POST", `/api/chats/${activeChatId}/messages`, { text: "[round]" + up.url, image_url: "", reply_to_id: null });
                messages.push(realMsg); CacheStore.saveChatMsgs(activeChatId, [realMsg]); renderMessages(true); loadChats();
            } catch (err) { alert("Ошибка отправки кружочка: " + err.message); }
        };

        roundRec.start();
        roundTimerInt = setInterval(() => {
            roundSec++;
            timerEl.textContent = formatVoiceSec(roundSec);
            if (roundSec >= 60 && roundRec?.state === "recording") roundRec.stop();
        }, 1000);
    } catch { alert("Не удалось включить камеру или микрофон для записи кружочка"); }
}

function stopRoundRecord(cancel = false) {
    roundCancelled = cancel;
    if (roundRec && roundRec.state === "recording") roundRec.stop();
}
/* --- Модальные окна, Каналы/Группы (как в ТГ) и Подарки --- */
function showModalBox(title, maxW = "440px") {
    const bg = document.getElementById("modal-bg");
    bg.querySelector(".modal-card").style.maxWidth = maxW;
    document.getElementById("modal-title").textContent = title;
    bg.style.display = "flex";
}
function closeModal() { document.getElementById("modal-bg").style.display = "none"; }
function openLightbox(url) { document.getElementById("lightbox-img").src = url; document.getElementById("lightbox").style.display = "flex"; }

let createChatIsChannel = false;

function setCreateChatType(isChannel) {
    createChatIsChannel = isChannel;
    document.getElementById("cr-tab-grp")?.classList.toggle("active", !isChannel);
    document.getElementById("cr-tab-chn")?.classList.toggle("active", isChannel);
    const titleInp = document.getElementById("grp-title");
    if (titleInp) titleInp.placeholder = isChannel ? "Название канала" : "Название группы";
    const usersInp = document.getElementById("grp-users");
    if (usersInp) usersInp.style.display = isChannel ? "none" : "block";
}

function openGroupModal() {
    createChatIsChannel = false;
    showModalBox("Создать группу или канал", "440px");
    document.getElementById("modal-body").innerHTML = `
        <div class="seg-tabs">
            <button id="cr-tab-grp" class="active" onclick="setCreateChatType(false)">👥 Группа</button>
            <button id="cr-tab-chn" onclick="setCreateChatType(true)">📢 Канал</button>
        </div>
        <input id="grp-title" type="text" placeholder="Название группы" maxlength="60">
        <input id="grp-desc" type="text" placeholder="Описание (необязательно)" maxlength="250">
        <input id="grp-username" type="text" placeholder="@публичная_ссылка (необязательно)" maxlength="40">
        <input id="grp-users" type="text" placeholder="@участники через запятую">
        <button class="btn-accent" onclick="createGroupOrChannel()">Создать</button>
    `;
}

async function createGroupOrChannel() {
    const title = document.getElementById("grp-title").value.trim();
    const description = document.getElementById("grp-desc").value.trim();
    const username = document.getElementById("grp-username").value.trim();
    const usernames = document.getElementById("grp-users").value.split(",").map(s => s.trim()).filter(Boolean);
    if (!title) return;
    try {
        const chat = await api("POST", "/api/chats/group", {
            title, description, username, is_channel: createChatIsChannel, usernames: createChatIsChannel ? new Array() : usernames
        });
        closeModal(); await loadChats(); openChat(chat.id);
    } catch (err) { alert(err.message); }
}

async function saveChatMeta(chatId) {
    const title = document.getElementById("edit-chat-title-inp")?.value.trim();
    const description = document.getElementById("edit-chat-desc-inp")?.value.trim() || "";
    if (!title) return;
    try { await api("PATCH", `/api/chats/${chatId}`, { title, description }); await loadChats(); openChatInfo(); }
    catch (err) { alert(err.message); }
}

async function uploadChatAvatarFile(e, chatId) {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    try {
        const fd = new FormData(); fd.append("file", file);
        await api("POST", `/api/chats/${chatId}/avatar`, fd, true);
        await loadChats(); openChatInfo();
    } catch (err) { alert(err.message); }
}

async function toggleGroupMemberRole(chatId, memberId, newRole) {
    try {
        await api("POST", `/api/chats/${chatId}/members/${memberId}/role`, { role: newRole });
        openChatInfo();
    } catch (err) { alert(err.message); }
}

async function kickGroupMember(chatId, memberId) {
    if (!confirm("Исключить участника из чата?")) return;
    try {
        await api("DELETE", `/api/chats/${chatId}/members/${memberId}`);
        await loadChats(); openChatInfo();
    } catch (err) { alert(err.message); }
}

async function addGroupMembersPrompt(chatId) {
    const raw = prompt("Введите @username пользователей через запятую:");
    if (!raw || !raw.trim()) return;
    const usernames = raw.split(",").map(s => s.trim()).filter(Boolean);
    try {
        const res = await api("POST", `/api/chats/${chatId}/members`, { usernames });
        alert(`Добавлено: ${res.added}`);
        await loadChats(); openChatInfo();
    } catch (err) { alert(err.message); }
}

async function openDmFromInfo(username) {
    if (!username || username.toLowerCase() === me.username?.toLowerCase()) return;
    try {
        const chat = await api("POST", "/api/chats/dm", { username });
        closeModal(); switchDock("chats"); await loadChats(); openChat(chat.id);
    } catch (err) { alert(err.message); }
}
async function openChatInfo() {
    const chat = chats.find(c => c.id === activeChatId);
    if (!chat) return;
    const isDm = chat.type === "dm", isChan = Boolean(chat.is_channel) || chat.type === "global";
    showModalBox(isDm ? "Профиль пользователя" : (isChan ? "Информация о канале" : "Информация о группе"), "470px");
    const body = document.getElementById("modal-body");
    body.innerHTML = `<div class="empty-hint">Загрузка...</div>`;
    try {
        const full = await api("GET", `/api/chats/${chat.id}`);
        const canEdit = canManageChat(full);
        const isOwner = full.member_role === "owner";
        const avaUrl = isDm && full.peer ? full.peer.avatar_url : full.avatar_url;
        const letter = full.title ? full.title.charAt(0).toUpperCase() : "#";
        const peerObj = isDm && full.peer ? full.peer : { verified: full.type === "global" || full.verified };
        const subText = isDm && full.peer
            ? `@${full.peer.username} • ${formatLastSeen(full.peer.last_seen_at, full.peer.online, full.peer.stealth)}`
            : `${full.chat_username ? "@" + full.chat_username + " • " : ""}${full.member_count || 0} ${isChan ? "подписчиков" : "участников"}`;

        let peerGiftsHtml = "";
        if (isDm && full.peer) {
            try {
                const gifts = await api("GET", `/api/users/${full.peer.id}/gifts`);
                peerGiftsHtml = `
                    <div style="margin-top:8px">
                        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                            <span style="font-size:12px;font-weight:700;color:var(--accent)">ПОДАРКИ (${gifts.length})</span>
                            <button type="button" class="btn-accent small" onclick="openSendGiftModal(${full.peer.id}, '${full.peer.display_name.replace(/'/g, "")}')">🎁 Подарить</button>
                        </div>
                        ${gifts.length ? `<div class="gifts-grid">${gifts.slice(0, 8).map(g => `<div class="gift-card" title="От: ${g.from_display}"><span class="g-em">${g.gift_emoji}</span><span class="g-nm">${g.gift_name}</span></div>`).join("")}</div>` : `<div style="font-size:12px;color:var(--subtext)">Пока нет подарков — станьте первым!</div>`}
                    </div>
                `;
            } catch {}
        }

        const heroHtml = `
            <div style="text-align:center;padding:8px 0 12px;border-bottom:1px solid var(--border)">
                <label style="cursor:${!isDm && canEdit ? "pointer" : "default"};display:inline-block" title="${!isDm && canEdit ? "Сменить аватарку" : ""}">
                    <div class="ava big" style="margin:0 auto 10px">${avaUrl ? `<img src="${avaUrl}">` : letter}</div>
                    ${!isDm && canEdit ? `<input type="file" accept="image/*" style="display:none" onchange="uploadChatAvatarFile(event, ${full.id})">` : ""}
                </label>
                <div style="font-size:18px;font-weight:800"><span class="${getGradClass(peerObj)}">${full.title}</span>${renderBadgesHtml(peerObj)}</div>
                <div style="font-size:13px;color:var(--subtext);margin-top:3px">${subText}</div>
                ${full.description ? `<div style="font-size:13px;color:var(--text);margin-top:8px;padding:8px 12px;border-radius:12px;background:var(--surface)">${full.description}</div>` : ""}
            </div>
        `;

        const editHtml = (!isDm && canEdit) ? `
            <div class="admin-card" style="margin-top:4px">
                <div class="card-label">Управление ${isChan ? "каналом" : "группой"}</div>
                <input id="edit-chat-title-inp" type="text" value="${full.title.replace(/"/g, "&quot;")}" placeholder="Название" maxlength="60">
                <input id="edit-chat-desc-inp" type="text" value="${(full.description || "").replace(/"/g, "&quot;")}" placeholder="Описание" maxlength="250">
                <div style="display:flex;gap:8px;flex-wrap:wrap">
                    <button type="button" class="btn-accent small" onclick="saveChatMeta(${full.id})">Сохранить</button>
                    ${full.type === "group" ? `<button type="button" class="btn-ghost" onclick="addGroupMembersPrompt(${full.id})">+ Добавить участников</button>` : ""}
                </div>
            </div>
        ` : "";

        const membersList = full.members || new Array();
        const membersHtml = !isDm ? `
            <div style="font-size:12px;font-weight:700;color:var(--accent);margin-top:6px">${isChan ? "ПОДПИСЧИКИ И АДМИНЫ" : "УЧАСТНИКИ"} (${membersList.length})</div>
            <div style="display:flex;flex-direction:column;gap:6px">
                ${membersList.map(m => {
                    const mLetter = m.display_name ? m.display_name.charAt(0).toUpperCase() : "U";
                    const isMCreator = m.username?.toLowerCase() === SUPER_ADMIN || m.role === "owner";
                    const isMAdmin = m.role === "admin";
                    const roleTag = isMCreator ? `<span style="color:var(--gold);font-size:11px;font-weight:700">владелец</span>` : (isMAdmin ? `<span style="color:var(--accent);font-size:11px;font-weight:700">админ</span>` : "");
                    const ownerControls = (full.type === "group" && isOwner && m.id !== me.id) ? `<div style="display:flex;gap:4px;margin-top:4px" onclick="event.stopPropagation()"><button type="button" class="btn-ghost" style="padding:2px 7px;font-size:11px" onclick="toggleGroupMemberRole(${full.id}, ${m.id}, '${isMAdmin ? "member" : "admin"}')">${isMAdmin ? "Снять админа" : "Назначить админом"}</button><button type="button" class="btn-ghost" style="padding:2px 7px;font-size:11px;color:var(--danger)" onclick="kickGroupMember(${full.id}, ${m.id})">Исключить</button></div>` : "";
                    return `<div class="chat-item" style="padding:8px 10px;border-radius:12px;background:var(--surface)" onclick="openDmFromInfo('${m.username}')"><div class="ava" style="width:38px;height:38px;font-size:15px">${m.avatar_url ? `<img src="${m.avatar_url}">` : mLetter}</div><div class="chat-meta"><div class="chat-top"><span class="chat-name" style="font-size:14px"><span class="${getGradClass(m)}">${m.display_name}</span>${renderBadgesHtml(m)}</span>${roleTag}</div><div class="chat-top" style="margin-top:1px"><span class="chat-prev" style="font-size:12px;margin:0">@${m.username}</span><span style="color:${m.online ? "var(--ok)" : "var(--subtext)"};font-size:11.5px">${m.online ? "в сети" : "офлайн"}</span></div>${ownerControls}</div></div>`;
                }).join("")}
            </div>
        ` : "";

        const leaveBtn = full.type === "group" ? `<button type="button" class="btn-danger-full" onclick="leaveCurrentGroup()">${isChan ? "Отписаться от канала" : "Покинуть группу"}</button>` : "";
        body.innerHTML = heroHtml + peerGiftsHtml + editHtml + membersHtml + leaveBtn;
    } catch { body.innerHTML = `<div class="empty-hint">Не удалось загрузить информацию</div>`; }
}

async function leaveCurrentGroup() {
    if (!activeChatId || !confirm("Выйти из чата / канала?")) return;
    await api("DELETE", `/api/chats/${activeChatId}/members/me`);
    closeModal(); closeChat(); loadChats();
}
/* --- Админ-панель (@ichat) --- */
function openAdminModal() {
    showModalBox("🛡️ Центр управления (Админ-панель)", "680px");
    const isSuper = me?.username?.toLowerCase() === SUPER_ADMIN;
    document.getElementById("modal-body").innerHTML = `
        <div class="seg-tabs">
            <button id="adm-t-users" class="active" onclick="switchAdmTab('users')">Пользователи</button>
            <button id="adm-t-ips" onclick="switchAdmTab('ips')">Баны по IP</button>
            ${isSuper ? `<button id="adm-t-promos" onclick="switchAdmTab('promos')">Промокоды</button>` : ""}
        </div>
        <div id="admin-content"></div>
    `;
    renderAdminUsers();
}

function switchAdmTab(t) {
    document.querySelectorAll("#modal-body .seg-tabs button").forEach(b => b.classList.remove("active"));
    document.getElementById("adm-t-" + t)?.classList.add("active");
    if (t === "users") renderAdminUsers();
    else if (t === "ips") renderAdminIps();
    else if (t === "promos") renderAdminPromos();
}

async function renderAdminUsers() {
    const box = document.getElementById("admin-content");
    try {
        const users = await api("GET", "/api/admin/users?q=" + encodeURIComponent(adminQuery));
        const isSuperViewer = me.username?.toLowerCase() === SUPER_ADMIN;
        box.innerHTML = `
            <div class="admin-stats">
                <div class="admin-card"><b>${users.length}</b><span>Аккаунтов</span></div>
                <div class="admin-card"><b>${users.filter(u => u.online).length}</b><span>В сети</span></div>
                <div class="admin-card"><b>${users.filter(u => u.is_premium).length}</b><span>Premium</span></div>
            </div>
            <input type="text" placeholder="Поиск по нику..." value="${adminQuery}" oninput="adminQuery=this.value;clearTimeout(admSearchTimer);admSearchTimer=setTimeout(renderAdminUsers,300)">
            ${users.map(u => {
                const isTargetSuper = u.username?.toLowerCase() === SUPER_ADMIN;
                return `
                    <div class="admin-card">
                        <div class="chat-top">
                            <span><b>${u.display_name}</b> (@${u.username}) ${renderBadgesHtml(u)}</span>
                            <span>${u.online ? "🟢" : "⚪"} ${u.status}</span>
                        </div>
                        <div class="admin-btns">
                            ${u.id !== me.id && !isTargetSuper ? `
                                ${isSuperViewer ? `
                                    <button class="btn-ghost" style="color:#fbbf24" onclick="admSetPremium(${u.id}, ${u.is_premium ? 0 : 30})">${u.is_premium ? "👑 Снять Premium" : "👑 Выдать Premium (30д)"}</button>
                                    <button class="btn-ghost" onclick="admSetVerify(${u.id}, ${!u.verified})">${u.verified ? "✖ Снять галочку" : "☑️ Выдать галочку"}</button>
                                ` : ""}
                                <button class="btn-ghost" onclick="admSetStatus(${u.id}, '${u.status === "frozen" ? "active" : "frozen"}')">${u.status === "frozen" ? "Разморозить" : "Заморозить"}</button>
                                <button class="btn-ghost" onclick="admSetStatus(${u.id}, '${u.status === "banned" ? "active" : "banned"}')">${u.status === "banned" ? "Разбанить" : "Бан"}</button>
                                ${isSuperViewer ? `<button class="btn-ghost" onclick="admSetRole(${u.id}, '${u.role === "admin" ? "user" : "admin"}')">${u.role === "admin" ? "Снять админа" : "Сделать админом"}</button>` : ""}
                            ` : `${isTargetSuper ? "Главный администратор" : "Это вы"}`}
                        </div>
                    </div>
                `;
            }).join("")}
        `;
    } catch (err) { box.innerHTML = `<div class="err-msg">${err.message}</div>`; }
}

async function admSetStatus(id, status) { await api("POST", `/api/admin/users/${id}/status`, { status }); renderAdminUsers(); }
async function admSetRole(id, role) { await api("POST", `/api/admin/users/${id}/role`, { role }); renderAdminUsers(); }
async function admSetVerify(id, verified) { await api("POST", `/api/admin/users/${id}/verify`, { verified }); renderAdminUsers(); }
async function admSetPremium(id, days) { await api("POST", `/api/admin/users/${id}/premium`, { days }); renderAdminUsers(); }

async function renderAdminIps() {
    const box = document.getElementById("admin-content");
    const ips = await api("GET", "/api/admin/ips");
    box.innerHTML = `
        <div style="display:flex;gap:8px"><input id="ban-ip-val" placeholder="IP"><input id="ban-ip-why" placeholder="Причина"><button class="btn-accent small" onclick="admBanIp()">Забанить</button></div>
        ${ips.map(x => `<div class="admin-card"><div class="chat-top"><b>${x.ip}</b><button class="btn-ghost" onclick="admUnbanIp('${x.ip}')">Снять</button></div><div style="font-size:12px;color:var(--subtext)">${x.reason || "Без причины"}</div></div>`).join("")}
    `;
}
async function admBanIp() {
    const ip = document.getElementById("ban-ip-val").value.trim(), reason = document.getElementById("ban-ip-why").value.trim();
    if (!ip) return; await api("POST", "/api/admin/ips", { ip, reason }); renderAdminIps();
}
async function admUnbanIp(ip) { await api("DELETE", "/api/admin/ips/" + encodeURIComponent(ip)); renderAdminIps(); }

async function renderAdminPromos() {
    const box = document.getElementById("admin-content");
    const promos = await api("GET", "/api/admin/promos");
    box.innerHTML = `
        <div class="admin-card">
            <div class="card-label">Создать промокод на iChat Premium</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
                <input id="new-promo-code" placeholder="Код (VIP2027)" style="flex:1;min-width:110px;text-transform:uppercase">
                <input id="new-promo-days" value="30" placeholder="Дней" style="width:70px">
                <input id="new-promo-uses" value="1" placeholder="Активаций" style="width:85px">
                <button class="btn-accent small" onclick="admCreatePromo()">Создать</button>
            </div>
        </div>
        ${promos.map(p => `<div class="admin-card"><div class="chat-top"><b>🎟️ ${p.code} (${p.days} дн.)</b><button class="btn-ghost" onclick="admDeletePromo('${p.code}')">Удалить</button></div><div style="font-size:12px;color:var(--subtext)">Осталось активаций: ${p.uses_left}</div></div>`).join("")}
    `;
}
async function admCreatePromo() {
    const code = document.getElementById("new-promo-code").value.trim(), days = parseInt(document.getElementById("new-promo-days").value || "30", 10), uses = parseInt(document.getElementById("new-promo-uses").value || "1", 10);
    if (!code) return; await api("POST", "/api/admin/promos", { code, days, uses }); renderAdminPromos();
}
async function admDeletePromo(code) { await api("DELETE", "/api/admin/promos/" + encodeURIComponent(code)); renderAdminPromos(); }
/* --- WebSocket и Мобильный UX --- */
function connectWS() {
    if (ws && ws.readyState <= 1) return;
    const pill = document.getElementById("ws-pill");
    ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws");
    ws.onopen = () => { pill.classList.add("ok"); loadChats(); };
    ws.onclose = () => { pill.classList.remove("ok"); setTimeout(connectWS, 3000); };
    ws.onmessage = async e => {
        let ev; try { ev = JSON.parse(e.data); } catch { return; }
        if (ev.type === "presence_snapshot") { onlineSet = new Set(ev.online_user_ids || new Array()); renderHeader(); }
        else if (ev.type === "presence") { ev.online ? onlineSet.add(ev.user_id) : onlineSet.delete(ev.user_id); renderHeader(); }
        else if (ev.type === "typing" && ev.user_id !== me.id) {
            if (!typingMap.has(ev.chat_id)) typingMap.set(ev.chat_id, new Map());
            typingMap.get(ev.chat_id).set(ev.user_id, ev.display_name);
            if (ev.chat_id === activeChatId) renderHeader();
            setTimeout(() => { typingMap.get(ev.chat_id)?.delete(ev.user_id); if (ev.chat_id === activeChatId) renderHeader(); }, 3200);
        } else if (ev.type === "message_new") {
            const m = ev.message;
            CacheStore.saveChatMsgs(m.chat_id, [m]);
            if (m.sender.id !== me.id) showPushNotify(m);
            if (m.chat_id === activeChatId) {
                if (!messages.some(x => x.id === m.id)) { messages.push(m); renderMessages(true); }
                if (m.sender.id !== me.id) markRead(m.id);
            }
            loadChats();
        } else if (ev.type === "message_edited") {
            const idx = messages.findIndex(x => x.id === ev.message.id);
            if (idx !== -1) { messages[idx] = ev.message; renderMessages(false); }
            loadChats();
        } else if (ev.type === "message_deleted") {
            const m = messages.find(x => x.id === ev.id);
            if (m) { m.deleted = true; m.text = ""; m.image_url = ""; renderMessages(false); }
            loadChats();
        } else if (ev.type === "message_react" && ev.chat_id === activeChatId && ev.reactions) {
            const m = messages.find(x => x.id === ev.message_id);
            if (m) { m._reactions = ev.reactions; renderMessages(false); }
        } else if (ev.type === "read" && ev.chat_id === activeChatId && ev.user_id !== me.id) {
            peerLastReadId = Math.max(peerLastReadId, ev.message_id); renderMessages(false);
        } else if (ev.type === "gift_received") {
            playBellSound();
            alert(`🎁 ${ev.from_display} подарил(а) вам ${ev.gift_emoji} (${ev.gift_name})!`);
        } else if (ev.type === "chat_new" || ev.type === "chat_updated") loadChats();
        else if (ev.type === "chat_removed") { if (ev.chat_id === activeChatId) closeChat(); loadChats(); }
        else if (ev.type === "account_status" || ev.type === "role_changed" || ev.type === "verified_changed" || ev.type === "premium_changed") {
            me = await api("GET", "/api/me"); CacheStore.set("me", me); paintMe(); loadChats();
        }
    };
}

function initMobileUX() {
    if (window.visualViewport) {
        const updateH = () => { document.documentElement.style.setProperty("--app-h", window.visualViewport.height + "px"); };
        window.visualViewport.addEventListener("resize", updateH); updateH();
    }
    let sx = 0, sy = 0;
    document.addEventListener("touchstart", e => { sx = e.touches.item(0).clientX; sy = e.touches.item(0).clientY; }, { passive: true });
    document.addEventListener("touchend", e => {
        if (!activeChatId || window.innerWidth > 768) return;
        const dx = e.changedTouches.item(0).clientX - sx, dy = Math.abs(e.changedTouches.item(0).clientY - sy);
        if (sx < 65 && dx > 85 && dy < 60) closeChat();
    }, { passive: true });
}
/* ==================== ОЧИСТКА ИСТОРИИ КАНАЛА И ГРУППЫ (iChat 1.0) ==================== */
async function clearChatMessagesAdmin(chatId) {
    if (!confirm("Удалить ВСЕ сообщения из этого канала/чата безвозвратно?")) return;
    try {
        await api("DELETE", `/api/chats/${chatId}/messages`);
        messages = new Array();
        localStorage.removeItem(CACHE_PREFIX + "msgs_" + chatId);
        renderMessages(false);
        await loadChats();
        closeModal();
    } catch (err) {
        alert(err.message);
    }
}

const _origOpenChatInfoClear = openChatInfo;
openChatInfo = async function() {
    await _origOpenChatInfoClear();
    if (!activeChatId) return;
    const chat = chats.find(c => c.id === activeChatId);
    if (!chat || chat.type === "dm" || !canManageChat(chat)) return;

    const saveBtn = document.querySelector("#modal-body .admin-card button.btn-accent");
    if (saveBtn && !document.getElementById("clear-chat-history-btn")) {
        const clrBtn = document.createElement("button");
        clrBtn.id = "clear-chat-history-btn";
        clrBtn.type = "button";
        clrBtn.className = "btn-ghost";
        clrBtn.style.color = "var(--danger)";
        clrBtn.textContent = "🧹 Очистить все сообщения";
        clrBtn.onclick = () => clearChatMessagesAdmin(chat.id);
        saveBtn.insertAdjacentElement("afterend", clrBtn);
    }
};

const _origConnectWSClear = connectWS;
connectWS = function() {
    _origConnectWSClear();
    if (!ws || ws._clearHooked) return;
    ws._clearHooked = true;
    const prevOnMsg = ws.onmessage;
    ws.onmessage = async function(e) {
        let ev = null;
        try { ev = JSON.parse(e.data); } catch {}
        if (ev && ev.type === "chat_cleared") {
            localStorage.removeItem(CACHE_PREFIX + "msgs_" + ev.chat_id);
            if (ev.chat_id === activeChatId) {
                messages = new Array();
                renderMessages(false);
            }
            loadChats();
            return;
        }
        if (prevOnMsg) await prevOnMsg.call(this, e);
    };
};
/* ==================== ФИНАЛ iChat 1.0: ОБЛОЖКА ПРОФИЛЯ, ЧУЖОЙ ПРОФИЛЬ КАК В ТГ И КРУЖОЧКИ ==================== */
const PROFILE_COVERS = [
    { name: "Космос 2027", css: "linear-gradient(135deg, #0f3642 0%, #1d4ed8 50%, #311042 100%)" },
    { name: "Новогодний салют", css: "linear-gradient(135deg, #3b0764 0%, #be123c 55%, #f59e0b 100%)" },
    { name: "Королевское золото", css: "linear-gradient(135deg, #1c1917 0%, #92400e 50%, #fbbf24 100%)" },
    { name: "Изумрудный лес", css: "linear-gradient(135deg, #022c22 0%, #047857 55%, #34d399 100%)" },
    { name: "Кибер-неон", css: "linear-gradient(135deg, #090d16 0%, #6d28d9 50%, #06b6d4 100%)" },
    { name: "Персиковый закат", css: "linear-gradient(135deg, #431407 0%, #ea580c 55%, #fda4af 100%)" }
];

function applyProfileCover() {
    if (!me) return;
    const box = document.getElementById("tg-cover-box");
    if (!box) return;
    const cover = me.profile_cover || localStorage.getItem(CACHE_PREFIX + "cover_" + me.id) || PROFILE_COVERS[0].css;
    box.style.background = cover;
}

function openProfileCoverModal() {
    showModalBox("🎨 Фон (обложка) профиля", "430px");
    const body = document.getElementById("modal-body");
    body.innerHTML = `
        <div class="card-label">Выберите стиль обложки</div>
        <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px">
            ${PROFILE_COVERS.map((c, idx) => `
                <div onclick="setPresetCover(${idx})" style="height:56px;border-radius:12px;background:${c.css};cursor:pointer;display:flex;align-items:flex-end;padding:6px 10px;font-size:11.5px;font-weight:700;color:#fff;border:1px solid rgba(255,255,255,0.2)">
                    ${c.name}
                </div>
            `).join("")}
        </div>
        <label class="btn-ghost" style="text-align:center;cursor:pointer;margin-top:6px">
            🖼️ Загрузить своё фото на фон 👑
            <input type="file" accept="image/*" style="display:none" onchange="uploadCustomCover(event)">
        </label>
    `;
}

async function setPresetCover(idx) {
    const css = PROFILE_COVERS[idx]?.css || PROFILE_COVERS[0].css;
    localStorage.setItem(CACHE_PREFIX + "cover_" + me.id, css);
    try {
        me = await api("PATCH", "/api/me", { profile_cover: css });
        CacheStore.set("me", me);
    } catch {}
    applyProfileCover();
    closeModal();
}

async function uploadCustomCover(e) {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    if (!hasPremium()) { openPremiumModal(); return; }
    try {
        const fd = new FormData();
        fd.append("file", f);
        const up = await api("POST", "/api/upload/image", fd, true);
        const css = `url('${up.url}') center/cover no-repeat`;
        localStorage.setItem(CACHE_PREFIX + "cover_" + me.id, css);
        me = await api("PATCH", "/api/me", { profile_cover: css });
        CacheStore.set("me", me);
        applyProfileCover();
        closeModal();
    } catch (err) { alert(err.message); }
}

function copyMyPublicId() {
    const idStr = String(getPublicId(me));
    const el = document.getElementById("prof-id-line");
    if (navigator.clipboard) {
        navigator.clipboard.writeText(idStr).then(() => {
            if (el) {
                el.textContent = `ID: ${idStr} ✅ Скопировано`;
                setTimeout(() => { el.textContent = `ID: ${idStr} 📋`; }, 1600);
            }
        });
    } else {
        prompt("Скопируйте ваш ID:", idStr);
    }
}

function formatBirthdayRu(isoDate) {
    if (!isoDate) return "";
    const parts = isoDate.split("-");
    if (parts.length !== 3) return isoDate;
    const months = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
    const mIdx = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    return `${day} ${months[mIdx] || parts[1]} ${parts[0]} г.`;
}

const _origPaintMeTg = paintMe;
paintMe = function() {
    _origPaintMeTg();
    if (!me) return;
    applyProfileCover();
    const idEl = document.getElementById("prof-id-line");
    if (idEl) idEl.textContent = `ID: ${getPublicId(me)} 📋`;

    const bioVal = me.bio || localStorage.getItem(CACHE_PREFIX + "bio_" + me.id) || "";
    const bioInp = document.getElementById("edit-bio");
    if (bioInp) bioInp.value = bioVal;

    const bdayVal = me.birthday || localStorage.getItem(CACHE_PREFIX + "bday_" + me.id) || "";
    const bdayInp = document.getElementById("edit-bday");
    if (bdayInp) bdayInp.value = bdayVal;

    const bdayLine = document.getElementById("prof-bday-line");
    if (bdayLine) {
        if (bdayVal) {
            bdayLine.style.display = "block";
            bdayLine.textContent = "🎂 День рождения: " + formatBirthdayRu(bdayVal);
        } else {
            bdayLine.style.display = "none";
        }
    }
};

saveProfile = async function() {
    try {
        const display_name = document.getElementById("edit-display").value.trim();
        const username = document.getElementById("edit-username").value.trim();
        const bio = document.getElementById("edit-bio")?.value.trim() || "";
        const birthday = document.getElementById("edit-bday")?.value || "";
        localStorage.setItem(CACHE_PREFIX + "bio_" + me.id, bio);
        localStorage.setItem(CACHE_PREFIX + "bday_" + me.id, birthday);
        me = await api("PATCH", "/api/me", { display_name, username, bio, birthday });
        CacheStore.set("me", me);
        paintMe();
        alert("Профиль сохранён");
    } catch (err) { alert(err.message); }
};
async function openUserProfileModal(username) {
    if (!username) return;
    if (username.toLowerCase() === me?.username?.toLowerCase()) {
        closeModal();
        switchDock("profile");
        return;
    }
    showModalBox("Профиль", "440px");
    const body = document.getElementById("modal-body");
    body.innerHTML = `<div class="empty-hint">Загрузка профиля...</div>`;
    try {
        const u = await api("GET", `/api/users/${encodeURIComponent(username)}/profile`);
        const isPrem = Boolean(u.is_premium) || u.username.toLowerCase() === SUPER_ADMIN;
        const letter = u.display_name ? u.display_name.charAt(0).toUpperCase() : "U";
        const coverBg = u.profile_cover || PROFILE_COVERS[0].css;
        const statusStr = formatLastSeen(u.last_seen_at, u.online, u.stealth);
        const pubId = u.public_id || u.id;
        const gifts = u.gifts || new Array();

        body.innerHTML = `
            <div class="tg-profile-card" style="margin:-6px -4px 4px">
                <div class="tg-cover" style="background:${coverBg};height:105px"></div>
                <div class="hero-ava-wrap" style="margin-top:-44px">
                    <div class="ava big ${isPrem ? "prem-ring" : ""}" style="margin:0 auto">${u.avatar_url ? `<img src="${u.avatar_url}">` : letter}</div>
                </div>
                <div class="hero-name" style="margin-top:6px"><span class="${getGradClass(u)}">${u.display_name}</span>${renderBadgesHtml(u)}</div>
                <div class="hero-tag" style="color:${u.online ? "var(--ok)" : "var(--subtext)"}">${statusStr}</div>
                <div class="prof-quick-actions" style="padding-bottom:4px">
                    <button type="button" class="prof-pill-btn" style="background:var(--accent);color:#09111e;border:none" onclick="startDmDirectly('${u.username}')">💬 Написать</button>
                    <button type="button" class="prof-pill-btn" onclick="openSendGiftModal(${u.id}, '${u.display_name.replace(/'/g, "")}')">🎁 Подарок</button>
                    <button type="button" class="prof-pill-btn" onclick="navigator.clipboard?.writeText('${location.origin}/?dm=${u.username}');alert('Ссылка скопирована')">🔗 Ссылка</button>
                </div>
            </div>

            <div class="admin-card" style="gap:8px">
                ${u.bio ? `<div><div style="font-size:11px;color:var(--accent);font-weight:700">О себе</div><div style="font-size:13.5px;margin-top:2px">${u.bio}</div></div>` : ""}
                <div>
                    <div style="font-size:11px;color:var(--accent);font-weight:700">Имя пользователя</div>
                    <div style="font-size:13.5px;margin-top:2px">@${u.username}</div>
                </div>
                <div>
                    <div style="font-size:11px;color:var(--accent);font-weight:700">ID аккаунта</div>
                    <div style="font-size:13.5px;margin-top:2px">${pubId}</div>
                </div>
                ${u.birthday ? `<div><div style="font-size:11px;color:var(--accent);font-weight:700">День рождения</div><div style="font-size:13.5px;margin-top:2px">🎂 ${formatBirthdayRu(u.birthday)}</div></div>` : ""}
            </div>

            <div class="admin-card">
                <div style="display:flex;justify-content:space-between;align-items:center">
                    <span class="card-label" style="margin:0">🎁 Подарки (${gifts.length})</span>
                    <button type="button" class="btn-ghost" style="padding:3px 9px;font-size:11.5px" onclick="openSendGiftModal(${u.id}, '${u.display_name.replace(/'/g, "")}')">+ Отправить</button>
                </div>
                ${gifts.length ? `<div class="gifts-grid">${gifts.map(g => `<div class="gift-card" title="От: ${g.from_display}${g.comment ? " — " + g.comment : ""}"><span class="g-em">${g.gift_emoji}</span><span class="g-nm">${g.gift_name}</span></div>`).join("")}</div>` : `<div style="font-size:12px;color:var(--subtext)">Пока нет подарков — отправьте первый!</div>`}
            </div>
        `;
    } catch {
        body.innerHTML = `<div class="empty-hint">Не удалось загрузить профиль пользователя</div>`;
    }
}

async function startDmDirectly(username) {
    if (!username || username.toLowerCase() === me.username?.toLowerCase()) return;
    try {
        const chat = await api("POST", "/api/chats/dm", { username });
        closeModal(); switchDock("chats"); await loadChats(); openChat(chat.id);
    } catch (err) { alert(err.message); }
}

const _prevOpenChatInfoTg = openChatInfo;
openChatInfo = async function() {
    const chat = chats.find(c => c.id === activeChatId);
    if (chat && chat.type === "dm" && chat.peer) {
        return openUserProfileModal(chat.peer.username);
    }
    return _prevOpenChatInfoTg();
};

openDmFromInfo = async function(username) {
    return openUserProfileModal(username);
};
/* --- Переключатель ГС <-> Кружочек как в Telegram --- */
let currentMediaMode = "voice";
let mediaHoldTimer = null;
let mediaWasHeld = false;

function setMediaMode(mode) {
    currentMediaMode = mode;
    const btn = document.getElementById("media-mode-btn");
    const vIcon = document.getElementById("icon-mode-voice");
    const rIcon = document.getElementById("icon-mode-round");
    if (btn) btn.dataset.mode = mode;
    if (vIcon) vIcon.style.display = mode === "voice" ? "block" : "none";
    if (rIcon) rIcon.style.display = mode === "round" ? "block" : "none";
}

function onMediaHoldStart(e) {
    if (e.button && e.button !== 0) return;
    mediaWasHeld = false;
    clearTimeout(mediaHoldTimer);
    mediaHoldTimer = setTimeout(() => {
        mediaWasHeld = true;
        if (currentMediaMode === "voice") toggleVoiceRecord();
        else startRoundRecord();
    }, 260);
}

function onMediaHoldEnd() {
    clearTimeout(mediaHoldTimer);
    if (mediaWasHeld) {
        if (currentMediaMode === "voice" && mediaRec && mediaRec.state === "recording") {
            voiceCancelled = false;
            mediaRec.stop();
        } else if (currentMediaMode === "round" && roundRec && roundRec.state === "recording") {
            stopRoundRecord(false);
        }
    }
}

function onMediaModeClick() {
    if (mediaWasHeld) {
        mediaWasHeld = false;
        return;
    }
    if (mediaRec && mediaRec.state === "recording") {
        voiceCancelled = false;
        mediaRec.stop();
        return;
    }
    setMediaMode(currentMediaMode === "voice" ? "round" : "voice");
}

startRoundRecord = async function() {
    if (!activeChatId) return;
    try {
        try {
            roundStream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: "user", width: { ideal: 480 }, height: { ideal: 480 } },
                audio: true
            });
        } catch {
            roundStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        }

        const overlay = document.getElementById("round-rec-overlay");
        const vid = document.getElementById("round-preview-vid");
        vid.srcObject = roundStream;
        await vid.play().catch(() => {});
        overlay.style.display = "flex";

        roundChunks = new Array();
        roundSec = 0;
        roundCancelled = false;
        const timerEl = document.getElementById("round-rec-timer");
        timerEl.textContent = "0:00";

        let mime = "";
        if (MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus")) mime = "video/webm;codecs=vp8,opus";
        else if (MediaRecorder.isTypeSupported("video/webm")) mime = "video/webm";
        else if (MediaRecorder.isTypeSupported("video/mp4")) mime = "video/mp4";

        roundRec = mime ? new MediaRecorder(roundStream, { mimeType: mime }) : new MediaRecorder(roundStream);
        roundRec.ondataavailable = e => { if (e.data && e.data.size > 0) roundChunks.push(e.data); };
        roundRec.onstop = async () => {
            clearInterval(roundTimerInt);
            overlay.style.display = "none";
            if (roundStream) {
                roundStream.getTracks().forEach(t => t.stop());
                roundStream = null;
            }
            if (roundCancelled || !roundChunks.length) return;

            const finalType = roundRec.mimeType || "video/webm";
            const ext = finalType.includes("mp4") ? "mp4" : "webm";
            const blob = new Blob(roundChunks, { type: finalType });
            const file = new File([blob], `round_${Date.now()}.${ext}`, { type: finalType });

            try {
                const fd = new FormData();
                fd.append("file", file);
                const up = await api("POST", "/api/upload/round", fd, true);
                const realMsg = await api("POST", `/api/chats/${activeChatId}/messages`, {
                    text: "[round]" + up.url,
                    image_url: "",
                    reply_to_id: null
                });
                messages.push(realMsg);
                CacheStore.saveChatMsgs(activeChatId, [realMsg]);
                renderMessages(true);
                loadChats();
            } catch (err) {
                alert("Ошибка отправки кружочка: " + err.message);
            }
        };

        roundRec.start(250);
        roundTimerInt = setInterval(() => {
            roundSec++;
            timerEl.textContent = formatVoiceSec(roundSec);
            if (roundSec >= 60 && roundRec && roundRec.state === "recording") roundRec.stop();
        }, 1000);
    } catch (err) {
        alert("Нет доступа к камере или микрофону: " + (err?.message || "разрешите доступ в браузере"));
    }
};

toggleRoundVideo = function(wrap) {
    const vid = wrap.querySelector("video");
    const badge = wrap.querySelector(".round-badge");
    if (!vid) return;
    if (vid.muted) {
        vid.muted = false;
        vid.currentTime = 0;
        vid.play().catch(() => {});
        if (badge) badge.textContent = "🔊 Звук вкл";
    } else if (!vid.paused) {
        vid.pause();
        if (badge) badge.textContent = "⏸ Пауза";
    } else {
        vid.play().catch(() => {});
        if (badge) badge.textContent = "🔊 Звук вкл";
    }
};
/* ==================== iChat 1.2: ФИКС ОБЛОЖЕК ПРОФИЛЯ И КАСТОМНЫЙ ПИКЕР ДАТЫ РОЖДЕНИЯ ==================== */
const PROFILE_COVERS_V12 = [
    { name: "Космос 2027", css: "linear-gradient(135deg, #0f3642 0%, #1d4ed8 50%, #311042 100%)" },
    { name: "Новогодний салют", css: "linear-gradient(135deg, #3b0764 0%, #be123c 55%, #f59e0b 100%)" },
    { name: "Королевское золото", css: "linear-gradient(135deg, #1c1917 0%, #92400e 50%, #fbbf24 100%)" },
    { name: "Изумрудный лес", css: "linear-gradient(135deg, #022c22 0%, #047857 55%, #34d399 100%)" },
    { name: "Кибер-неон", css: "linear-gradient(135deg, #090d16 0%, #6d28d9 50%, #06b6d4 100%)" },
    { name: "Персиковый закат", css: "linear-gradient(135deg, #431407 0%, #ea580c 55%, #fda4af 100%)" },
    { name: "Северное сияние", css: "linear-gradient(135deg, #042f2e 0%, #0d9488 50%, #38bdf8 100%)" },
    { name: "Глубокий графит", css: "linear-gradient(135deg, #0f172a 0%, #334155 50%, #020617 100%)" }
];

const RU_MONTHS_SHORT = [
    "Января", "Февраля", "Марта", "Апреля", "Мая", "Июня",
    "Июля", "Августа", "Сентября", "Октября", "Ноября", "Декабря"
];

function initCustomBdaySelects() {
    const dSel = document.getElementById("bday-day");
    const mSel = document.getElementById("bday-month");
    const ySel = document.getElementById("bday-year");
    if (!dSel || !mSel || !ySel || dSel.options.length > 0) return;

    dSel.innerHTML = `<option value="">День</option>` + Array.from({ length: 31 }, (_, i) => {
        const v = String(i + 1).padStart(2, "0");
        return `<option value="${v}">${i + 1}</option>`;
    }).join("");

    mSel.innerHTML = `<option value="">Месяц</option>` + RU_MONTHS_SHORT.map((name, i) => {
        const v = String(i + 1).padStart(2, "0");
        return `<option value="${v}">${name}</option>`;
    }).join("");

    const curYear = new Date().getFullYear();
    let yHtml = `<option value="">Год</option>`;
    for (let y = curYear; y >= 1950; y--) {
        yHtml += `<option value="${y}">${y}</option>`;
    }
    ySel.innerHTML = yHtml;
}

function setCustomBdayValue(isoDate) {
    initCustomBdaySelects();
    const dSel = document.getElementById("bday-day");
    const mSel = document.getElementById("bday-month");
    const ySel = document.getElementById("bday-year");
    if (!dSel || !mSel || !ySel) return;
    if (!isoDate || !isoDate.includes("-")) {
        dSel.value = ""; mSel.value = ""; ySel.value = "";
        return;
    }
    const [y, m, d] = isoDate.split("-");
    ySel.value = y || "";
    mSel.value = m || "";
    dSel.value = d || "";
}

function getCustomBdayValue() {
    const d = document.getElementById("bday-day")?.value || "";
    const m = document.getElementById("bday-month")?.value || "";
    const y = document.getElementById("bday-year")?.value || "";
    if (!d || !m || !y) return "";
    return `${y}-${m}-${d}`;
}

function clearCustomBday() {
    setCustomBdayValue("");
}

applyProfileCover = function() {
    if (!me) return;
    const box = document.getElementById("tg-cover-box");
    if (!box) return;
    const cover = me.profile_cover || localStorage.getItem(CACHE_PREFIX + "cover_" + me.id) || PROFILE_COVERS_V12[0].css;
    box.style.background = cover;
    box.style.backgroundSize = "cover";
    box.style.backgroundPosition = "center";
};

openProfileCoverModal = function() {
    showModalBox("🎨 Фон (обложка) профиля", "440px");
    const body = document.getElementById("modal-body");
    body.innerHTML = `
        <div class="card-label">Выберите стиль обложки</div>
        <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px">
            ${PROFILE_COVERS_V12.map((c, idx) => `
                <div onclick="setPresetCoverV12(${idx})" style="height:56px;border-radius:12px;background:${c.css};cursor:pointer;display:flex;align-items:flex-end;padding:6px 10px;font-size:11.5px;font-weight:700;color:#fff;border:1px solid rgba(255,255,255,0.2)">
                    ${c.name}
                </div>
            `).join("")}
        </div>
        <label class="btn-accent" style="text-align:center;cursor:pointer;margin-top:8px;display:block">
            🖼️ Загрузить своё фото на фон 👑
            <input type="file" accept="image/*" style="display:none" onchange="uploadCustomCoverV12(event)">
        </label>
    `;
};

async function setPresetCoverV12(idx) {
    const css = PROFILE_COVERS_V12[idx]?.css || PROFILE_COVERS_V12[0].css;
    localStorage.setItem(CACHE_PREFIX + "cover_" + me.id, css);
    me.profile_cover = css;
    applyProfileCover();
    closeModal();
    try {
        me = await api("PATCH", "/api/me", { profile_cover: css });
        CacheStore.set("me", me);
        applyProfileCover();
    } catch {}
}

async function uploadCustomCoverV12(e) {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    if (!hasPremium()) { openPremiumModal(); return; }
    try {
        const comp = await compressImageFile(f, 1200, 0.85);
        const fd = new FormData();
        fd.append("file", comp, comp.name);
        const up = await api("POST", "/api/upload/image", fd, true);
        const css = `url("${up.url}") center / cover no-repeat`;
        localStorage.setItem(CACHE_PREFIX + "cover_" + me.id, css);
        me.profile_cover = css;
        applyProfileCover();
        closeModal();
        me = await api("PATCH", "/api/me", { profile_cover: css });
        CacheStore.set("me", me);
        applyProfileCover();
    } catch (err) {
        alert("Ошибка загрузки фона: " + err.message);
    }
}

const _origPaintMeV12 = paintMe;
paintMe = function() {
    _origPaintMeV12();
    if (!me) return;
    initCustomBdaySelects();
    applyProfileCover();
    const bdayVal = me.birthday || localStorage.getItem(CACHE_PREFIX + "bday_" + me.id) || "";
    setCustomBdayValue(bdayVal);

    const bdayLine = document.getElementById("prof-bday-line");
    if (bdayLine) {
        if (bdayVal) {
            bdayLine.style.display = "block";
            bdayLine.textContent = "🎂 День рождения: " + formatBirthdayRu(bdayVal);
        } else {
            bdayLine.style.display = "none";
        }
    }
};

saveProfile = async function() {
    try {
        const display_name = document.getElementById("edit-display").value.trim();
        const username = document.getElementById("edit-username").value.trim();
        const bio = document.getElementById("edit-bio")?.value.trim() || "";
        const birthday = getCustomBdayValue();
        localStorage.setItem(CACHE_PREFIX + "bio_" + me.id, bio);
        localStorage.setItem(CACHE_PREFIX + "bday_" + me.id, birthday);
        me = await api("PATCH", "/api/me", { display_name, username, bio, birthday });
        CacheStore.set("me", me);
        paintMe();
        alert("Профиль сохранён");
    } catch (err) {
        alert(err.message);
    }
};
/* ==================== iChat 1.3: РЕВОРК ПРОФИЛЯ КАК В TELEGRAM ==================== */
applyProfileCover = function() {
    if (!me) return;
    const box = document.getElementById("tg-cover-box");
    if (!box) return;
    const cover = me.profile_cover || localStorage.getItem(CACHE_PREFIX + "cover_" + me.id) || PROFILE_COVERS_V12[0].css;
    box.style.background = cover;
    box.style.backgroundSize = "cover";
    box.style.backgroundPosition = "center";
};

uploadCustomCoverV12 = async function(e) {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    if (!hasPremium()) { openPremiumModal(); return; }
    try {
        const comp = await compressImageFile(f, 960, 0.8);
        const reader = new FileReader();
        reader.onload = async () => {
            const css = `url("${reader.result}") center / cover no-repeat`;
            try { localStorage.setItem(CACHE_PREFIX + "cover_" + me.id, css); } catch {}
            me.profile_cover = css;
            applyProfileCover();
            closeModal();
            try {
                me = await api("PATCH", "/api/me", { profile_cover: css });
                CacheStore.set("me", me);
                applyProfileCover();
            } catch (err) {
                alert("Не удалось сохранить фон в облаке: " + err.message);
            }
        };
        reader.readAsDataURL(comp);
    } catch (err) {
        alert("Ошибка обработки фото: " + err.message);
    }
};

copyMyPublicId = function() {
    const idStr = String(getPublicId(me));
    const el = document.getElementById("prof-id-line");
    if (navigator.clipboard) {
        navigator.clipboard.writeText(idStr).then(() => {
            if (el) {
                el.textContent = `${idStr} ✅ Скопировано`;
                setTimeout(() => { el.textContent = `${idStr} 📋`; }, 1600);
            }
        });
    } else {
        prompt("Скопируйте ваш ID:", idStr);
    }
};

const _origPaintMeV13 = paintMe;
paintMe = function() {
    _origPaintMeV13();
    if (!me) return;
    initCustomBdaySelects();
    applyProfileCover();

    const subEl = document.getElementById("prof-tag-sub");
    if (subEl) subEl.textContent = "в сети";

    const idEl = document.getElementById("prof-id-line");
    if (idEl) idEl.textContent = `${getPublicId(me)} 📋`;

    const unEl = document.getElementById("prof-un-val");
    if (unEl) unEl.textContent = "@" + me.username;

    const bioVal = me.bio || localStorage.getItem(CACHE_PREFIX + "bio_" + me.id) || "";
    const bioRow = document.getElementById("prof-bio-row");
    const bioText = document.getElementById("prof-bio-val");
    if (bioRow && bioText) {
        if (bioVal) { bioRow.style.display = "block"; bioText.textContent = bioVal; }
        else bioRow.style.display = "none";
    }

    const bdayVal = me.birthday || localStorage.getItem(CACHE_PREFIX + "bday_" + me.id) || "";
    setCustomBdayValue(bdayVal);
    const bdayRow = document.getElementById("prof-bday-row");
    const bdayLine = document.getElementById("prof-bday-line");
    if (bdayRow && bdayLine) {
        if (bdayVal) { bdayRow.style.display = "block"; bdayLine.textContent = "🎂 " + formatBirthdayRu(bdayVal); }
        else bdayRow.style.display = "none";
    }
};
/* ==================== iChat 1.5: ИСТОРИИ (STORIES 24Ч), ОПРОСЫ, ИЗБРАННОЕ, ПЕРЕСЫЛКА, ПОИСК, PIN И ИГРЫ ==================== */
let storiesFeed = new Array();
let storyViewerState = { userIdx: 0, itemIdx: 0, timer: null };

async function loadStories() {
    try {
        storiesFeed = await api("GET", "/api/stories");
        renderStoriesBar();
    } catch {}
}

function renderStoriesBar() {
    const bar = document.getElementById("stories-bar");
    if (!bar || !me) return;
    const myGroupIdx = storiesFeed.findIndex(g => g.user_id === me.id);
    const myGroup = myGroupIdx !== -1 ? storiesFeed[myGroupIdx] : null;
    const letter = me.display_name ? me.display_name.charAt(0).toUpperCase() : "U";

    let html = `
        <div class="story-node" onclick="${myGroup ? `openStoryViewer(${myGroupIdx})` : "openCreateStoryModal()"}">
            <div class="story-ring ${myGroup ? (myGroup.has_unseen ? "" : "seen") : "add-mine"}">
                <div class="ava">${me.avatar_url ? `<img src="${me.avatar_url}">` : letter}</div>
                <span class="story-plus-badge" onclick="event.stopPropagation();openCreateStoryModal()" title="Добавить историю">+</span>
            </div>
            <span class="story-lbl">${myGroup ? "Моя история" : "Добавить"}</span>
        </div>
    `;

    storiesFeed.forEach((g, idx) => {
        if (g.user_id === me.id) return;
        const gLet = g.display_name ? g.display_name.charAt(0).toUpperCase() : "U";
        html += `
            <div class="story-node" onclick="openStoryViewer(${idx})">
                <div class="story-ring ${g.has_unseen ? "" : "seen"}">
                    <div class="ava">${g.avatar_url ? `<img src="${g.avatar_url}">` : gLet}</div>
                </div>
                <span class="story-lbl">${g.display_name}</span>
            </div>
        `;
    });
    bar.innerHTML = html;
}

function openCreateStoryModal() {
    showModalBox("📸 Новая история (на 24 часа)", "420px");
    document.getElementById("modal-body").innerHTML = `
        <div style="font-size:12.5px;color:var(--subtext)">Выберите фото для вашей истории — она будет видна всем вверху списка чатов 24 часа.</div>
        <input id="story-file-inp" type="file" accept="image/*">
        <input id="story-cap-inp" type="text" placeholder="Подпись к истории (необязательно)" maxlength="160">
        <button type="button" class="btn-accent" onclick="submitNewStory()">Опубликовать историю</button>
    `;
}

async function submitNewStory() {
    const inp = document.getElementById("story-file-inp");
    const rawFile = inp?.files?.[0];
    if (!rawFile) { alert("Выберите изображение"); return; }
    const caption = document.getElementById("story-cap-inp")?.value.trim() || "";
    try {
        const comp = await compressImageFile(rawFile, 1080, 0.84);
        const fd = new FormData();
        fd.append("file", comp, comp.name);
        fd.append("caption", caption);
        await api("POST", "/api/stories", fd, true);
        closeModal();
        await loadStories();
    } catch (err) { alert(err.message); }
}

function openStoryViewer(userIdx, itemIdx = 0) {
    const group = storiesFeed[userIdx];
    if (!group || !group.items || !group.items.length) return;
    storyViewerState.userIdx = userIdx;
    storyViewerState.itemIdx = itemIdx;
    renderStorySlide();
}

function renderStorySlide() {
    clearTimeout(storyViewerState.timer);
    const viewer = document.getElementById("story-viewer");
    const group = storiesFeed[storyViewerState.userIdx];
    if (!viewer || !group) return closeStoryViewer();
    const item = group.items[storyViewerState.itemIdx];
    if (!item) return closeStoryViewer();

    item.viewed = true;
    group.has_unseen = group.items.some(x => !x.viewed);
    renderStoriesBar();
    api("POST", `/api/stories/${item.id}/view`).catch(() => {});

    const segsHtml = group.items.map((_, i) => `
        <div class="story-prog-seg"><div class="story-prog-fill" style="width:${i < storyViewerState.itemIdx ? "100%" : (i === storyViewerState.itemIdx ? "100%" : "0%")};${i === storyViewerState.itemIdx ? "transition:width 5s linear" : ""}"></div></div>
    `).join("");

    const canDel = group.user_id === me.id || me.role === "admin";
    const timeStr = new Date(item.created_at).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });

    viewer.style.display = "flex";
    viewer.innerHTML = `
        <div class="story-viewer-card" onclick="nextStorySlide()">
            <div class="story-prog-row">${segsHtml}</div>
            <div class="story-head-row" onclick="event.stopPropagation()">
                <div style="display:flex;align-items:center;gap:8px;cursor:pointer" onclick="closeStoryViewer();openUserProfileModal('${group.username}')">
                    <div class="ava" style="width:34px;height:34px;font-size:14px">${group.avatar_url ? `<img src="${group.avatar_url}">` : group.display_name.charAt(0).toUpperCase()}</div>
                    <div>
                        <div style="font-size:13.5px;font-weight:800;color:#fff">${group.display_name}${renderBadgesHtml(group)}</div>
                        <div style="font-size:11px;color:rgba(255,255,255,0.75)">${timeStr} • 👁️ ${item.views_count || 1}</div>
                    </div>
                </div>
                <div style="display:flex;gap:6px">
                    ${canDel ? `<button type="button" class="btn-ghost" style="color:#ff5c77;padding:4px 8px" onclick="deleteCurrentStory(${item.id})">🗑️</button>` : ""}
                    <button type="button" class="btn-ghost" style="color:#fff;padding:4px 9px" onclick="closeStoryViewer()">✕</button>
                </div>
            </div>
            <img class="story-media-img" src="${item.media_url}" alt="">
            <div class="story-foot-box" onclick="event.stopPropagation()">
                ${item.caption ? `<div style="font-size:14px;margin-bottom:8px">${item.caption}</div>` : ""}
                ${group.user_id !== me.id ? `<button type="button" class="btn-accent small" onclick="closeStoryViewer();startDmDirectly('${group.username}')">💬 Ответить в ЛС</button>` : ""}
            </div>
        </div>
    `;
    storyViewerState.timer = setTimeout(nextStorySlide, 5000);
}

function nextStorySlide() {
    const group = storiesFeed[storyViewerState.userIdx];
    if (!group) return closeStoryViewer();
    if (storyViewerState.itemIdx + 1 < group.items.length) {
        storyViewerState.itemIdx++;
        renderStorySlide();
    } else if (storyViewerState.userIdx + 1 < storiesFeed.length) {
        storyViewerState.userIdx++;
        storyViewerState.itemIdx = 0;
        renderStorySlide();
    } else {
        closeStoryViewer();
    }
}

function closeStoryViewer() {
    clearTimeout(storyViewerState.timer);
    const v = document.getElementById("story-viewer");
    if (v) v.style.display = "none";
}

async function deleteCurrentStory(storyId) {
    if (!confirm("Удалить эту историю?")) return;
    try {
        await api("DELETE", `/api/stories/${storyId}`);
        closeStoryViewer();
        await loadStories();
    } catch (err) { alert(err.message); }
}
/* --- Опросы (Polls) --- */
const pollsCache = new Map();

function openPollModal() {
    if (!activeChatId) return;
    showModalBox("📊 Создать опрос", "430px");
    document.getElementById("modal-body").innerHTML = `
        <input id="poll-q-inp" type="text" placeholder="Задайте вопрос..." maxlength="200">
        <div id="poll-opts-box" style="display:flex;flex-direction:column;gap:6px">
            <input class="poll-opt-inp" type="text" placeholder="Вариант 1" maxlength="80">
            <input class="poll-opt-inp" type="text" placeholder="Вариант 2" maxlength="80">
        </div>
        <button type="button" class="btn-ghost" onclick="addPollOptionInput()">+ Добавить вариант</button>
        <button type="button" class="btn-accent" onclick="submitNewPoll()">Отправить опрос</button>
    `;
}

function addPollOptionInput() {
    const box = document.getElementById("poll-opts-box");
    if (!box || box.children.length >= 6) return;
    const inp = document.createElement("input");
    inp.className = "poll-opt-inp";
    inp.type = "text";
    inp.placeholder = `Вариант ${box.children.length + 1}`;
    inp.maxLength = 80;
    box.appendChild(inp);
}

async function submitNewPoll() {
    const question = document.getElementById("poll-q-inp")?.value.trim();
    const options = Array.from(document.querySelectorAll(".poll-opt-inp")).map(i => i.value.trim()).filter(Boolean);
    if (!question || options.length < 2) { alert("Введите вопрос и минимум 2 варианта ответа"); return; }
    try {
        await api("POST", "/api/polls", { chat_id: activeChatId, question, options, is_anonymous: true });
        closeModal();
    } catch (err) { alert(err.message); }
}

function buildPollHtml(pollId) {
    const st = pollsCache.get(pollId);
    if (!st) {
        api("GET", `/api/polls/${pollId}`).then(data => {
            pollsCache.set(pollId, data);
            const el = document.querySelector(`.poll-box[data-poll-id="${pollId}"]`);
            if (el) el.outerHTML = buildPollHtml(pollId);
        }).catch(() => {});
        return `<div class="poll-box" data-poll-id="${pollId}"><div class="poll-q">📊 Загрузка опроса...</div></div>`;
    }
    const total = st.total || 0;
    const optsHtml = st.options.map((opt, idx) => {
        const cnt = st.counts[idx] || 0;
        const pct = total > 0 ? Math.round((cnt / total) * 100) : 0;
        const isVoted = st.my_vote === idx;
        return `
            <button type="button" class="poll-opt ${isVoted ? "voted" : ""}" onclick="voteInPoll(${pollId}, ${idx})">
                <div class="poll-bar-fill" style="width:${st.my_vote !== null ? pct : 0}%"></div>
                <span>${isVoted ? "✓ " : ""}${opt}</span>
                <span>${st.my_vote !== null ? pct + "%" : ""}</span>
            </button>
        `;
    }).join("");
    return `
        <div class="poll-box" data-poll-id="${pollId}">
            <div class="poll-q">📊 ${st.question}</div>
            ${optsHtml}
            <div class="poll-sub">Анонимный опрос • Голосов: ${total}</div>
        </div>
    `;
}

async function voteInPoll(pollId, optionIdx) {
    try {
        const st = await api("POST", `/api/polls/${pollId}/vote`, { option_idx: optionIdx });
        pollsCache.set(pollId, st);
        const el = document.querySelector(`.poll-box[data-poll-id="${pollId}"]`);
        if (el) el.outerHTML = buildPollHtml(pollId);
    } catch (err) { alert(err.message); }
}

/* --- Избранное (Saved Messages) --- */
async function openSavedMessagesChat() {
    try {
        const savedChat = await api("POST", "/api/chats/saved");
        switchDock("chats");
        await loadChats();
        openChat(savedChat.id);
    } catch (err) { alert(err.message); }
}

/* --- Пересылка сообщений (Forward) --- */
function openForwardModal(msgId) {
    const m = messages.find(x => x.id === msgId);
    if (!m) return;
    showModalBox("↪️ Переслать сообщение", "420px");
    const body = document.getElementById("modal-body");
    const targets = chats.filter(c => canPostInChat(c));
    body.innerHTML = `
        <button type="button" class="btn-accent small" onclick="forwardToSaved(${msgId})">🔖 В Избранное (Saved Messages)</button>
        <div class="card-label" style="margin-top:6px">Выберите чат или канал</div>
        <div style="display:flex;flex-direction:column;gap:6px;max-height:300px;overflow-y:auto">
            ${targets.map(c => `
                <div class="chat-item" style="padding:8px 10px;border-radius:12px;background:var(--surface)" onclick="executeForward(${msgId}, ${c.id})">
                    <div class="chat-name" style="font-size:14px">${c.title}</div>
                </div>
            `).join("")}
        </div>
    `;
}

async function forwardToSaved(msgId) {
    try {
        const saved = await api("POST", "/api/chats/saved");
        await executeForward(msgId, saved.id);
    } catch (err) { alert(err.message); }
}

async function executeForward(msgId, targetChatId) {
    const m = messages.find(x => x.id === msgId);
    if (!m) return;
    const author = m.sender?.display_name || "Пользователь";
    const fwdText = m.text && !m.text.startsWith("[")
        ? `↪️ Переслано от ${author}:\n${m.text}`
        : (m.text || `↪️ Переслано от ${author}`);
    try {
        await api("POST", `/api/chats/${targetChatId}/messages`, {
            text: fwdText,
            image_url: m.image_url || "",
            reply_to_id: null
        });
        closeModal();
        await loadChats();
        openChat(targetChatId);
    } catch (err) { alert(err.message); }
}
/* --- Поиск по переписке --- */
function toggleChatSearch(forceState = null) {
    const bar = document.getElementById("chat-search-bar");
    const inp = document.getElementById("chat-search-inp");
    if (!bar) return;
    const next = forceState !== null ? forceState : (bar.style.display === "none");
    bar.style.display = next ? "flex" : "none";
    if (next && inp) { inp.value = ""; inp.focus(); }
    else {
        document.querySelectorAll(".msg-row").forEach(r => { r.style.display = "flex"; });
        const cnt = document.getElementById("chat-search-count");
        if (cnt) cnt.textContent = "";
    }
}

function filterChatMessages() {
    const q = (document.getElementById("chat-search-inp")?.value || "").trim().toLowerCase();
    let matched = 0;
    document.querySelectorAll(".msg-row").forEach(row => {
        const txt = row.textContent.toLowerCase();
        const ok = !q || txt.includes(q);
        row.style.display = ok ? "flex" : "none";
        if (ok && q) matched++;
    });
    const cnt = document.getElementById("chat-search-count");
    if (cnt) cnt.textContent = q ? `Найдено: ${matched}` : "";
}

/* --- Анимированные мини-игры в чате (🎲 🎯 🏀 🎰) --- */
const DICE_GAMES = {
    "🎲": ["⚀ (1)", "⚁ (2)", "⚂ (3)", "⚃ (4)", "⚄ (5)", "⚅ (6)"],
    "🎯": ["Мимо!", "Молоко (1)", "В цель (5)", "Яблочко! 🎯"],
    "🏀": ["Промах!", "От кольца...", "Точный бросок! 🔥"],
    "🎰": ["🍒🍋BAR", "7️⃣🍋7️⃣", "💎💎🍒", "7️⃣7️⃣7️⃣ ДЖЕКПОТ!"]
};

function renderDiceGameHtml(rawText, msgId) {
    const emoji = rawText.trim();
    const outcomes = DICE_GAMES[emoji];
    if (!outcomes) return null;
    const idx = Math.abs(Number(msgId || 1) * 7 + emoji.charCodeAt(0)) % outcomes.length;
    return `<div class="dice-bubble">${emoji}</div><div class="dice-res-lbl">${outcomes[idx]}</div>`;
}

/* --- Код-пароль на вход (4-значный PIN App Lock) --- */
let pinBuffer = "";

function updatePinSettingsLabel() {
    const lbl = document.getElementById("pin-status-lbl");
    const saved = localStorage.getItem(CACHE_PREFIX + "app_pin");
    if (lbl) lbl.textContent = saved ? "Код-пароль включён (4 цифры)" : "Код-пароль не установлен";
}

function setupAppPinCode() {
    const saved = localStorage.getItem(CACHE_PREFIX + "app_pin");
    if (saved) {
        if (confirm("Отключить код-пароль на вход?")) {
            localStorage.removeItem(CACHE_PREFIX + "app_pin");
            updatePinSettingsLabel();
        }
        return;
    }
    const p = prompt("Придумайте код-пароль из 4 цифр:");
    if (!p) return;
    if (!/^\d{4}$/.test(p.trim())) { alert("Код должен состоять ровно из 4 цифр"); return; }
    localStorage.setItem(CACHE_PREFIX + "app_pin", p.trim());
    updatePinSettingsLabel();
    alert("Код-пароль успешно установлен!");
}

function checkAppPinLock() {
    const saved = localStorage.getItem(CACHE_PREFIX + "app_pin");
    const screen = document.getElementById("pin-lock-screen");
    if (saved && screen) {
        pinBuffer = "";
        updatePinDots();
        screen.style.display = "flex";
    }
}

function updatePinDots() {
    document.querySelectorAll("#pin-dots .pin-dot").forEach((d, i) => d.classList.toggle("filled", i < pinBuffer.length));
}

function pressPinKey(digit) {
    if (pinBuffer.length >= 4) return;
    pinBuffer += digit;
    updatePinDots();
    if (pinBuffer.length === 4) {
        const saved = localStorage.getItem(CACHE_PREFIX + "app_pin");
        if (pinBuffer === saved) {
            document.getElementById("pin-lock-screen").style.display = "none";
            pinBuffer = "";
        } else {
            const hint = document.getElementById("pin-lock-hint");
            if (hint) { hint.style.color = "var(--danger)"; hint.textContent = "Неверный PIN-код"; }
            setTimeout(() => { pinBuffer = ""; updatePinDots(); }, 350);
        }
    }
}

function pressPinBack() {
    pinBuffer = pinBuffer.slice(0, -1);
    updatePinDots();
}

function resetPinForgot() {
    if (confirm("Сбросить PIN-код? Потребуется заново войти в аккаунт по паролю.")) {
        localStorage.removeItem(CACHE_PREFIX + "app_pin");
        logout();
    }
}

/* --- Интеграция опросов, мини-игр, пересылки, историй и PIN в приложение --- */
const _origRenderMessagesV15 = renderMessages;
renderMessages = function(scrollBottom = false) {
    _origRenderMessagesV15(scrollBottom);
    const list = document.getElementById("msg-list");
    if (!list) return;

    messages.forEach(m => {
        if (m.deleted) return;
        const row = list.querySelector(`.msg-row[data-mid="${m.id}"]`);
        if (!row) return;
        const bubble = row.querySelector(".bubble");

        if (bubble && m.text) {
            if (m.text.startsWith("[poll]")) {
                const pollId = Number(m.text.slice(6).trim());
                const div = Array.from(bubble.children).find(el => el.textContent.startsWith("[poll]"));
                if (div) div.innerHTML = buildPollHtml(pollId);
            } else if (DICE_GAMES[m.text.trim()]) {
                const div = Array.from(bubble.children).find(el => el.textContent.trim() === m.text.trim());
                if (div) div.innerHTML = renderDiceGameHtml(m.text, m.id);
            }
        }

        const acts = row.querySelector(".msg-actions");
        if (acts && !acts.querySelector(".fwd-act-btn")) {
            const fwdBtn = document.createElement("button");
            fwdBtn.className = "fwd-act-btn";
            fwdBtn.textContent = "↪️ Переслать";
            fwdBtn.onclick = () => openForwardModal(m.id);
            acts.appendChild(fwdBtn);
        }
    });
};

const _origStartAppV15 = startApp;
startApp = async function(fromCache = false) {
    await _origStartAppV15(fromCache);
    checkAppPinLock();
    updatePinSettingsLabel();
    loadStories();
};

const _origConnectWSV15 = connectWS;
connectWS = function() {
    _origConnectWSV15();
    if (!ws || ws._v15Hooked) return;
    ws._v15Hooked = true;
    const prev = ws.onmessage;
    ws.onmessage = async function(e) {
        let ev = null;
        try { ev = JSON.parse(e.data); } catch {}
        if (ev?.type === "stories_updated") {
            loadStories();
            return;
        }
        if (ev?.type === "poll_updated" && ev.poll_id && ev.state) {
            pollsCache.set(ev.poll_id, ev.state);
            const el = document.querySelector(`.poll-box[data-poll-id="${ev.poll_id}"]`);
            if (el) el.outerHTML = buildPollHtml(ev.poll_id);
            return;
        }
        if (prev) await prev.call(this, e);
    };
};
/* ==================== iOS TELEGRAM COMPOSER & SVG ADMIN PANEL ==================== */
function toggleIosAttach() {
    const sheet = document.getElementById("ios-attach-sheet");
    if (!sheet) return;
    sheet.style.display = sheet.style.display === "none" ? "flex" : "none";
}

function closeIosAttach() {
    const sheet = document.getElementById("ios-attach-sheet");
    if (sheet) sheet.style.display = "none";
}

function updateIosActionBtn() {
    const inp = document.getElementById("msg-inp");
    const hasText = Boolean((inp?.value || "").trim());
    const hasFile = Boolean(attachFile);
    const sendBtn = document.getElementById("send-btn");
    const modeBtn = document.getElementById("media-mode-btn");
    if (!sendBtn || !modeBtn) return;

    if (hasText || hasFile || editMsg) {
        sendBtn.style.display = "flex";
        modeBtn.style.display = "none";
    } else {
        sendBtn.style.display = "none";
        modeBtn.style.display = "flex";
    }
}

function onIosComposerInput() {
    sendTypingEvent();
    updateIosActionBtn();
}

function toggleIosMediaTray() {
    closeIosAttach();
    const emoPop = document.getElementById("emoji-pop");
    const stPop = document.getElementById("sticker-pop");
    const isAnyOpen = (emoPop && emoPop.style.display !== "none") || (stPop && stPop.style.display !== "none");
    if (isAnyOpen) {
        if (emoPop) emoPop.style.display = "none";
        if (stPop) stPop.style.display = "none";
        return;
    }
    toggleEmojiPicker();
    if (emoPop && !emoPop.querySelector(".ios-tray-tabs")) {
        const tabs = document.createElement("div");
        tabs.className = "ios-tray-tabs";
        tabs.style.cssText = "grid-column:1/-1;display:flex;gap:6px;padding-bottom:6px;border-bottom:1px solid var(--border);margin-bottom:4px";
        tabs.innerHTML = `
            <button type="button" class="btn-accent small" style="flex:1" onclick="document.getElementById('sticker-pop').style.display='none';document.getElementById('emoji-pop').style.display='grid'">Эмодзи</button>
            <button type="button" class="btn-ghost" style="flex:1" onclick="document.getElementById('emoji-pop').style.display='none';toggleStickerPicker()">Стикеры</button>
        `;
        emoPop.prepend(tabs);
    }
}

const _origOnFileSelectIos = onFileSelect;
onFileSelect = function(e) {
    _origOnFileSelectIos(e);
    updateIosActionBtn();
};

const _origClearAttachIos = clearAttach;
clearAttach = function() {
    _origClearAttachIos();
    updateIosActionBtn();
};

const _origStartEditIos = startEdit;
startEdit = function(m) {
    _origStartEditIos(m);
    updateIosActionBtn();
};

const _origCancelCtxIos = cancelCtx;
cancelCtx = function() {
    _origCancelCtxIos();
    updateIosActionBtn();
};

const _origSendMessageIos = sendMessage;
sendMessage = async function(e) {
    e.preventDefault();
    closeIosAttach();
    if (attachFile && attachFile.type && attachFile.type.startsWith("video/")) {
        const vidFile = attachFile;
        const captionText = document.getElementById("msg-inp")?.value.trim() || "";
        const chatId = activeChatId;
        document.getElementById("msg-inp").value = "";
        clearAttach();
        cancelCtx();
        updateIosActionBtn();
        try {
            const fd = new FormData();
            fd.append("file", vidFile);
            const up = await api("POST", "/api/upload/video", fd, true);
            const msgPayload = captionText ? `[video]${up.url}\n${captionText}` : `[video]${up.url}`;
            const realMsg = await api("POST", `/api/chats/${chatId}/messages`, {
                text: msgPayload,
                image_url: "",
                reply_to_id: null
            });
            messages.push(realMsg);
            CacheStore.saveChatMsgs(chatId, [realMsg]);
            renderMessages(true);
            loadChats();
        } catch (err) {
            alert("Ошибка отправки видео: " + err.message);
        }
        return;
    }
    await _origSendMessageIos(e);
    updateIosActionBtn();
};

const _origRenderMessagesIosVideo = renderMessages;
renderMessages = function(scrollBottom = false) {
    _origRenderMessagesIosVideo(scrollBottom);
    const list = document.getElementById("msg-list");
    if (!list) return;
    messages.forEach(m => {
        if (m.deleted || !m.text || !m.text.startsWith("[video]")) return;
        const row = list.querySelector(`.msg-row[data-mid="${m.id}"]`);
        const bubble = row?.querySelector(".bubble");
        if (!bubble) return;
        const div = Array.from(bubble.children).find(el => el.textContent.startsWith("[video]"));
        if (!div) return;
        const lines = m.text.slice(7).split("\n");
        const vUrl = lines[0].trim();
        const cap = lines.slice(1).join("\n").trim();
        div.innerHTML = `<video class="chat-video-msg" src="${vUrl}" controls playsinline preload="metadata"></video>${cap ? `<div>${cap}</div>` : ""}`;
    });
};

document.addEventListener("click", e => {
    const sheet = document.getElementById("ios-attach-sheet");
    if (sheet && sheet.style.display !== "none" && !e.target.closest("#ios-attach-sheet") && !e.target.closest(".ios-clip-btn")) {
        sheet.style.display = "none";
    }
});

/* --- Админ-панель со строгими SVG-иконками --- */
openAdminModal = function() {
    showModalBox("Центр управления (Админ-панель)", "680px");
    const isSuper = me?.username?.toLowerCase() === SUPER_ADMIN;
    document.getElementById("modal-body").innerHTML = `
        <div class="seg-tabs">
            <button id="adm-t-users" class="active" onclick="switchAdmTab('users')">Пользователи</button>
            <button id="adm-t-ips" onclick="switchAdmTab('ips')">Баны по IP</button>
            ${isSuper ? `<button id="adm-t-promos" onclick="switchAdmTab('promos')">Промокоды</button>` : ""}
        </div>
        <div id="admin-content"></div>
    `;
    renderAdminUsers();
};

renderAdminUsers = async function() {
    const box = document.getElementById("admin-content");
    try {
        const users = await api("GET", "/api/admin/users?q=" + encodeURIComponent(adminQuery));
        const isSuperViewer = me.username?.toLowerCase() === SUPER_ADMIN;
        const dotOn = `<svg width="10" height="10" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="#22c55e"/></svg>`;
        const dotOff = `<svg width="10" height="10" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="#64748b"/></svg>`;

        box.innerHTML = `
            <div class="admin-stats">
                <div class="admin-card"><b>${users.length}</b><span>Аккаунтов</span></div>
                <div class="admin-card"><b>${users.filter(u => u.online).length}</b><span>В сети</span></div>
                <div class="admin-card"><b>${users.filter(u => u.is_premium).length}</b><span>Premium</span></div>
            </div>
            <input type="text" placeholder="Поиск по нику..." value="${adminQuery}" oninput="adminQuery=this.value;clearTimeout(admSearchTimer);admSearchTimer=setTimeout(renderAdminUsers,300)">
            ${users.map(u => {
                const isTargetSuper = u.username?.toLowerCase() === SUPER_ADMIN;
                return `
                    <div class="admin-card">
                        <div class="chat-top">
                            <span><b>${u.display_name}</b> (@${u.username}) ${renderBadgesHtml(u)}</span>
                            <span style="display:inline-flex;align-items:center;gap:5px;font-size:12px">${u.online ? dotOn : dotOff} ${u.status}</span>
                        </div>
                        <div class="admin-btns">
                            ${u.id !== me.id && !isTargetSuper ? `
                                ${isSuperViewer ? `
                                    <button class="btn-ghost" style="color:#fbbf24" onclick="admSetPremium(${u.id}, ${u.is_premium ? 0 : 30})">${u.is_premium ? "Снять Premium" : "Выдать Premium (30д)"}</button>
                                    <button class="btn-ghost" onclick="admSetVerify(${u.id}, ${!u.verified})">${u.verified ? "Снять галочку" : "Выдать галочку"}</button>
                                ` : ""}
                                <button class="btn-ghost" onclick="admSetStatus(${u.id}, '${u.status === "frozen" ? "active" : "frozen"}')">${u.status === "frozen" ? "Разморозить" : "Заморозить"}</button>
                                <button class="btn-ghost" onclick="admSetStatus(${u.id}, '${u.status === "banned" ? "active" : "banned"}')">${u.status === "banned" ? "Разбанить" : "Бан"}</button>
                                ${isSuperViewer ? `<button class="btn-ghost" onclick="admSetRole(${u.id}, '${u.role === "admin" ? "user" : "admin"}')">${u.role === "admin" ? "Снять админа" : "Сделать админом"}</button>` : ""}
                            ` : `${isTargetSuper ? "Главный администратор" : "Это вы"}`}
                        </div>
                    </div>
                `;
            }).join("")}
        `;
    } catch (err) { box.innerHTML = `<div class="err-msg">${err.message}</div>`; }
};
/* ==================== ОБНОВЛЁННАЯ АДМИН-ПАНЕЛЬ И ПРОМОКОДЫ (SVG DASHBOARD) ==================== */
const ADM_ICONS = {
    users: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
    shield: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
    ticket: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/></svg>`,
    crown: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
    check: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>`,
    snow: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="2" x2="12" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/><line x1="19.07" y1="4.93" x2="4.93" y2="19.07"/></svg>`,
    ban: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>`,
    copy: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
    trash: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`
};

openAdminModal = function() {
    showModalBox("Центр управления (Админ-панель)", "680px");
    const isSuper = me?.username?.toLowerCase() === SUPER_ADMIN;
    document.getElementById("modal-body").innerHTML = `
        <div class="seg-tabs">
            <button id="adm-t-users" class="active adm-svg-btn" style="justify-content:center" onclick="switchAdmTab('users')">${ADM_ICONS.users}<span>Пользователи</span></button>
            <button id="adm-t-ips" class="adm-svg-btn" style="justify-content:center" onclick="switchAdmTab('ips')">${ADM_ICONS.shield}<span>Баны по IP</span></button>
            ${isSuper ? `<button id="adm-t-promos" class="adm-svg-btn" style="justify-content:center" onclick="switchAdmTab('promos')">${ADM_ICONS.ticket}<span>Промокоды</span></button>` : ""}
        </div>
        <div id="admin-content"></div>
    `;
    renderAdminUsers();
};

renderAdminUsers = async function() {
    const box = document.getElementById("admin-content");
    try {
        const users = await api("GET", "/api/admin/users?q=" + encodeURIComponent(adminQuery));
        const isSuperViewer = me.username?.toLowerCase() === SUPER_ADMIN;
        const dotOn = `<svg width="9" height="9" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="#22c55e"/></svg>`;
        const dotOff = `<svg width="9" height="9" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="#64748b"/></svg>`;

        box.innerHTML = `
            <div class="admin-stats">
                <div class="admin-card"><b>${users.length}</b><span>Всего аккаунтов</span></div>
                <div class="admin-card"><b>${users.filter(u => u.online).length}</b><span>Сейчас в сети</span></div>
                <div class="admin-card"><b>${users.filter(u => u.is_premium).length}</b><span>С подпиской Premium</span></div>
            </div>
            <input type="text" placeholder="Поиск пользователя по @username или имени..." value="${adminQuery}" oninput="adminQuery=this.value;clearTimeout(admSearchTimer);admSearchTimer=setTimeout(renderAdminUsers,300)">
            ${users.map(u => {
                const isTargetSuper = u.username?.toLowerCase() === SUPER_ADMIN;
                const letter = u.display_name ? u.display_name.charAt(0).toUpperCase() : "U";
                return `
                    <div class="admin-card">
                        <div class="adm-user-row">
                            <div class="adm-user-left">
                                <div class="ava" style="width:38px;height:38px;font-size:15px">${u.avatar_url ? `<img src="${u.avatar_url}">` : letter}</div>
                                <div style="min-width:0">
                                    <div style="font-size:14px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${u.display_name} ${renderBadgesHtml(u)}</div>
                                    <div style="font-size:12px;color:var(--subtext)">@${u.username} • ID: ${u.public_id || u.id}</div>
                                </div>
                            </div>
                            <span style="display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:700;color:${u.status === "banned" ? "var(--danger)" : (u.online ? "var(--ok)" : "var(--subtext)")}">
                                ${u.online ? dotOn : dotOff} ${u.status === "active" ? (u.online ? "В сети" : "Офлайн") : u.status}
                            </span>
                        </div>
                        <div class="admin-btns">
                            ${u.id !== me.id && !isTargetSuper ? `
                                ${isSuperViewer ? `
                                    <button class="btn-ghost adm-svg-btn" style="color:#fbbf24" onclick="admSetPremium(${u.id}, ${u.is_premium ? 0 : 30})">${ADM_ICONS.crown}<span>${u.is_premium ? "Снять Premium" : "Выдать Premium (30д)"}</span></button>
                                    <button class="btn-ghost adm-svg-btn" onclick="admSetVerify(${u.id}, ${!u.verified})">${ADM_ICONS.check}<span>${u.verified ? "Снять галочку" : "Галочка"}</span></button>
                                ` : ""}
                                <button class="btn-ghost adm-svg-btn" onclick="admSetStatus(${u.id}, '${u.status === "frozen" ? "active" : "frozen"}')">${ADM_ICONS.snow}<span>${u.status === "frozen" ? "Разморозить" : "Заморозить"}</span></button>
                                <button class="btn-ghost adm-svg-btn" style="color:var(--danger)" onclick="admSetStatus(${u.id}, '${u.status === "banned" ? "active" : "banned"}')">${ADM_ICONS.ban}<span>${u.status === "banned" ? "Разбанить" : "Бан"}</span></button>
                                ${isSuperViewer ? `<button class="btn-ghost adm-svg-btn" onclick="admSetRole(${u.id}, '${u.role === "admin" ? "user" : "admin"}')">${ADM_ICONS.shield}<span>${u.role === "admin" ? "Снять админа" : "Сделать админом"}</span></button>` : ""}
                            ` : `<span style="font-size:12px;color:var(--subtext)">${isTargetSuper ? "Создатель iChat" : "Ваш аккаунт"}</span>`}
                        </div>
                    </div>
                `;
            }).join("")}
        `;
    } catch (err) { box.innerHTML = `<div class="err-msg">${err.message}</div>`; }
};
renderAdminIps = async function() {
    const box = document.getElementById("admin-content");
    const ips = await api("GET", "/api/admin/ips");
    box.innerHTML = `
        <div class="admin-card adm-promo-form">
            <div class="card-label">Заблокировать IP-адрес</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
                <input id="ban-ip-val" placeholder="Например: 185.185.149.154" style="flex:1;min-width:150px">
                <input id="ban-ip-why" placeholder="Причина блокировки" style="flex:1;min-width:150px">
                <button class="btn-accent small adm-svg-btn" onclick="admBanIp()">${ADM_ICONS.ban}<span>Забанить IP</span></button>
            </div>
        </div>
        ${ips.length ? ips.map(x => `
            <div class="admin-card">
                <div class="chat-top">
                    <b>${x.ip}</b>
                    <button class="btn-ghost adm-svg-btn" onclick="admUnbanIp('${x.ip}')">${ADM_ICONS.trash}<span>Разблокировать</span></button>
                </div>
                <div style="font-size:12px;color:var(--subtext)">${x.reason || "Причина не указана"}</div>
            </div>
        `).join("") : `<div class="empty-hint">Заблокированных IP-адресов пока нет</div>`}
    `;
};

function generateRandomPromoCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let res = "ICHAT";
    for (let i = 0; i < 5; i++) res += chars[Math.floor(Math.random() * chars.length)];
    const inp = document.getElementById("new-promo-code");
    if (inp) inp.value = res;
}

renderAdminPromos = async function() {
    const box = document.getElementById("admin-content");
    const promos = await api("GET", "/api/admin/promos");
    box.innerHTML = `
        <div class="admin-card adm-promo-form">
            <div style="display:flex;justify-content:space-between;align-items:center">
                <span class="card-label" style="margin:0">Создать промокод на iChat Premium</span>
                <button type="button" class="adm-preset-chip" onclick="generateRandomPromoCode()">Сгенерировать код</button>
            </div>
            <div class="adm-promo-grid">
                <div class="adm-field-box">
                    <label>Код промокода</label>
                    <input id="new-promo-code" placeholder="RELEASE15" style="text-transform:uppercase;font-weight:700">
                </div>
                <div class="adm-field-box">
                    <label>Срок (дней)</label>
                    <input id="new-promo-days" type="number" min="1" value="30">
                </div>
                <div class="adm-field-box">
                    <label>Активаций (чел.)</label>
                    <input id="new-promo-uses" type="number" min="1" value="1">
                </div>
            </div>
            <div class="adm-presets-row">
                <span style="font-size:11.5px;color:var(--subtext)">Быстрый срок:</span>
                <button type="button" class="adm-preset-chip" onclick="document.getElementById('new-promo-days').value='7'">7 дней</button>
                <button type="button" class="adm-preset-chip" onclick="document.getElementById('new-promo-days').value='30'">30 дней</button>
                <button type="button" class="adm-preset-chip" onclick="document.getElementById('new-promo-days').value='90'">90 дней</button>
                <button type="button" class="adm-preset-chip" onclick="document.getElementById('new-promo-days').value='36500'">Навсегда</button>
            </div>
            <button type="button" class="btn-accent adm-svg-btn" style="justify-content:center" onclick="admCreatePromo()">${ADM_ICONS.ticket}<span>Создать промокод</span></button>
        </div>

        <div class="card-label" style="margin-top:4px">Активные промокоды (${promos.length})</div>
        ${promos.length ? promos.map(p => `
            <div class="admin-card">
                <div class="chat-top">
                    <div style="display:flex;align-items:center;gap:8px">
                        <b style="font-size:15px;letter-spacing:0.6px;color:var(--accent)">${p.code}</b>
                        <button type="button" class="btn-ghost adm-svg-btn" style="padding:3px 8px;font-size:11px" onclick="navigator.clipboard?.writeText('${p.code}');this.textContent='Скопировано'">${ADM_ICONS.copy}<span>Копировать</span></button>
                    </div>
                    <button type="button" class="btn-ghost adm-svg-btn" style="color:var(--danger)" onclick="admDeletePromo('${p.code}')">${ADM_ICONS.trash}<span>Удалить</span></button>
                </div>
                <div style="font-size:12.5px;color:var(--subtext)">
                    Даёт подписку на <b>${p.days >= 36500 ? "навсегда" : p.days + " дн."}</b> • Осталось активаций: <b>${p.uses_left}</b> (1 на IP и аккаунт)
                </div>
            </div>
        `).join("") : `<div class="empty-hint">Активных промокодов пока нет</div>`}
    `;
};
/* ==================== iChat 3.0: ЛОКАЛЬНЫЙ ИИ-АГЕНТ, СЛУЖБА ПОДДЕРЖКИ И ЧЕРНОВИКИ ==================== */
const SVG_AI_BOT = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="10" rx="2"/><circle cx="12" cy="5" r="2"/><path d="M12 7v4"/><line x1="8" y1="16" x2="8" y2="16"/><line x1="16" y1="16" x2="16" y2="16"/></svg>`;
const SVG_HEADSET = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>`;

function getLocalAiHistory() {
    if (!me) return new Array();
    return CacheStore.get("local_ai_chat_" + me.id, new Array());
}

function saveLocalAiHistory(list) {
    if (!me) return;
    CacheStore.set("local_ai_chat_" + me.id, list.slice(-50));
}

function openLocalAiChatModal() {
    showModalBox("iChat AI — Персональный ИИ-агент", "500px");
    renderLocalAiModalBody();
}

function renderLocalAiModalBody() {
    const body = document.getElementById("modal-body");
    if (!body) return;
    const hist = getLocalAiHistory();
    body.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center">
            <span style="font-size:12px;color:var(--subtext)">Локальный чат • История хранится только на вашем устройстве</span>
            <button type="button" class="btn-ghost" style="font-size:11px;padding:3px 8px" onclick="clearLocalAiHistory()">Очистить</button>
        </div>
        <div id="local-ai-feed" style="display:flex;flex-direction:column;gap:8px;max-height:340px;overflow-y:auto;padding:8px;background:var(--surface);border-radius:14px;border:1px solid var(--border)">
            <div class="support-msg-item ai">Привет, <b>${me?.display_name || "друг"}</b>! Я твой персональный ИИ-агент <b>iChat AI</b>. Спроси меня о чём угодно или попроси написать текст.</div>
            ${hist.map(m => `<div class="support-msg-item ${m.role === "user" ? "user" : "ai"}">${m.content.replace(/\n/g, "<br>")}</div>`).join("")}
        </div>
        <form onsubmit="sendLocalAiPrompt(event)" style="display:flex;gap:8px">
            <input id="local-ai-inp" type="text" placeholder="Напишите запрос ИИ-агенту..." autocomplete="off" style="flex:1">
            <button type="submit" id="local-ai-send" class="btn-accent small">Отправить</button>
        </form>
    `;
    const feed = document.getElementById("local-ai-feed");
    if (feed) feed.scrollTop = feed.scrollHeight;
}

function clearLocalAiHistory() {
    saveLocalAiHistory(new Array());
    renderLocalAiModalBody();
}

async function sendLocalAiPrompt(e) {
    e.preventDefault();
    const inp = document.getElementById("local-ai-inp");
    const btn = document.getElementById("local-ai-send");
    const text = (inp?.value || "").trim();
    if (!text) return;
    inp.value = "";
    if (btn) btn.disabled = true;

    const hist = getLocalAiHistory();
    hist.push({ role: "user", content: text });
    saveLocalAiHistory(hist);
    renderLocalAiModalBody();

    try {
        const res = await api("POST", "/api/ai/chat", { prompt: text, history: hist.slice(-8) });
        hist.push({ role: "assistant", content: res.reply });
        saveLocalAiHistory(hist);
        renderLocalAiModalBody();
    } catch (err) {
        hist.push({ role: "assistant", content: "Ошибка связи с ИИ: " + err.message });
        saveLocalAiHistory(hist);
        renderLocalAiModalBody();
    }
}

/* --- Авточерновики (Drafts) и Закрепление чатов сверху --- */
function getPinnedChatIds() {
    if (!me) return new Array();
    return CacheStore.get("pinned_chats_" + me.id, new Array());
}

function togglePinChatLocal(chatId, e) {
    if (e) e.stopPropagation();
    let list = getPinnedChatIds();
    if (list.includes(chatId)) list = list.filter(id => id !== chatId);
    else list.unshift(chatId);
    CacheStore.set("pinned_chats_" + me.id, list);
    renderChatList();
}

const _origOpenChatV30 = openChat;
openChat = async function(chatId) {
    const prevId = activeChatId;
    const prevText = document.getElementById("msg-inp")?.value || "";
    if (prevId && me) {
        if (prevText.trim()) localStorage.setItem(CACHE_PREFIX + "draft_" + me.id + "_" + prevId, prevText);
        else localStorage.removeItem(CACHE_PREFIX + "draft_" + me.id + "_" + prevId);
    }
    await _origOpenChatV30(chatId);
    const savedDraft = me ? (localStorage.getItem(CACHE_PREFIX + "draft_" + me.id + "_" + chatId) || "") : "";
    const inp = document.getElementById("msg-inp");
    if (inp) {
        inp.value = savedDraft;
        if (typeof updateIosActionBtn === "function") updateIosActionBtn();
    }
    renderChatList();
};

const _origRenderChatListV30 = renderChatList;
renderChatList = function() {
    const pinnedIds = getPinnedChatIds();
    chats.sort((a, b) => {
        const pa = pinnedIds.includes(a.id) ? 1 : 0;
        const pb = pinnedIds.includes(b.id) ? 1 : 0;
        if (pa !== pb) return pb - pa;
        return 0;
    });
    _origRenderChatListV30();

    const list = document.getElementById("chat-list");
    if (!list || !me) return;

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
            <div style="font-size:12.5px;color:var(--subtext);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px">${lastAiMsg}</div>
        </div>
    `;
    list.prepend(aiCard);

    chats.forEach(c => {
        const item = list.querySelector(`.chat-item[data-cid="${c.id}"]`);
        if (!item) return;
        const draft = localStorage.getItem(CACHE_PREFIX + "draft_" + me.id + "_" + c.id);
        const sub = item.querySelector(".chat-sub");
        if (draft && sub && c.id !== activeChatId) {
            sub.innerHTML = `<span class="draft-prefix">Черновик:</span> ${draft}`;
        }
    });
};
/* --- Служба поддержки iChat (ИИ-агент поддержки + вызов оператора) --- */
async function openSupportModal() {
    showModalBox("Служба поддержки iChat", "520px");
    const body = document.getElementById("modal-body");
    body.innerHTML = `<div class="empty-hint">Загрузка обращений...</div>`;
    try {
        const tickets = await api("GET", "/api/support/tickets");
        body.innerHTML = `
            <button type="button" class="btn-accent" onclick="openNewTicketForm()">+ Новое обращение в поддержку</button>
            <div class="card-label" style="margin-top:4px">Ваши обращения (${tickets.length})</div>
            ${tickets.length ? tickets.map(t => {
                const stMap = { ai: "Отвечает ИИ-агент", human: "Ожидает оператора", closed: "Закрыт" };
                return `
                    <div class="admin-card" style="cursor:pointer" onclick="openTicketThread(${t.id})">
                        <div class="chat-top">
                            <b>#${t.id} • ${t.subject}</b>
                            <span style="font-size:11.5px;color:var(--accent);font-weight:700">${stMap[t.status] || t.status}</span>
                        </div>
                        <div style="font-size:12px;color:var(--subtext)">Нажмите, чтобы открыть диалог</div>
                    </div>
                `;
            }).join("") : `<div class="empty-hint">У вас пока нет обращений. Сначала на вопрос мгновенно ответит ИИ-агент, а при необходимости можно позвать создателя!</div>`}
        `;
    } catch (err) { body.innerHTML = `<div class="err-msg">${err.message}</div>`; }
}

function openNewTicketForm() {
    showModalBox("Новое обращение в поддержку", "480px");
    document.getElementById("modal-body").innerHTML = `
        <div class="adm-field-box">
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
        const msgs = data.messages || new Array();
        const isAdmin = me.role === "admin" || me.username?.toLowerCase() === SUPER_ADMIN;

        body.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                <div><b>${t.subject}</b> <span style="font-size:12px;color:var(--subtext)">(@${t.username})</span></div>
                <div style="display:flex;gap:6px">
                    ${!isAdmin && t.status === "ai" ? `<button type="button" class="btn-ghost" style="font-size:11.5px;color:#fbbf24" onclick="escalateTicket(${t.id})">Позвать оператора (@ichat)</button>` : ""}
                    ${t.status !== "closed" ? `<button type="button" class="btn-ghost" style="font-size:11.5px;color:var(--danger)" onclick="closeTicketById(${t.id})">Закрыть тикет</button>` : ""}
                </div>
            </div>
            <div id="ticket-msgs-box" style="display:flex;flex-direction:column;gap:8px;max-height:320px;overflow-y:auto;padding:10px;background:var(--surface);border-radius:14px;border:1px solid var(--border)">
                ${msgs.map(m => `
                    <div class="support-msg-item ${m.sender_type}">
                        <div style="font-size:10.5px;opacity:0.75;margin-bottom:2px;font-weight:700">${m.sender_name}</div>
                        <div>${m.text.replace(/\n/g, "<br>")}</div>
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

/* --- Вкладка обращений поддержки в Админ-панели --- */
const _origOpenAdminModalV30 = openAdminModal;
openAdminModal = function() {
    _origOpenAdminModalV30();
    const tabs = document.querySelector("#modal-body .seg-tabs");
    if (tabs && !document.getElementById("adm-t-support")) {
        const btn = document.createElement("button");
        btn.id = "adm-t-support";
        btn.className = "adm-svg-btn";
        btn.style.justifyContent = "center";
        btn.innerHTML = `${SVG_HEADSET}<span>Поддержка</span>`;
        btn.onclick = () => switchAdmTab("support");
        tabs.appendChild(btn);
    }
};

const _origSwitchAdmTabV30 = switchAdmTab;
switchAdmTab = function(tab) {
    if (tab === "support") {
        document.querySelectorAll("#modal-body .seg-tabs button").forEach(b => b.classList.remove("active"));
        document.getElementById("adm-t-support")?.classList.add("active");
        renderAdminSupportTickets();
        return;
    }
    _origSwitchAdmTabV30(tab);
};

async function renderAdminSupportTickets() {
    const box = document.getElementById("admin-content");
    try {
        const tickets = await api("GET", "/api/support/tickets");
        box.innerHTML = tickets.length ? tickets.map(t => `
            <div class="admin-card" style="cursor:pointer" onclick="openTicketThread(${t.id})">
                <div class="chat-top">
                    <b>#${t.id} • ${t.subject} (@${t.username})</b>
                    <span style="font-size:11.5px;font-weight:700;color:${t.status === "human" ? "#fbbf24" : (t.status === "closed" ? "var(--subtext)" : "var(--ok)")}">
                        ${t.status === "human" ? "Ждёт оператора" : (t.status === "closed" ? "Закрыт" : "Ведёт ИИ-агент")}
                    </span>
                </div>
                <div style="font-size:12px;color:var(--subtext)">Нажмите, чтобы открыть переписку и ответить</div>
            </div>
        `).join("") : `<div class="empty-hint">Обращений в службу поддержки пока нет</div>`;
    } catch (err) { box.innerHTML = `<div class="err-msg">${err.message}</div>`; }
}
