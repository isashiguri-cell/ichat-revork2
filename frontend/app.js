const CACHE_PREFIX = "ichat_v3_";
let authMode = "login", captchaId = "", checkTimer = null, searchTimer = null, peopleTimer = null;
let me = null, chats = [], activeChatId = null, messages = [], hasMore = false, peerLastReadId = 0;
let onlineSet = new Set(), typingMap = new Map();
let replyTo = null, editMsg = null, attachFile = null, ws = null, lastTypingSent = 0;
let adminTab = "users", adminQuery = "", admSearchTimer = null;
let snowEnabled = localStorage.getItem(CACHE_PREFIX + "snow") !== "off";
let soundEnabled = localStorage.getItem(CACHE_PREFIX + "sound") !== "off";

const ACCENTS = ["#38bdf8", "#fbbf24", "#3dd68c", "#ff5c77", "#a855f7", "#ec4899"];
const PRESET_FONTS = {
    system: { label: "Системный", css: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" },
    nunito: { label: "Округлый (Nunito)", css: "'Nunito', system-ui, sans-serif" },
    mono: { label: "JetBrains Mono", css: "'JetBrains Mono', monospace" },
    serif: { label: "Элегантный (Playfair)", css: "'Playfair Display', Georgia, serif" }
};
const WALLPAPERS = [
    { name: "По умолчанию", css: "", thumb: "#111829" },
    { name: "Северное сияние", css: "radial-gradient(circle at 20% 15%, #0f3642 0%, #0b101d 80%)", thumb: "linear-gradient(135deg, #0f3642, #0b101d)" },
    { name: "Новогодняя ночь", css: "radial-gradient(circle at 80% 10%, #2e183b 0%, #0b101d 75%)", thumb: "linear-gradient(135deg, #2e183b, #0b101d)" },
    { name: "Золотой иней", css: "radial-gradient(circle at 50% 0%, #332712 0%, #0b101d 80%)", thumb: "linear-gradient(135deg, #332712, #0b101d)" },
];
const EMOJIS = ["🎄", "🥂", "❄️", "✨", "🎁", "❤️", "🔥", "😂", "👍", "😭", "😮", "🎉", "😎", "🤝", "💯", "🚀"];
const REACTIONS = ["🎄", "❤️", "🔥", "🥂", "😂", "👍"];

const DEFAULT_UPDATES = [
    {
        id: 2027,
        title: "v3.0 — Новогодний релиз iChat 2027 🎄",
        date: "19.12.2026",
        text: "• Новогодний дизайн 2027 + 5 тем (Dragon Glass, Winter Fun и др.)\n• Двойные галочки прочтения (✓ → ✓✓) в реальном времени\n• Счётчик участников и онлайн в группах + «Имя печатает...»\n• 4 встроенных шрифта + загрузка своего файла шрифта\n• Умный ленивый кэш открытых чатов и Push-уведомления"
    }
];

const CacheStore = {
    MAX_CACHED_CHATS: 15,
    get(key, fallback = null) {
        try {
            const raw = localStorage.getItem(CACHE_PREFIX + key);
            return raw ? JSON.parse(raw) : fallback;
        } catch { return fallback; }
    },
    set(key, val) {
        try { localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(val)); } catch {}
    },
    saveChatMsgs(chatId, incomingMsgs) {
        if (!chatId || !Array.isArray(incomingMsgs) || incomingMsgs.length === 0) return;
        const key = "msgs_" + chatId;
        const existing = this.get(key, []);
        const map = new Map();
        existing.forEach(m => { if (m && m.id && !m._pending) map.set(m.id, m); });
        incomingMsgs.forEach(m => { if (m && m.id && !m._pending) map.set(m.id, m); });

        const merged = Array.from(map.values())
            .sort((a, b) => Number(a.id) - Number(b.id))
            .slice(-100);

        let recent = this.get("recent_chats", []).filter(id => id !== chatId);
        recent.unshift(chatId);
        if (recent.length > this.MAX_CACHED_CHATS) {
            recent.slice(this.MAX_CACHED_CHATS).forEach(oldId => localStorage.removeItem(CACHE_PREFIX + "msgs_" + oldId));
            recent = recent.slice(0, this.MAX_CACHED_CHATS);
        }
        this.set("recent_chats", recent);
        this.set(key, merged);
    },
    clearSession() {
        try {
            Object.keys(localStorage)
                .filter(k => k.startsWith(CACHE_PREFIX + "me") || k.startsWith(CACHE_PREFIX + "msgs_") || k === CACHE_PREFIX + "recent_chats")
                .forEach(k => localStorage.removeItem(k));
        } catch {}
    }
};
window.addEventListener("DOMContentLoaded", async () => {
    Object.keys(localStorage).filter(k => k.startsWith("ichat_c_") || k === CACHE_PREFIX + "chats").forEach(k => localStorage.removeItem(k));

    restoreCustomization();
    initCustomStudio();
    initEmojiPicker();
    initSnowfall();
    updateCountdown();
    setInterval(updateCountdown, 60000);
    document.addEventListener("paste", handlePasteImage);

    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("/static/sw.js").catch(() => {});
    }

    const cachedMe = CacheStore.get("me");
    if (cachedMe) {
        me = cachedMe;
        startApp(true);
    }

    try {
        me = await api("GET", "/api/me");
        if (me.username?.toLowerCase() === "ichat") me.role = "admin";
        CacheStore.set("me", me);
        if (!cachedMe) startApp(false);
        else { paintMe(); loadChats(); }
    } catch {
        CacheStore.clearSession();
        document.getElementById("app-screen").style.display = "none";
        document.getElementById("auth-screen").style.display = "flex";
    }
});

async function api(method, url, body = null, isForm = false) {
    const opts = { method, credentials: "same-origin" };
    if (body !== null) {
        if (isForm) opts.body = body;
        else {
            opts.headers = { "Content-Type": "application/json" };
            opts.body = JSON.stringify(body);
        }
    }
    const res = await fetch(url, opts);
    let data = null;
    try { data = await res.json(); } catch {}
    if (!res.ok) throw new Error(typeof data?.detail === "string" ? data.detail : "Ошибка сервера (" + res.status + ")");
    return data;
}

function updateCountdown() {
    const el = document.getElementById("ny-countdown");
    if (!el) return;
    const diff = new Date(2027, 0, 1, 0, 0, 0) - new Date();
    if (diff <= 0) { el.textContent = "🎉 С Новым 2027 Годом! Ура!"; return; }
    const days = Math.floor(diff / 86400000);
    const hours = Math.floor((diff % 86400000) / 3600000);
    el.textContent = `🎄 До Нового 2027 года: ${days} дн. ${hours} ч.`;
}

function initSnowfall() {
    const canvas = document.getElementById("snow-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    let w = canvas.width = window.innerWidth;
    let h = canvas.height = window.innerHeight;
    window.addEventListener("resize", () => { w = canvas.width = window.innerWidth; h = canvas.height = window.innerHeight; });

    const flakes = Array.from({ length: 42 }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        r: Math.random() * 2.4 + 1, s: Math.random() * 0.7 + 0.35, d: Math.random() * 1.5
    }));

    function draw() {
        ctx.clearRect(0, 0, w, h);
        if (snowEnabled) {
            ctx.fillStyle = "rgba(235, 246, 255, 0.55)";
            ctx.beginPath();
            for (const f of flakes) {
                ctx.moveTo(f.x, f.y);
                ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
                f.y += f.s;
                f.x += Math.sin(f.y * 0.015 + f.d) * 0.35;
                if (f.y > h) { f.y = -5; f.x = Math.random() * w; }
            }
            ctx.fill();
        }
        requestAnimationFrame(draw);
    }
    draw();
}
function toggleSnow() {
    snowEnabled = !snowEnabled;
    localStorage.setItem(CACHE_PREFIX + "snow", snowEnabled ? "on" : "off");
    const btn = document.getElementById("snow-toggle-btn");
    if (btn) btn.textContent = snowEnabled ? "Включён" : "Выключен";
}

function applySiteTheme(themeName, resetOverrides = true) {
    if (resetOverrides) {
        localStorage.removeItem(CACHE_PREFIX + "accent");
        document.documentElement.style.removeProperty("--accent");
        localStorage.removeItem(CACHE_PREFIX + "wall");
        document.documentElement.style.removeProperty("--chat-wall");
    }
    document.documentElement.setAttribute("data-theme", themeName);
    localStorage.setItem(CACHE_PREFIX + "theme", themeName);
    document.querySelectorAll(".theme-btn").forEach(b => b.classList.toggle("active", b.dataset.t === themeName));

    const themeColors = { "new-year": "#0b101d", "dragon-glass": "#07110e", "winter-fun": "#10192b", "cyber-neon": "#0c0818", "midnight-gold": "#0d0c0a" };
    const meta = document.getElementById("meta-theme-color");
    if (meta) meta.setAttribute("content", themeColors[themeName] || "#0b101d");
    if (typeof initCustomStudio === "function") initCustomStudio();
}

function restoreCustomization() {
    applySiteTheme(localStorage.getItem(CACHE_PREFIX + "theme") || "new-year", false);
    const snowBtn = document.getElementById("snow-toggle-btn");
    if (snowBtn) snowBtn.textContent = snowEnabled ? "Включён" : "Выключен";

    const acc = localStorage.getItem(CACHE_PREFIX + "accent");
    if (acc) {
        document.documentElement.style.setProperty("--accent", acc);
        const picker = document.getElementById("color-picker");
        if (picker) picker.value = acc;
    }
    const wall = localStorage.getItem(CACHE_PREFIX + "wall");
    if (wall) document.documentElement.style.setProperty("--chat-wall", wall);

    const fontData = localStorage.getItem(CACHE_PREFIX + "font_data");
    const fontName = localStorage.getItem(CACHE_PREFIX + "font_name");
    const presetKey = localStorage.getItem(CACHE_PREFIX + "font_preset");
    if (fontData && fontName) injectFontFace(fontData, fontName);
    else if (presetKey && PRESET_FONTS[presetKey]) applyPresetFont(presetKey);
}

function initCustomStudio() {
    const sw = document.getElementById("accent-swatches");
    if (!sw) return;
    const curAcc = localStorage.getItem(CACHE_PREFIX + "accent") || "";
    sw.innerHTML = ACCENTS.map(c =>
        `<button type="button" class="swatch ${c.toLowerCase() === curAcc.toLowerCase() ? 'active' : ''}" style="background:${c}" onclick="applyAccent('${c}')"></button>`
    ).join("");

    const wp = document.getElementById("wall-presets");
    if (wp) {
        wp.innerHTML = WALLPAPERS.map((w, i) =>
            `<div class="wall-thumb" style="background:${w.thumb}" title="${w.name}" onclick="applyWallpaperPreset(${i})"></div>`
        ).join("");
    }
}

function applyAccent(color) {
    document.documentElement.style.setProperty("--accent", color);
    localStorage.setItem(CACHE_PREFIX + "accent", color);
    const picker = document.getElementById("color-picker");
    if (picker) picker.value = color;
    initCustomStudio();
}

function applyPresetFont(key) {
    const f = PRESET_FONTS[key] || PRESET_FONTS.system;
    localStorage.removeItem(CACHE_PREFIX + "font_data");
    localStorage.removeItem(CACHE_PREFIX + "font_name");
    const customStyle = document.getElementById("custom-user-font");
    if (customStyle) customStyle.remove();

    localStorage.setItem(CACHE_PREFIX + "font_preset", key);
    document.documentElement.style.setProperty("--font-main", f.css);
    document.body.style.fontFamily = f.css;
    const st = document.getElementById("font-status");
    if (st) st.textContent = "Шрифт: " + f.label;
}
function injectFontFace(dataUrl, fileName) {
    let styleEl = document.getElementById("custom-user-font");
    if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = "custom-user-font";
        document.head.appendChild(styleEl);
    }
    styleEl.textContent = `@font-face { font-family: 'UserCustomFont'; src: url('${dataUrl}'); }`;
    document.documentElement.style.setProperty("--font-main", "'UserCustomFont', system-ui, sans-serif");
    document.body.style.fontFamily = "'UserCustomFont', system-ui, sans-serif";
    const st = document.getElementById("font-status");
    if (st) st.textContent = "Свой шрифт: " + fileName;
}

function uploadCustomFont(e) {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 3 * 1024 * 1024) { alert("Максимум 3 МБ"); return; }
    const reader = new FileReader();
    reader.onload = () => {
        try { localStorage.setItem(CACHE_PREFIX + "font_data", reader.result); localStorage.setItem(CACHE_PREFIX + "font_name", f.name); } catch {}
        injectFontFace(reader.result, f.name);
    };
    reader.readAsDataURL(f);
}

function applyWallpaperPreset(idx) { applyWallpaper(WALLPAPERS[idx].css); }
function applyWallpaper(cssVal) {
    if (!cssVal) {
        localStorage.removeItem(CACHE_PREFIX + "wall");
        document.documentElement.style.removeProperty("--chat-wall");
        return;
    }
    document.documentElement.style.setProperty("--chat-wall", cssVal);
    localStorage.setItem(CACHE_PREFIX + "wall", cssVal);
}

function uploadWallpaper(e) {
    const f = e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
        const css = `url('${reader.result}')`;
        try { localStorage.setItem(CACHE_PREFIX + "wall", css); } catch {}
        document.documentElement.style.setProperty("--chat-wall", css);
    };
    reader.readAsDataURL(f);
}

function resetCustom() {
    applySiteTheme("new-year", true);
    applyPresetFont("system");
}

function requestPushAndSound() {
    soundEnabled = !soundEnabled;
    localStorage.setItem(CACHE_PREFIX + "sound", soundEnabled ? "on" : "off");
    const btn = document.getElementById("push-btn");
    if (btn) btn.textContent = soundEnabled ? "🔔" : "🔕";
    if (soundEnabled && "Notification" in window && Notification.permission === "default") {
        Notification.requestPermission().catch(() => {});
    }
    if (soundEnabled) playBellSound();
}

function playBellSound() {
    if (!soundEnabled) return;
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.14);
        gain.gain.setValueAtTime(0.08, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(); osc.stop(ctx.currentTime + 0.25);
    } catch {}
}

function showPushNotify(msg) {
    playBellSound();
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    if (document.visibilityState === "visible" && msg.chat_id === activeChatId) return;
    const title = msg.sender?.display_name || "iChat 2027";
    const body = msg.text || (msg.image_url ? "📷 Фотография" : "Новое сообщение");
    const n = new Notification(title, { body, tag: "ichat-" + msg.chat_id });
    n.onclick = () => { window.focus(); openChat(msg.chat_id); n.close(); };
}
function switchDock(tabName) {
    document.querySelectorAll(".tab-view").forEach(el => { el.style.display = "none"; el.classList.remove("active"); });
    const target = document.getElementById("view-" + tabName);
    if (target) { target.style.display = "flex"; target.classList.add("active"); }
    document.querySelectorAll(".dock-item").forEach(btn => btn.classList.toggle("active", btn.dataset.tab === tabName));
    if (tabName === "contacts") searchPeopleTab();
    if (tabName === "updates") renderUpdates();
}

function loginWithTelegram() {
    const tgUser = prompt("Введите ваш @username в Telegram для быстрого входа (необязательно):");
    if (!tgUser || !tgUser.trim()) return;
    const clean = tgUser.trim().replace(/^@/, "").toLowerCase();
    document.getElementById("f-user").value = clean;
    switchAuthTab("register");
    document.getElementById("f-display").value = clean;
    document.getElementById("f-pass").focus();
    document.getElementById("auth-error").style.color = "var(--accent)";
    document.getElementById("auth-error").textContent = "Придумайте пароль для привязки Telegram @" + clean;
}

function switchAuthTab(mode) {
    authMode = mode;
    document.getElementById("tab-login").classList.toggle("active", mode === "login");
    document.getElementById("tab-reg").classList.toggle("active", mode === "register");
    document.getElementById("f-display").style.display = mode === "register" ? "block" : "none";
    document.getElementById("captcha-box").style.display = mode === "register" ? "block" : "none";
    document.getElementById("auth-btn").textContent = mode === "login" ? "Войти в iChat" : "Создать аккаунт";
    document.getElementById("auth-error").textContent = "";
    document.getElementById("auth-error").style.color = "var(--danger)";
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
    } catch { document.getElementById("captcha-q").textContent = "Ошибка капчи"; }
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
                username, password,
                display_name: document.getElementById("f-display").value.trim(),
                captcha_id: captchaId, captcha_answer: document.getElementById("f-captcha").value.trim(),
                website_trap: document.getElementById("f-trap").value
            });
        } else {
            me = await api("POST", "/api/auth/login", { username, password });
        }
        if (me.username?.toLowerCase() === "ichat") me.role = "admin";
        CacheStore.set("me", me);
        startApp(false);
    } catch (err) {
        errEl.textContent = err.message;
        if (authMode === "register") loadCaptcha();
    }
}
async function startApp(fromCache = false) {
    document.getElementById("auth-screen").style.display = "none";
    document.getElementById("app-screen").style.display = "flex";
    const pushBtn = document.getElementById("push-btn");
    if (pushBtn) pushBtn.textContent = soundEnabled ? "🔔" : "🔕";
    paintMe();
    renderUpdates();
    if (!fromCache) await loadChats();
    connectWS();
}

function paintMe() {
    const isSuperAdmin = me.username?.toLowerCase() === "ichat";
    if (isSuperAdmin) me.role = "admin";

    document.getElementById("prof-name-title").textContent = me.display_name;
    document.getElementById("prof-tag-sub").textContent = "@" + me.username + " • в сети";
    document.getElementById("edit-display").value = me.display_name;
    document.getElementById("edit-username").value = me.username;
    const bioInp = document.getElementById("edit-bio");
    if (bioInp) bioInp.value = localStorage.getItem(CACHE_PREFIX + "bio_" + me.id) || "";

    setAva(document.getElementById("prof-ava"), me.avatar_url, me.display_name);
    const dockAva = document.getElementById("dock-ava-circle");
    if (me.avatar_url) dockAva.innerHTML = `<img src="${me.avatar_url}" alt="">`;
    else dockAva.textContent = (me.display_name || "U")[0].toUpperCase();

    document.getElementById("admin-open-btn").style.display = me.role === "admin" ? "inline-block" : "none";
    const updBox = document.getElementById("update-admin-box");
    if (updBox) updBox.style.display = isSuperAdmin ? "block" : "none";

    const frozen = me.status === "frozen" && !isSuperAdmin;
    document.getElementById("frozen-banner").style.display = frozen ? "block" : "none";
    document.getElementById("composer").style.display = frozen ? "none" : "block";
}

function setAva(el, url, name) {
    if (url) el.innerHTML = `<img src="${url}" alt="">`;
    else el.textContent = (name || "U")[0].toUpperCase();
}

function getUpdatesList() {
    try {
        const saved = localStorage.getItem(CACHE_PREFIX + "changelog");
        return saved ? JSON.parse(saved) : DEFAULT_UPDATES;
    } catch { return DEFAULT_UPDATES; }
}

function renderUpdates() {
    const feed = document.getElementById("updates-feed");
    if (!feed) return;
    const list = getUpdatesList();
    const isSuper = me?.username?.toLowerCase() === "ichat";
    feed.innerHTML = list.map(u => `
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
    if (me?.username?.toLowerCase() !== "ichat") return;
    const title = document.getElementById("upd-title").value.trim();
    const text = document.getElementById("upd-text").value.trim();
    if (!title || !text) return;
    const list = getUpdatesList();
    list.unshift({ id: Date.now(), title, date: new Date().toLocaleDateString("ru-RU"), text });
    localStorage.setItem(CACHE_PREFIX + "changelog", JSON.stringify(list));
    document.getElementById("upd-title").value = "";
    document.getElementById("upd-text").value = "";
    renderUpdates();
}

function deleteUpdate(id) {
    if (me?.username?.toLowerCase() !== "ichat") return;
    localStorage.setItem(CACHE_PREFIX + "changelog", JSON.stringify(getUpdatesList().filter(u => u.id !== id)));
    renderUpdates();
}
async function loadChats() {
    chats = await api("GET", "/api/chats");
    renderChatList();
    if (activeChatId) renderHeader();
    const totalUnread = chats.reduce((s, c) => s + (c.unread || 0), 0);
    const badge = document.getElementById("dock-badge");
    badge.style.display = totalUnread > 0 ? "inline-block" : "none";
    badge.textContent = totalUnread > 99 ? "99+" : totalUnread;
}

function onSearch() { clearTimeout(searchTimer); searchTimer = setTimeout(renderChatList, 250); }

async function renderChatList() {
    const list = document.getElementById("chat-list");
    const q = document.getElementById("search-input").value.trim();
    list.innerHTML = "";
    const needle = q.replace(/^@/, "").toLowerCase();
    const filtered = q ? chats.filter(c => c.title.toLowerCase().includes(needle) || c.peer?.username.includes(needle)) : chats;

    filtered.forEach(c => {
        const item = document.createElement("div");
        item.className = "chat-item" + (c.id === activeChatId ? " active" : "");
        item.onclick = () => openChat(c.id);

        const last = c.last_message;
        let preview = c.type === "dm" ? "Напишите первым" : `${c.member_count || 0} участников`;
        if (last) preview = last.deleted ? "Сообщение удалено" : (last.text || (last.has_image ? "📷 Фото" : ""));

        const avaUrl = c.type === "dm" && c.peer ? c.peer.avatar_url : c.avatar_url;
        const letter = (c.title && c.title[0]) ? c.title[0].toUpperCase() : "#";
        item.innerHTML = `
            <div class="ava">${avaUrl ? `<img src="${avaUrl}" loading="lazy">` : letter}</div>
            <div class="chat-meta">
                <div class="chat-top">
                    <span class="chat-name"></span>
                    ${c.unread > 0 ? `<span class="unread-pill">${c.unread}</span>` : ""}
                </div>
                <div class="chat-prev"></div>
            </div>
        `;
        item.querySelector(".chat-name").textContent = c.title;
        item.querySelector(".chat-prev").textContent = preview;
        list.appendChild(item);
    });

    if (needle.length >= 2) {
        try {
            const users = await api("GET", "/api/users/search?q=" + encodeURIComponent(needle));
            const knownIds = new Set(chats.filter(c => c.type === "dm" && c.peer).map(c => c.peer.id));
            users.filter(u => !knownIds.has(u.id)).forEach(u => list.appendChild(buildUserRow(u)));
        } catch {}
    }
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
    item.innerHTML = `
        <div class="ava">${u.avatar_url ? `<img src="${u.avatar_url}" loading="lazy">` : letter}</div>
        <div class="chat-meta">
            <div class="chat-name"></div>
            <div class="chat-prev">@${u.username}</div>
        </div>
    `;
    item.querySelector(".chat-name").textContent = u.display_name;
    return item;
}

function searchPeopleTab() {
    clearTimeout(peopleTimer);
    peopleTimer = setTimeout(async () => {
        const q = document.getElementById("people-search").value.trim().replace(/^@/, "");
        const box = document.getElementById("people-list");
        if (!q) { box.innerHTML = `<div class="empty-hint">Введите @юзернейм сверху, чтобы найти друзей</div>`; return; }
        try {
            const users = await api("GET", "/api/users/search?q=" + encodeURIComponent(q));
            box.innerHTML = "";
            if (!users.length) { box.innerHTML = `<div class="empty-hint">Никого не найдено</div>`; return; }
            users.forEach(u => box.appendChild(buildUserRow(u)));
        } catch {}
    }, 250);
}
async function openChat(chatId) {
    activeChatId = chatId;
    document.getElementById("app-screen").classList.add("in-chat");
    document.getElementById("empty-pane").style.display = "none";
    document.getElementById("conv-pane").style.display = "flex";
    cancelCtx(); clearAttach();

    const chatObj = chats.find(c => c.id === chatId);
    peerLastReadId = chatObj?.peer_last_read_id || 0;
    renderHeader();
    renderChatList();

    // Показываем из кэша только если этот чат уже ранее загружался
    const cachedMsgs = CacheStore.get("msgs_" + chatId);
    if (cachedMsgs && cachedMsgs.length > 0) {
        messages = cachedMsgs;
        renderMessages(true);
    } else {
        messages = [];
        renderMessages(false);
    }

    const data = await api("GET", `/api/chats/${chatId}/messages`);
    const fresh = data.messages || [];
    hasMore = Boolean(data.has_more);
    peerLastReadId = Math.max(peerLastReadId, data.peer_last_read_id || 0);

    const isSame = cachedMsgs && JSON.stringify(cachedMsgs) === JSON.stringify(fresh.slice(-100));
    messages = fresh;
    if (fresh.length > 0) {
        CacheStore.saveChatMsgs(chatId, fresh);
    }
    if (!isSame) renderMessages(true);

    if (messages.length > 0) {
        const lastId = messages[messages.length - 1].id;
        if (chatObj && chatObj.unread > 0) {
            chatObj.unread = 0;
            renderChatList();
        }
        api("POST", `/api/chats/${chatId}/read`, { message_id: lastId }).catch(() => {});
    }
}

function closeChat() {
    activeChatId = null;
    document.getElementById("app-screen").classList.remove("in-chat");
    document.getElementById("conv-pane").style.display = "none";
    document.getElementById("empty-pane").style.display = "grid";
    renderChatList();
}

function renderHeader() {
    const chat = chats.find(c => c.id === activeChatId);
    if (!chat) return;
    const pin = document.getElementById("global-pin");
    if (pin) pin.style.display = chat.type === "global" ? "flex" : "none";

    document.getElementById("chat-title").textContent = chat.title;
    const avaUrl = chat.type === "dm" && chat.peer ? chat.peer.avatar_url : chat.avatar_url;
    setAva(document.getElementById("chat-ava"), avaUrl, chat.title);

    const sub = document.getElementById("chat-sub");
    const chatTypers = typingMap.get(chat.id);
    if (chatTypers && chatTypers.size > 0) {
        const names = Array.from(chatTypers.values()).map(v => v.name);
        sub.textContent = chat.type === "dm" ? "печатает..." : `${names.join(", ")} печатает...`;
        sub.className = "head-sub online";
    } else if (chat.type === "dm" && chat.peer) {
        const on = onlineSet.has(chat.peer.id);
        sub.textContent = on ? "в сети" : "@" + chat.peer.username;
        sub.className = on ? "head-sub online" : "head-sub";
    } else {
        const total = chat.member_count || 0;
        const onCnt = chat.online_count || 0;
        sub.textContent = onCnt > 0 ? `${total} участников, ${onCnt} в сети` : `${total} участников`;
        sub.className = onCnt > 0 ? "head-sub online" : "head-sub";
    }
}

async function loadOlder() {
    if (!activeChatId || !hasMore || messages.length === 0) return;
    const oldestId = messages[0].id;
    const data = await api("GET", `/api/chats/${activeChatId}/messages?before=${oldestId}`);
    messages = [...(data.messages || []), ...messages];
    hasMore = Boolean(data.has_more);
    renderMessages(false);
}
function renderMessages(scrollBottom = false) {
    document.getElementById("load-more-btn").style.display = hasMore ? "inline-block" : "none";
    const list = document.getElementById("msg-list");
    list.innerHTML = "";
    const chat = chats.find(c => c.id === activeChatId);

    messages.forEach(m => {
        const own = (m.sender?.id ?? m.sender_id) === me.id;
        const row = document.createElement("div");
        row.className = "msg-row " + (own ? "out" : "in");

        const bubble = document.createElement("div");
        bubble.className = "bubble";

        if (!own && chat?.type !== "dm" && m.sender) {
            const auth = document.createElement("div");
            auth.className = "b-author";
            auth.textContent = m.sender.display_name;
            bubble.appendChild(auth);
        }

        if (m.reply_to && !m.deleted) {
            const rep = document.createElement("div");
            rep.className = "b-reply";
            rep.textContent = m.reply_to.text || "Фото";
            bubble.appendChild(rep);
        }

        if (m.deleted) {
            const del = document.createElement("div");
            del.style.color = "var(--subtext)";
            del.textContent = "Сообщение удалено";
            bubble.appendChild(del);
        } else {
            if (m.image_url) {
                const img = document.createElement("img");
                img.src = m.image_url;
                img.loading = "lazy";
                img.decoding = "async";
                img.className = "b-img";
                img.onclick = () => {
                    document.getElementById("lightbox-img").src = m.image_url;
                    document.getElementById("lightbox").style.display = "flex";
                };
                bubble.appendChild(img);
            }
            if (m.text) {
                const txt = document.createElement("div");
                txt.textContent = m.text;
                bubble.appendChild(txt);
            }
            if (m._reactions && Object.keys(m._reactions).length > 0) {
                const rWrap = document.createElement("div");
                rWrap.className = "react-pills";
                for (const [em, cnt] of Object.entries(m._reactions)) {
                    const pill = document.createElement("span");
                    pill.className = "react-pill";
                    pill.textContent = `${em} ${cnt}`;
                    rWrap.appendChild(pill);
                }
                bubble.appendChild(rWrap);
            }
        }

        const timeStr = m.created_at ? new Date(m.created_at).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) : "";
        const meta = document.createElement("div");
        meta.className = "b-meta";
        const timeSpan = document.createElement("span");
        timeSpan.textContent = (m.edited_at && !m.deleted ? "изм. " : "") + timeStr;
        meta.appendChild(timeSpan);

        if (own && !m.deleted) {
            const tick = document.createElement("span");
            if (m._pending) tick.textContent = "⏳";
            else if (chat?.type !== "global" && typeof m.id === "number" && m.id <= peerLastReadId) {
                tick.textContent = "✓✓";
                tick.className = "tick-read";
            } else tick.textContent = "✓";
            meta.appendChild(tick);
        }

        bubble.appendChild(meta);
        row.appendChild(bubble);

        if (!m.deleted && !m._pending) {
            const acts = document.createElement("div");
            acts.className = "msg-actions";
            const repBtn = document.createElement("button");
            repBtn.textContent = "Ответить";
            repBtn.onclick = () => { editMsg = null; replyTo = m; showCtx("Ответ: " + (m.text || "Фото")); };
            acts.appendChild(repBtn);

            REACTIONS.forEach(em => {
                const rb = document.createElement("button");
                rb.textContent = em;
                rb.onclick = () => sendReaction(m.id, em);
                acts.appendChild(rb);
            });

            if (own && m.text) {
                const edBtn = document.createElement("button");
                edBtn.textContent = "Изменить";
                edBtn.onclick = () => { replyTo = null; editMsg = m; document.getElementById("msg-inp").value = m.text; showCtx("Редактирование"); };
                acts.appendChild(edBtn);
            }
            if (own || me.role === "admin") {
                const delBtn = document.createElement("button");
                delBtn.textContent = "Удалить";
                delBtn.onclick = async () => { await api("DELETE", `/api/messages/${m.id}`); openChat(activeChatId); };
                acts.appendChild(delBtn);
            }
            row.appendChild(acts);
        }
        list.appendChild(row);
    });

    if (scrollBottom) {
        const sc = document.getElementById("msg-scroll");
        sc.scrollTop = sc.scrollHeight;
    }
}
function initEmojiPicker() {
    document.getElementById("emoji-pop").innerHTML = EMOJIS.map(em => `<span onclick="insertEmoji('${em}')">${em}</span>`).join("");
}
function toggleEmojiPicker() {
    const pop = document.getElementById("emoji-pop");
    pop.style.display = pop.style.display === "none" ? "flex" : "none";
}
function insertEmoji(em) { const inp = document.getElementById("msg-inp"); inp.value += em; inp.focus(); }
function showCtx(text) { document.getElementById("ctx-text").textContent = text; document.getElementById("ctx-bar").style.display = "flex"; document.getElementById("msg-inp").focus(); }
function cancelCtx() { replyTo = null; editMsg = null; document.getElementById("ctx-bar").style.display = "none"; }

function onFileSelect(e) {
    const f = e.target.files[0];
    if (!f) return;
    attachFile = f;
    document.getElementById("attach-name").textContent = "📎 " + f.name;
    document.getElementById("attach-bar").style.display = "flex";
}
function handlePasteImage(e) {
    if (!activeChatId || !e.clipboardData) return;
    for (const item of e.clipboardData.items) {
        if (item.type.startsWith("image/")) {
            const f = item.getAsFile();
            if (f) {
                attachFile = f;
                document.getElementById("attach-name").textContent = "📎 Скриншот из буфера";
                document.getElementById("attach-bar").style.display = "flex";
            }
        }
    }
}
function clearAttach() { attachFile = null; document.getElementById("file-inp").value = ""; document.getElementById("attach-bar").style.display = "none"; }

function sendTypingEvent() {
    if (ws?.readyState === WebSocket.OPEN && activeChatId && Date.now() - lastTypingSent > 2500) {
        lastTypingSent = Date.now();
        ws.send(JSON.stringify({ type: "typing", chat_id: activeChatId, display_name: me.display_name }));
    }
}

async function sendReaction(msgId, emoji) {
    const m = messages.find(x => x.id === msgId);
    if (m) {
        m._reactions = m._reactions || {};
        m._reactions[emoji] = (m._reactions[emoji] || 0) + 1;
        renderMessages(false);
    }
    api("POST", `/api/messages/${msgId}/react`, { emoji }).catch(() => {});
}

async function sendMessage(e) {
    e.preventDefault();
    if (!activeChatId) return;
    const inp = document.getElementById("msg-inp");
    const text = inp.value.trim();
    if (!text && !attachFile) return;
    document.getElementById("emoji-pop").style.display = "none";

    if (editMsg) {
        const targetId = editMsg.id;
        inp.value = ""; cancelCtx();
        try { await api("PATCH", `/api/messages/${targetId}`, { text }); openChat(activeChatId); }
        catch (err) { alert(err.message); }
        return;
    }

    const fileToUpload = attachFile, replySnapshot = replyTo, targetChatId = activeChatId;
    const tempId = "tmp_" + Date.now() + "_" + Math.random();
    const previewUrl = fileToUpload ? URL.createObjectURL(fileToUpload) : "";
    inp.value = ""; cancelCtx(); clearAttach();

    messages.push({
        id: tempId, chat_id: targetChatId,
        sender: { id: me.id, username: me.username, display_name: me.display_name, avatar_url: me.avatar_url },
        text, image_url: previewUrl,
        reply_to: replySnapshot ? { id: replySnapshot.id, text: replySnapshot.text } : null,
        created_at: new Date().toISOString(), edited_at: null, deleted: false, _pending: true
    });
    renderMessages(true);

    try {
        let image_url = "";
        if (fileToUpload) {
            const fd = new FormData();
            fd.append("file", fileToUpload);
            const up = await api("POST", "/api/upload/image", fd, true);
            image_url = up.image_url || "";
        }
        const realMsg = await api("POST", `/api/chats/${targetChatId}/messages`, {
            text, image_url, reply_to_id: replySnapshot ? replySnapshot.id : null
        });
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        const idx = messages.findIndex(m => m.id === tempId);
        if (idx !== -1) {
            if (messages.some(m => m.id === realMsg.id)) messages.splice(idx, 1);
            else messages[idx] = realMsg;
        } else if (!messages.some(m => m.id === realMsg.id)) messages.push(realMsg);

        CacheStore.saveChatMsgs(targetChatId, [realMsg]);
        if (activeChatId === targetChatId) renderMessages(false);
        loadChats();
    } catch (err) {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        messages = messages.filter(m => m.id !== tempId);
        if (activeChatId === targetChatId) renderMessages(false);
        alert("Не удалось отправить: " + err.message);
    }
}
function connectWS() {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    ws = new WebSocket(`${scheme}://${location.host}/ws`);
    ws.onopen = () => {
        document.getElementById("ws-pill")?.classList.remove("off");
        setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send('{"type":"ping"}'), 25000);
    };
    ws.onclose = () => document.getElementById("ws-pill")?.classList.add("off");
    ws.onmessage = async e => {
        const ev = JSON.parse(e.data);
        if (ev.type === "presence") {
            if (ev.online_ids) onlineSet = new Set(ev.online_ids);
            else if (ev.user_id != null) ev.online ? onlineSet.add(ev.user_id) : onlineSet.delete(ev.user_id);
            renderHeader();
        } else if (ev.type === "typing" && ev.user_id !== me.id) {
            if (!typingMap.has(ev.chat_id)) typingMap.set(ev.chat_id, new Map());
            const chatTypers = typingMap.get(ev.chat_id);
            if (chatTypers.has(ev.user_id)) clearTimeout(chatTypers.get(ev.user_id).timer);
            const typerName = ev.display_name || ev.username || "Кто-то";
            const timer = setTimeout(() => {
                chatTypers.delete(ev.user_id);
                if (ev.chat_id === activeChatId) renderHeader();
            }, 3200);
            chatTypers.set(ev.user_id, { name: typerName, timer });
            if (ev.chat_id === activeChatId) renderHeader();
        } else if (ev.type === "read" && ev.user_id !== me.id) {
            if (ev.chat_id === activeChatId) {
                peerLastReadId = Math.max(peerLastReadId, ev.message_id || 0);
                renderMessages(false);
            }
        } else if (ev.type === "message_react" && ev.user_id !== me.id) {
            if (ev.chat_id === activeChatId) {
                const m = messages.find(x => x.id === ev.message_id);
                if (m) {
                    m._reactions = m._reactions || {};
                    m._reactions[ev.emoji] = (m._reactions[ev.emoji] || 0) + 1;
                    renderMessages(false);
                }
            }
        } else if (ev.type === "message_new" && ev.message) {
            if (ev.message.sender?.id !== me.id) showPushNotify(ev.message);
            // Кэшируем новое сообщение ТОЛЬКО если этот чат уже открыт или ранее загружался
            if (ev.message.chat_id === activeChatId) {
                const pendingIdx = messages.findIndex(m => m._pending && m.text === ev.message.text);
                if (pendingIdx !== -1) { messages[pendingIdx] = ev.message; renderMessages(false); }
                else if (!messages.some(m => m.id === ev.message.id)) {
                    messages.push(ev.message);
                    renderMessages(true);
                    if (ev.message.sender?.id !== me.id) {
                        api("POST", `/api/chats/${activeChatId}/read`, { message_id: ev.message.id }).catch(() => {});
                    }
                }
                CacheStore.saveChatMsgs(activeChatId, [ev.message]);
            } else if (CacheStore.get("msgs_" + ev.message.chat_id)) {
                CacheStore.saveChatMsgs(ev.message.chat_id, [ev.message]);
            }
            loadChats();
        } else if ((ev.type === "message_edited" || ev.type === "message_deleted") && (ev.chat_id === activeChatId || ev.message?.chat_id === activeChatId)) {
            openChat(activeChatId);
        } else if (ev.type === "chat_new" || ev.type === "chat_updated" || ev.type === "chat_removed") {
            loadChats();
        } else if (ev.type === "account_status" && me.username?.toLowerCase() !== "ichat") {
            me.status = ev.status; CacheStore.set("me", me); paintMe();
            if (ev.status === "banned") { CacheStore.clearSession(); location.reload(); }
        } else if (ev.type === "role_changed") {
            me.role = me.username?.toLowerCase() === "ichat" ? "admin" : ev.role;
            CacheStore.set("me", me); paintMe();
        }
    };
}

async function uploadAvatar(e) {
    const f = e.target.files[0];
    if (!f) return;
    try {
        const fd = new FormData(); fd.append("file", f);
        me = await api("POST", "/api/me/avatar", fd, true);
        CacheStore.set("me", me); paintMe();
    } catch (err) { alert(err.message); }
}

async function saveProfile() {
    try {
        me = await api("PATCH", "/api/me", {
            display_name: document.getElementById("edit-display").value.trim(),
            username: document.getElementById("edit-username").value.trim()
        });
        const bioVal = document.getElementById("edit-bio")?.value.trim() || "";
        localStorage.setItem(CACHE_PREFIX + "bio_" + me.id, bioVal);
        CacheStore.set("me", me); paintMe(); alert("Профиль обновлён!");
    } catch (err) { alert(err.message); }
}

async function logout() {
    CacheStore.clearSession();
    await api("POST", "/api/auth/logout").catch(() => {});
    location.reload();
}
function showModalBox(title, maxWidth = "450px") {
    const bg = document.getElementById("modal-bg");
    bg.style.zIndex = "9999"; bg.style.display = "flex";
    const card = bg.querySelector(".modal-card");
    if (card) card.style.maxWidth = maxWidth;
    document.getElementById("modal-title").textContent = title;
}
function closeModal() { document.getElementById("modal-bg").style.display = "none"; }

function openGroupModal() {
    showModalBox("Новая группа", "450px");
    document.getElementById("modal-body").innerHTML = `
        <input id="grp-title" type="text" placeholder="Название группы" maxlength="60">
        <input id="grp-users" type="text" placeholder="Участники через запятую (@user1, @user2)">
        <button class="btn-accent" onclick="createGroup()">Создать группу</button>
    `;
}
async function createGroup() {
    const title = document.getElementById("grp-title").value.trim();
    const usernames = document.getElementById("grp-users").value.split(",").map(s => s.trim()).filter(Boolean);
    if (!title) return;
    try {
        const chat = await api("POST", "/api/chats/group", { title, usernames });
        closeModal(); switchDock("chats"); await loadChats(); openChat(chat.id);
    } catch (err) { alert(err.message); }
}

async function openChatInfo() {
    const chat = chats.find(c => c.id === activeChatId);
    if (!chat) return;
    showModalBox(chat.title, "450px");
    const body = document.getElementById("modal-body");
    body.innerHTML = `<div class="empty-hint">Загрузка участников...</div>`;
    try {
        const full = await api("GET", `/api/chats/${chat.id}`);
        const subText = full.type === "dm" && full.peer
            ? "@" + full.peer.username
            : `${full.member_count || 0} участников (${full.online_count || 0} в сети)`;
        const membersHtml = (full.members || []).map(m =>
            `<div class="admin-card" style="padding:8px 12px"><div class="chat-top"><b>${m.display_name} (@${m.username})</b><span style="color:${m.online ? 'var(--ok)' : 'var(--subtext)'};font-size:12px">${m.online ? '● в сети' : 'офлайн'}</span></div></div>`
        ).join("");
        const leaveBtn = full.type === "group" ? `<button class="btn-danger-full" onclick="leaveCurrentGroup()">Покинуть группу</button>` : "";
        body.innerHTML = `<div style="color:var(--subtext)">${subText}</div>${membersHtml}${leaveBtn}`;
    } catch {
        body.innerHTML = `<div style="color:var(--subtext)">${chat.member_count || 0} участников</div>`;
    }
}
async function leaveCurrentGroup() {
    if (!activeChatId) return;
    await api("DELETE", `/api/chats/${activeChatId}/members/me`);
    closeModal(); closeChat(); loadChats();
}

async function openAdminModal(tab = adminTab) {
    adminTab = tab;
    showModalBox("🛡️ Центр управления iChat", "640px");
    document.getElementById("modal-body").innerHTML = `
        <div class="seg-tabs" style="margin-bottom:8px">
            <button class="${adminTab === 'users' ? 'active' : ''}" onclick="openAdminModal('users')">👥 Пользователи</button>
            <button class="${adminTab === 'ips' ? 'active' : ''}" onclick="openAdminModal('ips')">🌐 Бан-лист IP</button>
        </div>
        <div id="admin-content"><div class="empty-hint">Загрузка данных...</div></div>
    `;
    if (adminTab === "users") await renderAdminUsers(); else await renderAdminIps();
}
async function renderAdminUsers() {
    const box = document.getElementById("admin-content");
    try {
        const users = await api("GET", "/api/admin/users?q=" + encodeURIComponent(adminQuery));
        const onlineCnt = users.filter(u => u.online).length;
        const bannedCnt = users.filter(u => u.status === "banned").length;

        const statsHtml = `
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px;text-align:center">
                <div class="admin-card"><b>${users.length}</b><span style="font-size:11px;color:var(--subtext)">Всего</span></div>
                <div class="admin-card"><b style="color:var(--ok)">${onlineCnt}</b><span style="font-size:11px;color:var(--subtext)">В сети</span></div>
                <div class="admin-card"><b style="color:var(--danger)">${bannedCnt}</b><span style="font-size:11px;color:var(--subtext)">В бане</span></div>
            </div>
            <input id="adm-search-inp" type="text" value="${adminQuery}" placeholder="🔍 Поиск по имени или @username..." style="margin-bottom:10px" oninput="onAdminSearch(this.value)">
        `;

        const cardsHtml = users.map(u => {
            const isMe = u.id === me.id;
            const isSuper = u.username?.toLowerCase() === "ichat";
            const onlineDot = u.online ? `<span style="color:var(--ok);font-size:11px">● в сети</span>` : `<span style="color:var(--subtext);font-size:11px">○ офлайн</span>`;
            const roleBadge = isSuper
                ? `<span style="background:#f5a623;color:#000;font-weight:800;font-size:10px;padding:2px 6px;border-radius:6px;margin-left:6px">👑 ГЛАВНЫЙ АДМИН</span>`
                : (u.role === "admin" ? `<span style="background:var(--accent);color:#000;font-size:10px;padding:2px 6px;border-radius:6px;margin-left:6px">ADMIN</span>` : "");
            const stBadge = u.status === "frozen" ? `<span style="color:#60a5fa;font-size:12px">❄️ Заморожен</span>`
                : (u.status === "banned" ? `<span style="color:var(--danger);font-size:12px">⛔ Забанен</span>` : `<span style="color:var(--ok);font-size:12px">🟢 Активен</span>`);

            const controls = (isMe || isSuper) ? `<div style="font-size:11px;color:var(--subtext)">${isSuper ? "Неприкасаемый главный администратор" : "Это ваш аккаунт"}</div>` : `
                <div class="admin-btns" style="margin-top:4px">
                    <button class="btn-ghost" onclick="admToggleRole(${u.id}, '${u.role === 'admin' ? 'user' : 'admin'}')">${u.role === "admin" ? "⬇️ Снять админа" : "👑 Сделать админом"}</button>
                    <button class="btn-ghost" onclick="admSetStatus(${u.id}, '${u.status === 'frozen' ? 'active' : 'frozen'}')">${u.status === "frozen" ? "☀️ Разморозить" : "❄️ Заморозить"}</button>
                    <button class="btn-danger-sm" onclick="admSetStatus(${u.id}, '${u.status === 'banned' ? 'active' : 'banned'}')">${u.status === "banned" ? "✅ Разбанить" : "⛔ Бан"}</button>
                    ${u.last_ip ? `<button class="btn-danger-sm" onclick="admQuickBanIp('${u.last_ip}', '${u.username}')">🌐 Бан IP (${u.last_ip})</button>` : ""}
                </div>
            `;
            const letter = (u.display_name && u.display_name[0]) ? u.display_name[0].toUpperCase() : "U";
            return `
                <div class="admin-card" style="margin-bottom:8px">
                    <div style="display:flex;align-items:center;gap:10px">
                        <div class="ava" style="width:38px;height:38px;font-size:15px">${u.avatar_url ? `<img src="${u.avatar_url}">` : letter}</div>
                        <div style="flex:1;min-width:0">
                            <div class="chat-top"><span><b>${u.display_name}</b> <span style="color:var(--subtext)">@${u.username}</span>${roleBadge}</span>${stBadge}</div>
                            <div style="font-size:11.5px;color:var(--subtext);display:flex;justify-content:space-between;margin-top:2px"><span>ID: #${u.id} • IP: ${u.last_ip || "неизвестен"}</span>${onlineDot}</div>
                        </div>
                    </div>
                    ${controls}
                </div>
            `;
        }).join("");

        box.innerHTML = statsHtml + (cardsHtml || `<div class="empty-hint">Пользователи не найдены</div>`);
        const inp = document.getElementById("adm-search-inp");
        if (inp && adminQuery) { inp.focus(); inp.setSelectionRange(adminQuery.length, adminQuery.length); }
    } catch (err) { box.innerHTML = `<div class="err-msg">${err.message}</div>`; }
}

function onAdminSearch(val) { adminQuery = val; clearTimeout(admSearchTimer); admSearchTimer = setTimeout(renderAdminUsers, 250); }
async function admSetStatus(id, status) { try { await api("POST", `/api/admin/users/${id}/status`, { status }); renderAdminUsers(); } catch (err) { alert(err.message); } }
async function admToggleRole(id, role) { try { await api("POST", `/api/admin/users/${id}/role`, { role }); renderAdminUsers(); } catch (err) { alert(err.message); } }
async function admQuickBanIp(ip, username) {
    const reason = prompt(`Причина блокировки IP ${ip} (@${username}):`, "Нарушение правил");
    if (reason === null) return;
    try { await api("POST", "/api/admin/ips", { ip, reason }); alert(`IP ${ip} заблокирован!`); } catch (err) { alert(err.message); }
}

async function renderAdminIps() {
    const box = document.getElementById("admin-content");
    try {
        const ips = await api("GET", "/api/admin/ips");
        const formHtml = `
            <div class="admin-card" style="margin-bottom:12px">
                <div class="card-label">Заблокировать IP вручную</div>
                <div style="display:flex;gap:8px;flex-wrap:wrap">
                    <input id="ban-ip-val" type="text" placeholder="Например: 192.168.1.1" style="flex:1;min-width:140px">
                    <input id="ban-ip-reason" type="text" placeholder="Причина" style="flex:1;min-width:140px">
                    <button class="btn-accent small" onclick="admManualBanIp()">Забанить</button>
                </div>
            </div>
        `;
        const listHtml = ips.length ? ips.map(b => `
            <div class="admin-card" style="margin-bottom:8px">
                <div class="chat-top"><b>🌐 ${b.ip}</b><button class="btn-ghost" onclick="admUnbanIp('${b.ip}')">Снять бан</button></div>
                <div style="font-size:12px;color:var(--subtext)">Причина: ${b.reason || "Не указана"} • ${b.banned_at ? new Date(b.banned_at).toLocaleString("ru-RU") : ""}</div>
            </div>
        `).join("") : `<div class="empty-hint">Список заблокированных IP пуст</div>`;
        box.innerHTML = formHtml + listHtml;
    } catch (err) { box.innerHTML = `<div class="err-msg">${err.message}</div>`; }
}

async function admManualBanIp() {
    const ip = document.getElementById("ban-ip-val").value.trim();
    const reason = document.getElementById("ban-ip-reason").value.trim();
    if (!ip) return;
    try { await api("POST", "/api/admin/ips", { ip, reason }); renderAdminIps(); } catch (err) { alert(err.message); }
}
async function admUnbanIp(ip) {
    try { await api("DELETE", `/api/admin/ips/${encodeURIComponent(ip)}`); renderAdminIps(); } catch (err) { alert(err.message); }
}

/* ==================== ОБНОВЛЕНИЕ v3.2.1: MINECRAFT-ШРИФТ, СЖАТИЕ ФОТО И TELEGRAM-ГС ==================== */

// 1. Встроенный шрифт Minecraft и поддержка лесной темы
if (typeof PRESET_FONTS !== "undefined") {
    PRESET_FONTS.minecraft = {
        label: "Minecraft (Пиксельный)",
        css: "'Press Start 2P', monospace"
    };
}

const _origApplyPresetFont = applyPresetFont;
applyPresetFont = function(key) {
    _origApplyPresetFont(key);
    if (key === "minecraft") {
        document.documentElement.style.setProperty("--msg-size", "12px");
        document.body.style.fontSize = "12px";
        document.body.style.letterSpacing = "-0.3px";
    } else {
        document.documentElement.style.setProperty("--msg-size", "15px");
        document.body.style.fontSize = "";
        document.body.style.letterSpacing = "";
    }
};
if (localStorage.getItem(CACHE_PREFIX + "font_preset") === "minecraft") {
    applyPresetFont("minecraft");
}

const _origApplySiteTheme = applySiteTheme;
applySiteTheme = function(themeName, resetOverrides = true) {
    _origApplySiteTheme(themeName, resetOverrides);
    if (themeName === "forest-mist") {
        const meta = document.getElementById("meta-theme-color");
        if (meta) meta.setAttribute("content", "#07130e");
    }
};

// 2. Автосжатие тяжёлых картинок перед отправкой (защита от ошибки 413 Content Too Large)
function compressImageFile(file, maxSide = 1440, quality = 0.84) {
    return new Promise(resolve => {
        if (!file || !file.type.startsWith("image/") || file.type === "image/gif" || file.size < 450 * 1024) {
            return resolve(file);
        }
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
            URL.revokeObjectURL(url);
            let { width, height } = img;
            if (width > maxSide || height > maxSide) {
                if (width > height) {
                    height = Math.round((height * maxSide) / width);
                    width = maxSide;
                } else {
                    width = Math.round((width * maxSide) / height);
                    height = maxSide;
                }
            }
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext("2d");
            ctx.drawImage(img, 0, 0, width, height);
            canvas.toBlob(blob => {
                if (!blob || blob.size >= file.size) return resolve(file);
                const cleanName = (file.name || "photo").replace(/\.[^.]+$/, "") + ".jpg";
                resolve(new File([blob], cleanName, { type: "image/jpeg" }));
            }, "image/jpeg", quality);
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve(file);
        };
        img.src = url;
    });
}

const _origApi = api;
api = async function(method, url, body = null, isForm = false) {
    if (url === "/api/upload/image" && isForm && body instanceof FormData) {
        const rawFile = body.get("file");
        if (rawFile instanceof File) {
            const compressed = await compressImageFile(rawFile);
            body.set("file", compressed, compressed.name);
        }
    }
    return _origApi(method, url, body, isForm);
};

// 3. Голосовые сообщения в стиле Telegram (таймер, отмена и кастомный волновой плеер)
let mediaRecorder = null;
let audioChunks = [];
let isRecordingVoice = false;
let voiceCanceled = false;
let voiceTimerInterval = null;
let voiceStartTime = 0;

function formatAudioTime(sec) {
    if (!isFinite(sec) || sec < 0) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? "0" : ""}${s}`;
}

function setRecordingUI(active) {
    const recBar = document.getElementById("voice-rec-bar");
    const compRow = document.getElementById("composer-row");
    const timerEl = document.getElementById("voice-rec-timer");
    if (recBar) recBar.style.display = active ? "flex" : "none";
    if (compRow) compRow.style.display = active ? "none" : "flex";

    clearInterval(voiceTimerInterval);
    if (active) {
        voiceStartTime = Date.now();
        if (timerEl) timerEl.textContent = "0:00";
        voiceTimerInterval = setInterval(() => {
            const elapsed = Math.floor((Date.now() - voiceStartTime) / 1000);
            if (timerEl) timerEl.textContent = formatAudioTime(elapsed);
            if (elapsed >= 180) toggleVoiceRecord();
        }, 250);
    }
}

function cancelVoiceRecord() {
    if (!isRecordingVoice || !mediaRecorder) return;
    voiceCanceled = true;
    isRecordingVoice = false;
    setRecordingUI(false);
    mediaRecorder.stop();
}
async function toggleVoiceRecord() {
    if (!activeChatId) return;

    if (isRecordingVoice && mediaRecorder) {
        voiceCanceled = false;
        isRecordingVoice = false;
        setRecordingUI(false);
        mediaRecorder.stop();
        return;
    }

    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        audioChunks = [];
        voiceCanceled = false;
        const mime = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
        mediaRecorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);

        mediaRecorder.ondataavailable = e => {
            if (e.data && e.data.size > 0) audioChunks.push(e.data);
        };

        mediaRecorder.onstop = async () => {
            stream.getTracks().forEach(t => t.stop());
            if (voiceCanceled || !audioChunks.length) return;

            const ext = (mediaRecorder.mimeType || "").includes("ogg") ? "ogg" : "webm";
            const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType || "audio/webm" });
            if (blob.size < 600) return;

            const targetChatId = activeChatId;
            const tempId = "tmp_v_" + Date.now();
            const localUrl = URL.createObjectURL(blob);

            messages.push({
                id: tempId, chat_id: targetChatId,
                sender: { id: me.id, username: me.username, display_name: me.display_name, avatar_url: me.avatar_url },
                text: "[voice]" + localUrl, image_url: "", reply_to: null,
                created_at: new Date().toISOString(), edited_at: null, deleted: false, _pending: true
            });
            renderMessages(true);

            try {
                const fd = new FormData();
                fd.append("file", blob, `voice_${Date.now()}.${ext}`);
                const up = await _origApi("POST", "/api/upload/voice", fd, true);
                const voiceUrl = up.voice_url;
                if (!voiceUrl) throw new Error("Сервер не вернул ссылку на аудио");

                const realMsg = await _origApi("POST", `/api/chats/${targetChatId}/messages`, {
                    text: "[voice]" + voiceUrl, image_url: "", reply_to_id: null
                });
                URL.revokeObjectURL(localUrl);
                const idx = messages.findIndex(m => m.id === tempId);
                if (idx !== -1) {
                    if (messages.some(m => m.id === realMsg.id)) messages.splice(idx, 1);
                    else messages[idx] = realMsg;
                }
                CacheStore.saveChatMsgs(targetChatId, [realMsg]);
                if (activeChatId === targetChatId) renderMessages(false);
                loadChats();
            } catch (err) {
                URL.revokeObjectURL(localUrl);
                messages = messages.filter(m => m.id !== tempId);
                if (activeChatId === targetChatId) renderMessages(false);
                alert("Ошибка отправки голосового: " + err.message);
            }
        };

        mediaRecorder.start();
        isRecordingVoice = true;
        setRecordingUI(true);
    } catch {
        alert("Нет доступа к микрофону. Разрешите доступ в настройках браузера.");
    }
}

function buildWaveBars(seedStr) {
    let hash = 0;
    for (let i = 0; i < seedStr.length; i++) hash = ((hash << 5) - hash) + seedStr.charCodeAt(i);
    const bars = [];
    for (let i = 0; i < 28; i++) {
        const val = Math.abs(Math.sin(hash + i * 1.7));
        const h = Math.max(22, Math.round(val * 100));
        bars.push(`<span class="tg-voice-bar" style="height:${h}%"></span>`);
    }
    return bars.join("");
}

let activeVoiceAudio = null;
let activeVoiceBtn = null;

function initTelegramVoicePlayers() {
    document.querySelectorAll("#msg-list .bubble div").forEach(el => {
        const val = el.textContent || "";
        if (!val.startsWith("[voice]")) return;
        const url = val.slice(7).trim();

        el.innerHTML = `
            <div class="tg-voice-box">
                <button type="button" class="tg-voice-play" aria-label="Воспроизвести">▶</button>
                <div class="tg-voice-body">
                    <div class="tg-voice-wave">${buildWaveBars(url)}</div>
                    <span class="tg-voice-time">Голосовое • 0:00</span>
                </div>
                <audio preload="metadata" src="${url}"></audio>
            </div>
        `;

        const box = el.querySelector(".tg-voice-box");
        const audio = box.querySelector("audio");
        const playBtn = box.querySelector(".tg-voice-play");
        const timeEl = box.querySelector(".tg-voice-time");
        const waveEl = box.querySelector(".tg-voice-wave");
        const bars = Array.from(waveEl.querySelectorAll(".tg-voice-bar"));

        audio.addEventListener("loadedmetadata", () => {
            if (isFinite(audio.duration)) timeEl.textContent = formatAudioTime(audio.duration);
        });

        audio.addEventListener("timeupdate", () => {
            if (!isFinite(audio.duration) || audio.duration <= 0) return;
            const ratio = audio.currentTime / audio.duration;
            const activeCount = Math.round(ratio * bars.length);
            bars.forEach((b, idx) => b.classList.toggle("played", idx < activeCount));
            timeEl.textContent = `${formatAudioTime(audio.currentTime)} / ${formatAudioTime(audio.duration)}`;
        });

        audio.addEventListener("ended", () => {
            playBtn.textContent = "▶";
            bars.forEach(b => b.classList.remove("played"));
            if (isFinite(audio.duration)) timeEl.textContent = formatAudioTime(audio.duration);
            if (activeVoiceAudio === audio) { activeVoiceAudio = null; activeVoiceBtn = null; }
        });

        playBtn.addEventListener("click", () => {
            if (activeVoiceAudio && activeVoiceAudio !== audio) {
                activeVoiceAudio.pause();
                if (activeVoiceBtn) activeVoiceBtn.textContent = "▶";
            }
            if (audio.paused) {
                audio.play();
                playBtn.textContent = "⏸";
                activeVoiceAudio = audio;
                activeVoiceBtn = playBtn;
            } else {
                audio.pause();
                playBtn.textContent = "▶";
            }
        });

        waveEl.addEventListener("click", e => {
            if (!isFinite(audio.duration) || audio.duration <= 0) return;
            const rect = waveEl.getBoundingClientRect();
            const clickRatio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            audio.currentTime = clickRatio * audio.duration;
        });
    });
}

const _origRenderMessagesV321 = renderMessages;
renderMessages = function(scrollBottom = false) {
    _origRenderMessagesV321(scrollBottom);
    initTelegramVoicePlayers();
};

const _origRenderChatListV321 = renderChatList;
renderChatList = async function() {
    await _origRenderChatListV321();
    document.querySelectorAll("#chat-list .chat-prev").forEach(el => {
        if ((el.textContent || "").startsWith("[voice]")) {
            el.textContent = "🎤 Голосовое сообщение";
        }
    });
};
/* ==================== ОБНОВЛЕНИЕ v3.5: НАТИВНЫЙ МОБИЛЬНЫЙ ДВИЖОК ==================== */

// 1. Точная подстройка высоты под экранную клавиатуру на телефонах (visualViewport)
(function initMobileViewport() {
    function syncViewportHeight() {
        const vv = window.visualViewport;
        const h = vv ? vv.height : window.innerHeight;
        document.documentElement.style.setProperty("--vvh", `${h}px`);

        if (vv && vv.offsetTop > 0) {
            window.scrollTo(0, 0);
        }
        if (activeChatId) {
            const sc = document.getElementById("msg-scroll");
            if (sc && sc.scrollHeight - sc.scrollTop - sc.clientHeight < 140) {
                sc.scrollTop = sc.scrollHeight;
            }
        }
    }

    syncViewportHeight();
    if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", syncViewportHeight);
        window.visualViewport.addEventListener("scroll", syncViewportHeight);
    }
    window.addEventListener("resize", syncViewportHeight);
})();

// 2. Свайп вправо для закрытия активного чата (как в нативном Telegram)
(function initSwipeToBack() {
    const stage = document.querySelector(".chat-stage");
    if (!stage) return;

    let startX = 0;
    let startY = 0;
    let deltaX = 0;
    let isSwiping = false;

    stage.addEventListener("touchstart", e => {
        if (window.innerWidth > 760 || !activeChatId || e.touches.length !== 1) return;
        const touch = e.touches[0];
        // Начинаем жест, если палец коснулся в левой зоне экрана (до 60px от края)
        if (touch.clientX <= 60) {
            startX = touch.clientX;
            startY = touch.clientY;
            deltaX = 0;
            isSwiping = true;
            stage.style.transition = "none";
        }
    }, { passive: true });

    stage.addEventListener("touchmove", e => {
        if (!isSwiping) return;
        const touch = e.touches[0];
        const dx = touch.clientX - startX;
        const dy = Math.abs(touch.clientY - startY);

        // Если пользователь скроллит ленту вверх/вниз — отменяем свайп назад
        if (dy > Math.abs(dx) && dx < 20) {
            isSwiping = false;
            stage.style.transition = "";
            stage.style.transform = "";
            return;
        }

        if (dx > 0) {
            deltaX = dx;
            stage.style.transform = `translateX(${dx}px)`;
        }
    }, { passive: true });

    stage.addEventListener("touchend", () => {
        if (!isSwiping) return;
        isSwiping = false;
        stage.style.transition = "transform 0.2s ease-out";

        if (deltaX > 90) {
            stage.style.transform = "translateX(100%)";
            setTimeout(() => {
                closeChat();
                stage.style.transition = "";
                stage.style.transform = "";
            }, 190);
        } else {
            stage.style.transform = "";
        }
    });
})();

// 3. Автосжатие аватарок при загрузке с телефона
const _origApiV35 = api;
api = async function(method, url, body = null, isForm = false) {
    if (url === "/api/me/avatar" && isForm && body instanceof FormData) {
        const rawFile = body.get("file");
        if (rawFile instanceof File && typeof compressImageFile === "function") {
            const compressed = await compressImageFile(rawFile, 512, 0.86);
            body.set("file", compressed, compressed.name);
        }
    }
    return _origApiV35(method, url, body, isForm);
};
/* === ФИКС ОТОБРАЖЕНИЯ АВАТАРОК НА ТЕЛЕФОНАХ (С АВТО-ПОВТОРОМ ПРИ ПРОБУЖДЕНИИ СЕРВЕРА) === */
function fixMobileAvatars() {
    document.querySelectorAll(".ava img, .dock-circle img").forEach(img => {
        if (img.hasAttribute("loading")) {
            img.removeAttribute("loading");
        }
        if (!img.dataset.errBound) {
            img.dataset.errBound = "1";
            img.dataset.retries = "0";
            const origSrc = img.getAttribute("src");

            img.onerror = () => {
                const retries = Number(img.dataset.retries || 0);
                if (retries < 2 && origSrc) {
                    img.dataset.retries = String(retries + 1);
                    setTimeout(() => {
                        img.src = origSrc + (origSrc.includes("?") ? "&" : "?") + "r=" + Date.now();
                    }, 2200);
                    return;
                }
                const parent = img.parentElement;
                if (!parent) return;
                const row = parent.closest(".chat-item, .head-user, .prof-hero");
                const nameEl = row?.querySelector(".chat-name, .head-title, .hero-name");
                const letter = (nameEl?.textContent?.trim()?.[0] || "U").toUpperCase();
                parent.textContent = letter;
            };
        }
    });
}
/* ==================== ОБНОВЛЕНИЕ v3.6: ГАЛОЧКИ ВЕРИФИКАЦИИ, ПАПКИ ЧАТОВ И РАНДОМНЫЙ ID ==================== */

const VERIFIED_SVG = `<span class="verified-badge" title="Подтверждённый аккаунт"><svg viewBox="0 0 24 24"><path d="M12 2l2.4 2.1 3.1-.3.8 3 2.7 1.6-1.1 2.9 1.1 2.9-2.7 1.6-.8 3-3.1-.3L12 22l-2.4-2.1-3.1.3-.8-3-2.7-1.6 1.1-2.9L3 9.8l2.7-1.6.8-3 3.1.3L12 2zm-1.2 13.2l5.6-5.6-1.4-1.4-4.2 4.2-2-2-1.4 1.4 3.4 3.4z"/></svg></span>`;

function isUserVerified(u) {
    if (!u) return false;
    return Boolean(u.verified) || (u.username || "").toLowerCase() === "ichat";
}

// 1. Рандомный 8-значный public_id и кнопка копирования ссылки на профиль
function getPublicId(user) {
    if (user?.public_id) return user.public_id;
    const key = CACHE_PREFIX + "pub_id_" + (user?.id || 0);
    let saved = localStorage.getItem(key);
    if (!saved) {
        saved = String(10000000 + Math.floor(Math.random() * 89999999));
        localStorage.setItem(key, saved);
    }
    return saved;
}

function copyMyProfileLink() {
    if (!me?.username) return;
    const link = `${location.origin}/?dm=${encodeURIComponent(me.username)}`;
    if (navigator.clipboard) {
        navigator.clipboard.writeText(link).then(() => alert("Ссылка на ваш профиль скопирована:\n" + link));
    } else {
        prompt("Скопируйте ссылку на ваш профиль:", link);
    }
}

const _origPaintMeV36 = paintMe;
paintMe = function() {
    _origPaintMeV36();
    const titleEl = document.getElementById("prof-name-title");
    if (titleEl) {
        titleEl.innerHTML = `${me.display_name}${isUserVerified(me) ? VERIFIED_SVG : ""}`;
    }
    const idEl = document.getElementById("prof-id-line");
    if (idEl) {
        idEl.textContent = `ID: ${getPublicId(me)}`;
    }
    const admBtn = document.getElementById("admin-open-btn");
    if (admBtn && me.role === "admin") {
        admBtn.style.display = "flex";
    }
};

// 2. Папки-фильтры в списке чатов + синие галочки
let activeChatFolder = "all";

function setChatFolder(folder) {
    activeChatFolder = folder;
    document.querySelectorAll(".folder-pill").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.folder === folder);
    });
    renderChatList();
}

const _origRenderChatListV36 = renderChatList;
renderChatList = async function() {
    const origChats = chats;
    if (activeChatFolder === "dm") chats = origChats.filter(c => c.type === "dm");
    else if (activeChatFolder === "group") chats = origChats.filter(c => c.type === "group");
    else if (activeChatFolder === "unread") chats = origChats.filter(c => (c.unread || 0) > 0);

    await _origRenderChatListV36();
    chats = origChats;

    // Добавляем синие галочки верифицированным чатам/собеседникам
    const q = document.getElementById("search-input")?.value.trim().replace(/^@/, "").toLowerCase() || "";
    const filtered = q ? origChats.filter(c => c.title.toLowerCase().includes(q) || c.peer?.username.includes(q)) : origChats;
    const folderFiltered = activeChatFolder === "dm" ? filtered.filter(c => c.type === "dm")
        : activeChatFolder === "group" ? filtered.filter(c => c.type === "group")
        : activeChatFolder === "unread" ? filtered.filter(c => (c.unread || 0) > 0)
        : filtered;

    const items = document.querySelectorAll("#chat-list .chat-item");
    folderFiltered.forEach((c, idx) => {
        const el = items[idx]?.querySelector(".chat-name");
        const verified = c.type === "global" || Boolean(c.verified) || isUserVerified(c.peer);
        if (el && verified && !el.querySelector(".verified-badge")) {
            el.insertAdjacentHTML("beforeend", VERIFIED_SVG);
        }
    });
};

const _origRenderHeaderV36 = renderHeader;
renderHeader = function() {
    _origRenderHeaderV36();
    const chat = chats.find(c => c.id === activeChatId);
    const titleEl = document.getElementById("chat-title");
    if (chat && titleEl) {
        const verified = chat.type === "global" || Boolean(chat.verified) || isUserVerified(chat.peer);
        if (verified && !titleEl.querySelector(".verified-badge")) {
            titleEl.insertAdjacentHTML("beforeend", VERIFIED_SVG);
        }
    }
};

const _origBuildUserRowV36 = buildUserRow;
buildUserRow = function(u) {
    const item = _origBuildUserRowV36(u);
    const nameEl = item.querySelector(".chat-name");
    if (nameEl && isUserVerified(u) && !nameEl.querySelector(".verified-badge")) {
        nameEl.insertAdjacentHTML("beforeend", VERIFIED_SVG);
    }
    return item;
};

// 3. Выдача и снятие галочек верификации в админ-панели (только для главного админа @ichat)
async function admToggleVerify(id, verified) {
    try {
        await api("POST", `/api/admin/users/${id}/verify`, { verified });
        renderAdminUsers();
    } catch (err) {
        alert(err.message);
    }
}

const _origRenderAdminUsersV36 = renderAdminUsers;
renderAdminUsers = async function() {
    await _origRenderAdminUsersV36();
    if (me?.username?.toLowerCase() !== "ichat") return;

    try {
        const users = await api("GET", "/api/admin/users?q=" + encodeURIComponent(adminQuery));
        const cards = document.querySelectorAll("#admin-content .admin-card");
        // Первые 3 карточки — это статистика, далее идут карточки пользователей
        users.forEach((u, idx) => {
            const card = cards[idx + 3];
            if (!card) return;
            const isSuper = u.username?.toLowerCase() === "ichat";
            const nameSpan = card.querySelector(".chat-top span b");
            if (nameSpan && (u.verified || isSuper) && !nameSpan.parentElement.querySelector(".verified-badge")) {
                nameSpan.insertAdjacentHTML("afterend", VERIFIED_SVG);
            }
            const btns = card.querySelector(".admin-btns");
            if (btns && !isSuper && !btns.querySelector(".verify-toggle-btn")) {
                const vBtn = document.createElement("button");
                vBtn.className = "btn-ghost verify-toggle-btn";
                vBtn.textContent = u.verified ? "✖ Снять галочку" : "☑️ Выдать галочку";
                vBtn.onclick = () => admToggleVerify(u.id, !u.verified);
                btns.prepend(vBtn);
            }
        });
    } catch {}
};

// 4. Автооткрытие диалога при переходе по прямой ссылке /?dm=username
window.addEventListener("load", () => {
    const params = new URLSearchParams(location.search);
    const dmUser = params.get("dm");
    if (dmUser && me) {
        history.replaceState({}, "", "/");
        api("POST", "/api/chats/dm", { username: dmUser })
            .then(async chat => { await loadChats(); openChat(chat.id); })
            .catch(() => {});
    }
});
/* === ИНФОРМАЦИЯ О ЧАТЕ И УПРАВЛЕНИЕ ОБЩИМ ЧАТОМ В СТИЛЕ TELEGRAM === */
async function saveChatTitle(chatId) {
    const inp = document.getElementById("edit-chat-title-inp");
    const newTitle = inp?.value.trim();
    if (!newTitle) return;
    try {
        await api("PATCH", `/api/chats/${chatId}`, { title: newTitle });
        await loadChats();
        openChatInfo();
    } catch (err) {
        alert(err.message);
    }
}

async function openDmFromInfo(username) {
    if (!username || username.toLowerCase() === me.username?.toLowerCase()) return;
    try {
        const chat = await api("POST", "/api/chats/dm", { username });
        closeModal();
        switchDock("chats");
        await loadChats();
        openChat(chat.id);
    } catch (err) {
        alert(err.message);
    }
}

openChatInfo = async function() {
    const chat = chats.find(c => c.id === activeChatId);
    if (!chat) return;
    showModalBox(chat.type === "dm" ? "Профиль собеседника" : "Информация о чате", "460px");
    const body = document.getElementById("modal-body");
    body.innerHTML = `<div class="empty-hint">Загрузка данных...</div>`;

    try {
        const full = await api("GET", `/api/chats/${chat.id}`);
        const isDm = full.type === "dm";
        const isGlobal = full.type === "global";
        const canEdit = (isGlobal && (me.role === "admin" || me.username?.toLowerCase() === "ichat"))
            || (full.type === "group" && (full.member_role === "owner" || full.member_role === "admin"));

        const avaUrl = isDm && full.peer ? full.peer.avatar_url : full.avatar_url;
        const letter = (full.title?.[0] || "#").toUpperCase();
        const verifiedBadge = (isGlobal || full.verified || isUserVerified(full.peer)) ? VERIFIED_SVG : "";

        const subText = isDm && full.peer
            ? `@${full.peer.username} • ${full.peer.online ? "в сети" : "не в сети"}`
            : `${full.member_count || 0} участников • ${full.online_count || 0} в сети`;

        const heroHtml = `
            <div style="text-align:center;padding:8px 0 12px;border-bottom:1px solid var(--border)">
                <div class="ava big" style="margin:0 auto 10px">${avaUrl ? `<img src="${avaUrl}">` : letter}</div>
                <div style="font-size:18px;font-weight:800">${full.title}${verifiedBadge}</div>
                <div style="font-size:13px;color:var(--subtext);margin-top:3px">${subText}</div>
            </div>
        `;

        const editHtml = canEdit ? `
            <div class="admin-card" style="margin-top:4px">
                <div class="card-label">Управление чатом</div>
                <div style="display:flex;gap:8px">
                    <input id="edit-chat-title-inp" type="text" value="${full.title.replace(/"/g, "&quot;")}" maxlength="60" placeholder="Название чата">
                    <button type="button" class="btn-accent small" onclick="saveChatTitle(${full.id})">Сохранить</button>
                </div>
            </div>
        ` : "";

        const membersHtml = !isDm ? `
            <div style="font-size:12px;font-weight:700;color:var(--accent);margin-top:6px">УЧАСТНИКИ (${(full.members || []).length})</div>
            <div style="display:flex;flex-direction:column;gap:6px">
                ${(full.members || []).map(m => {
                    const mLetter = (m.display_name?.[0] || "U").toUpperCase();
                    const vBadge = (m.verified || m.username?.toLowerCase() === "ichat") ? VERIFIED_SVG : "";
                    const roleTag = m.username?.toLowerCase() === "ichat"
                        ? `<span style="color:var(--gold);font-size:11px;font-weight:700">владелец</span>`
                        : (m.role === "admin" || m.role === "owner" ? `<span style="color:var(--accent);font-size:11px">админ</span>` : "");
                    const statusDot = m.online
                        ? `<span style="color:var(--ok);font-size:11.5px">в сети</span>`
                        : `<span style="color:var(--subtext);font-size:11.5px">офлайн</span>`;
                    return `
                        <div class="chat-item" style="padding:8px 10px;border-radius:12px;background:var(--surface)" onclick="openDmFromInfo('${m.username}')">
                            <div class="ava" style="width:38px;height:38px;font-size:15px">${m.avatar_url ? `<img src="${m.avatar_url}">` : mLetter}</div>
                            <div class="chat-meta">
                                <div class="chat-top">
                                    <span class="chat-name" style="font-size:14px">${m.display_name}${vBadge}</span>
                                    ${roleTag}
                                </div>
                                <div class="chat-top" style="margin-top:1px">
                                    <span class="chat-prev" style="font-size:12px;margin:0">@${m.username}</span>
                                    ${statusDot}
                                </div>
                            </div>
                        </div>
                    `;
                }).join("")}
            </div>
        ` : "";

        const leaveBtn = full.type === "group"
            ? `<button type="button" class="btn-danger-full" onclick="leaveCurrentGroup()">Покинуть группу</button>`
            : "";

        body.innerHTML = heroHtml + editHtml + membersHtml + leaveBtn;
    } catch {
        body.innerHTML = `<div class="empty-hint">Не удалось загрузить информацию о чате</div>`;
    }
};
/* === ЧЕСТНЫЕ РЕАКЦИИ (1 ПОЛЬЗОВАТЕЛЬ = 1 РЕАКЦИЯ) === */
sendReaction = async function(msgId, emoji) {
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
        if (res && res.reactions) {
            m._reactions = res.reactions;
            m._my_reaction = res.my_reaction || null;
            renderMessages(false);
        }
    } catch {}
};

// Перехватываем WebSocket-событие message_react для синхронизации точных счётчиков
const _origConnectWSReact = connectWS;
connectWS = function() {
    _origConnectWSReact();
    if (!ws) return;
    const prevOnMsg = ws.onmessage;
    ws.onmessage = async e => {
        try {
            const ev = JSON.parse(e.data);
            if (ev.type === "message_react" && ev.reactions) {
                if (ev.chat_id === activeChatId) {
                    const m = messages.find(x => x.id === ev.message_id);
                    if (m) {
                        m._reactions = ev.reactions;
                        renderMessages(false);
                    }
                }
                return;
            }
        } catch {}
        if (prevOnMsg) await prevOnMsg(e);
    };
};
/* ==================== ОБНОВЛЕНИЕ v4.0: ICHAT PREMIUM, СТИКЕРЫ И ПРОМОКОДЫ ==================== */

const PREMIUM_THEMES = new Set(["forest-mist", "material-peach", "ui-glass", "midnight-gold"]);
const PREMIUM_EMOJIS = ["👑", "💎", "🚀", "⚡", "🤯", "💯"];

function hasPremium() {
    if (!me) return false;
    return Boolean(me.is_premium) || (me.username || "").toLowerCase() === "ichat";
}

function renderPremiumBadgesHtml(u) {
    if (!u) return "";
    let out = "";
    if (isUserVerified(u)) out += VERIFIED_SVG;
    const isPrem = Boolean(u.is_premium) || (u.username || "").toLowerCase() === "ichat";
    if (isPrem) {
        const stEmoji = u.status_emoji || "👑";
        out += `<span class="prem-crown" title="iChat Premium">${stEmoji}</span>`;
    }
    return out;
}

function getGradClass(u) {
    if (!u || !u.name_color) return "";
    const isPrem = Boolean(u.is_premium) || (u.username || "").toLowerCase() === "ichat";
    return isPrem ? `name-grad-${u.name_color}` : "";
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
    try {
        await api("POST", "/api/premium/notify-buy", { plan: selectedPremPlan });
    } catch {}
    window.open(`https://t.me/idkWOmaaan`, "_blank", "noopener");
}

async function redeemPromoCode() {
    const inp = document.getElementById("promo-code-inp");
    const statusEl = document.getElementById("promo-status");
    const code = inp?.value.trim();
    if (!code) return;
    try {
        const res = await api("POST", "/api/premium/redeem", { code });
        if (res.user) {
            me = res.user;
            paintMe();
        }
        if (statusEl) {
            statusEl.style.color = "var(--ok)";
            statusEl.textContent = `Успешно! Активирован iChat Premium на ${res.days} дн.`;
        }
        setTimeout(() => openPremiumModal(), 1200);
    } catch (err) {
        if (statusEl) {
            statusEl.style.color = "var(--danger)";
            statusEl.textContent = err.message;
        }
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
            <div style="font-size:18px;font-weight:800;color:#fde68a">iChat Premium 2027</div>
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
            <div class="prem-perk-item"><span>✨</span><span><b>Градиентный ник, корона и статус-эмодзи</b> в общем чате</span></div>
            <div class="prem-perk-item"><span>🎭</span><span><b>Личный стикерпак</b> (загрузка стикеров из Telegram, PNG/WEBP/GIF)</span></div>
            <div class="prem-perk-item"><span>🖼️</span><span><b>GIF-аватарки, золотая рамка</b> и 4 эксклюзивные темы дизайна</span></div>
            <div class="prem-perk-item"><span>🎙️</span><span><b>Голосовые до 5 минут</b>, сообщения до 8000 знаков и особые реакции</span></div>
            <div class="prem-perk-item"><span>🥷</span><span><b>Режим «Невидимка»</b> (скрытие «печатает...») и свои обои/шрифты</span></div>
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
    try {
        me = await api("PATCH", "/api/me", { name_color: color });
        paintMe();
    } catch (err) { alert(err.message); }
}

async function setPremEmoji(emoji) {
    try {
        me = await api("PATCH", "/api/me", { status_emoji: emoji });
        paintMe();
    } catch (err) { alert(err.message); }
}

async function toggleStealthMode() {
    try {
        me = await api("PATCH", "/api/me", { stealth_mode: !me.stealth_mode });
        paintMe();
    } catch (err) { alert(err.message); }
}

const _origPaintMeV40 = paintMe;
paintMe = function() {
    _origPaintMeV40();
    const isPrem = hasPremium();
    const titleEl = document.getElementById("prof-name-title");
    if (titleEl) {
        const grad = getGradClass(me);
        titleEl.innerHTML = `<span class="${grad}">${me.display_name}</span>${renderPremiumBadgesHtml(me)}`;
    }
    const avaEl = document.getElementById("prof-ava");
    if (avaEl) avaEl.classList.toggle("prem-ring", isPrem);

    const premBtnLabel = document.getElementById("prem-btn-label");
    if (premBtnLabel) {
        premBtnLabel.textContent = isPrem ? "👑 iChat Premium активен — управление" : "👑 iChat Premium — открыть возможности (149 ₽)";
    }
    const premCard = document.getElementById("prem-settings-card");
    if (premCard) {
        premCard.style.display = isPrem ? "flex" : "none";
        document.querySelectorAll("#prem-color-btns button").forEach(b => {
            b.classList.toggle("active", b.dataset.col === (me.name_color || ""));
        });
        const stBtn = document.getElementById("stealth-toggle-btn");
        if (stBtn) stBtn.textContent = me.stealth_mode ? "Вкл (скрыт)" : "Выкл";
    }
};

const _origApplySiteThemeV40 = applySiteTheme;
applySiteTheme = function(themeName, resetOverrides = true) {
    if (PREMIUM_THEMES.has(themeName) && !hasPremium()) {
        openPremiumModal();
        return;
    }
    _origApplySiteThemeV40(themeName, resetOverrides);
};

const _origUploadWallpaperV40 = uploadWallpaper;
uploadWallpaper = function(e) {
    if (!hasPremium()) {
        e.target.value = "";
        openPremiumModal();
        return;
    }
    _origUploadWallpaperV40(e);
};

const _origUploadCustomFontV40 = uploadCustomFont;
uploadCustomFont = function(e) {
    if (!hasPremium()) {
        e.target.value = "";
        openPremiumModal();
        return;
    }
    _origUploadCustomFontV40(e);
};

const _origSendTypingV40 = sendTypingEvent;
sendTypingEvent = function() {
    if (hasPremium() && me?.stealth_mode) return;
    _origSendTypingV40();
};

if (typeof QUICK_EMOJIS !== "undefined") {
    PREMIUM_EMOJIS.forEach(em => {
        if (!QUICK_EMOJIS.includes(em)) QUICK_EMOJIS.push(em);
    });
}

let myStickers = [];

async function toggleStickerPicker() {
    const pop = document.getElementById("sticker-pop");
    const emoPop = document.getElementById("emoji-pop");
    if (emoPop) emoPop.style.display = "none";
    if (!pop) return;

    if (pop.style.display === "block") {
        pop.style.display = "none";
        return;
    }

    pop.style.display = "block";
    if (!hasPremium()) {
        pop.innerHTML = `
            <div style="text-align:center;padding:12px">
                <div style="font-size:13.5px;font-weight:700;color:#fde68a;margin-bottom:6px">👑 Личный стикерпак доступен в iChat Premium</div>
                <div style="font-size:12px;color:var(--subtext);margin-bottom:10px">Загружайте любые стикеры из Telegram (.webp, .png, .gif) и отправляйте их без рамки!</div>
                <button type="button" class="btn-accent small" onclick="document.getElementById('sticker-pop').style.display='none';openPremiumModal()">Открыть iChat Premium</button>
            </div>
        `;
        return;
    }

    pop.innerHTML = `<div class="empty-hint" style="padding:10px">Загрузка стикеров...</div>`;
    try {
        myStickers = await api("GET", "/api/stickers");
        renderStickerGrid();
    } catch {
        pop.innerHTML = `<div class="empty-hint">Не удалось загрузить стикеры</div>`;
    }
}
function renderStickerGrid() {
    const pop = document.getElementById("sticker-pop");
    if (!pop) return;
    const itemsHtml = myStickers.map(s => `
        <div class="sticker-thumb" onclick="sendStickerMsg('${s.image_url}')">
            <img src="${s.image_url}" alt="sticker">
        </div>
    `).join("");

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
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
        const fd = new FormData();
        fd.append("file", file);
        const st = await _origApi("POST", "/api/stickers", fd, true);
        myStickers.unshift(st);
        renderStickerGrid();
    } catch (err) {
        alert(err.message);
    }
}

async function sendStickerMsg(url) {
    if (!activeChatId) return;
    const pop = document.getElementById("sticker-pop");
    if (pop) pop.style.display = "none";
    try {
        const realMsg = await _origApi("POST", `/api/chats/${activeChatId}/messages`, {
            text: "[sticker]" + url, image_url: "", reply_to_id: null
        });
        messages.push(realMsg);
        CacheStore.saveChatMsgs(activeChatId, [realMsg]);
        renderMessages(true);
        loadChats();
    } catch (err) {
        alert(err.message);
    }
}

const _origRenderMessagesV40 = renderMessages;
renderMessages = function(scrollBottom = false) {
    _origRenderMessagesV40(scrollBottom);
    const rows = document.querySelectorAll("#msg-list .msg-row");
    messages.forEach((m, idx) => {
        const row = rows[idx];
        if (!row) return;
        const bubble = row.querySelector(".bubble");
        const authorEl = row.querySelector(".b-author");
        if (authorEl && m.sender) {
            const grad = getGradClass(m.sender);
            authorEl.innerHTML = `<span class="${grad}">${m.sender.display_name}</span>${renderPremiumBadgesHtml(m.sender)}`;
        }
        if (bubble && (m.text || "").startsWith("[sticker]")) {
            const url = m.text.slice(9).trim();
            bubble.classList.add("is-sticker");
            const textDiv = Array.from(bubble.children).find(el => el.tagName === "DIV" && !el.className);
            if (textDiv) {
                textDiv.innerHTML = `<img class="msg-sticker-img" src="${url}" onclick="openLightbox('${url}')">`;
            }
        }
    });
};

const _origRenderChatListV40 = renderChatList;
renderChatList = async function() {
    await _origRenderChatListV40();
    document.querySelectorAll("#chat-list .chat-prev").forEach(el => {
        if ((el.textContent || "").startsWith("[sticker]")) {
            el.textContent = "🎭 Стикер";
        }
    });
};

async function admTogglePremium(id, days) {
    try {
        await api("POST", `/api/admin/users/${id}/premium`, { days });
        renderAdminUsers();
    } catch (err) { alert(err.message); }
}

async function renderAdminPromos() {
    const box = document.getElementById("admin-content");
    try {
        const promos = await api("GET", "/api/admin/promos");
        const formHtml = `
            <div class="admin-card" style="margin-bottom:12px">
                <div class="card-label">Создать промокод на iChat Premium</div>
                <div style="display:flex;gap:8px;flex-wrap:wrap">
                    <input id="new-promo-code" type="text" placeholder="Код (напр. VIP2027)" style="flex:1;min-width:120px;text-transform:uppercase">
                    <input id="new-promo-days" type="text" inputmode="numeric" value="30" placeholder="Дней" style="width:75px">
                    <input id="new-promo-uses" type="text" inputmode="numeric" value="1" placeholder="Активаций" style="width:90px">
                    <button class="btn-accent small" onclick="admCreatePromo()">Создать</button>
                </div>
            </div>
        `;
        const listHtml = promos.length ? promos.map(p => `
            <div class="admin-card" style="margin-bottom:8px">
                <div class="chat-top">
                    <b>🎟️ ${p.code} <span style="color:#fbbf24">(${p.days} дн.)</span></b>
                    <button class="btn-ghost" onclick="admDeletePromo('${p.code}')">Удалить</button>
                </div>
                <div style="font-size:12px;color:var(--subtext)">Осталось активаций: ${p.uses_left}</div>
            </div>
        `).join("") : `<div class="empty-hint">Активных промокодов нет</div>`;
        box.innerHTML = formHtml + listHtml;
    } catch (err) { box.innerHTML = `<div class="err-msg">${err.message}</div>`; }
}

async function admCreatePromo() {
    const code = document.getElementById("new-promo-code")?.value.trim();
    const days = parseInt(document.getElementById("new-promo-days")?.value || "30", 10);
    const uses = parseInt(document.getElementById("new-promo-uses")?.value || "1", 10);
    if (!code) return;
    try {
        await api("POST", "/api/admin/promos", { code, days, uses });
        renderAdminPromos();
    } catch (err) { alert(err.message); }
}

async function admDeletePromo(code) {
    try {
        await api("DELETE", `/api/admin/promos/${encodeURIComponent(code)}`);
        renderAdminPromos();
    } catch (err) { alert(err.message); }
}

const _origOpenAdminModalV40 = openAdminModal;
openAdminModal = function() {
    _origOpenAdminModalV40();
    const tabs = document.querySelector("#modal-body .seg-tabs");
    if (tabs && me?.username?.toLowerCase() === "ichat" && !document.getElementById("adm-tab-promos")) {
        const btn = document.createElement("button");
        btn.id = "adm-tab-promos";
        btn.textContent = "Промокоды";
        btn.onclick = () => {
            tabs.querySelectorAll("button").forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            renderAdminPromos();
        };
        tabs.appendChild(btn);
    }
};

const _origRenderAdminUsersV40 = renderAdminUsers;
renderAdminUsers = async function() {
    await _origRenderAdminUsersV40();
    if (me?.username?.toLowerCase() !== "ichat") return;
    try {
        const users = await api("GET", "/api/admin/users?q=" + encodeURIComponent(adminQuery));
        const cards = document.querySelectorAll("#admin-content .admin-card");
        users.forEach((u, idx) => {
            const card = cards[idx + 3];
            if (!card) return;
            const isSuper = u.username?.toLowerCase() === "ichat";
            const btns = card.querySelector(".admin-btns");
            if (btns && !isSuper && !btns.querySelector(".prem-toggle-btn")) {
                const pBtn = document.createElement("button");
                pBtn.className = "btn-ghost prem-toggle-btn";
                pBtn.style.color = "#fbbf24";
                pBtn.textContent = u.is_premium ? "👑 Снять Premium" : "👑 Выдать Premium (30д)";
                pBtn.onclick = () => admTogglePremium(u.id, u.is_premium ? 0 : 30);
                btns.prepend(pBtn);
            }
        });
    } catch {}
};
