let authMode = "login", captchaId = "", checkTimer = null, searchTimer = null, peopleTimer = null;
let me = null, chats = [], activeChatId = null, messages = [], hasMore = false;
let onlineSet = new Set(), typingMap = new Map();
let replyTo = null, editMsg = null, attachFile = null, ws = null, lastTypingSent = 0;
let adminTab = "users", adminQuery = "", admSearchTimer = null;

const ACCENTS = ["#2AABEE", "#3dd68c", "#ff5c77", "#f5a623", "#a855f7", "#ec4899"];
const WALLPAPERS = [
    { name: "Без фона", css: "none", thumb: "#171722" },
    { name: "Неон", css: "radial-gradient(circle at 20% 20%, #1d2b53 0%, #0f0f17 80%)", thumb: "linear-gradient(135deg, #1d2b53, #0f0f17)" },
    { name: "Закат", css: "radial-gradient(circle at 80% 10%, #3b1838 0%, #0f0f17 75%)", thumb: "linear-gradient(135deg, #3b1838, #0f0f17)" },
    { name: "Изумруд", css: "radial-gradient(circle at 50% 0%, #12382d 0%, #0f0f17 80%)", thumb: "linear-gradient(135deg, #12382d, #0f0f17)" },
];
const EMOJIS = ["😀", "😂", "❤️", "🔥", "👍", "👎", "😭", "😮", "🎉", "😎", "🤝", "💯", "🚀", "👀", "💀", "✨"];

const DEFAULT_UPDATES = [
    {
        id: 1,
        title: "v2.0 — Новый дизайн и 5 вкладок",
        date: "18.12.2026",
        text: "• Центрированная нижняя панель из 5 круглых кнопок\n• Вкладка «Обновления» с публикациями от @ichat\n• Мгновенный локальный кэш чатов и переписок\n• Загрузка своих шрифтов (.ttf/.woff2) и обоев\n• Подключён выделенный медиа-сервер"
    }
];

const CacheStore = {
    get(key, fallback = null) {
        try {
            const raw = localStorage.getItem("ichat_c_" + key);
            return raw ? JSON.parse(raw) : fallback;
        } catch { return fallback; }
    },
    set(key, val) {
        try { localStorage.setItem("ichat_c_" + key, JSON.stringify(val)); } catch {}
    },
    clearAll() {
        try {
            Object.keys(localStorage)
                .filter(k => k.startsWith("ichat_c_"))
                .forEach(k => localStorage.removeItem(k));
        } catch {}
    }
};

window.addEventListener("DOMContentLoaded", async () => {
    restoreCustomization();
    initCustomStudio();
    initEmojiPicker();
    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("/static/sw.js").catch(() => {});
    }

    const cachedMe = CacheStore.get("me");
    if (cachedMe) {
        me = cachedMe;
        chats = CacheStore.get("chats", []);
        startApp(true);
    }

    try {
        me = await api("GET", "/api/me");
        if (me.username?.toLowerCase() === "ichat") me.role = "admin";
        CacheStore.set("me", me);
        if (!cachedMe) startApp(false);
        else { paintMe(); loadChats(); }
    } catch {
        CacheStore.clearAll();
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
    if (!res.ok) {
        throw new Error(typeof data?.detail === "string" ? data.detail : "Ошибка запроса (" + res.status + ")");
    }
    return data;
}

function restoreCustomization() {
    const acc = localStorage.getItem("ichat_accent");
    if (acc) {
        document.documentElement.style.setProperty("--accent", acc);
        const picker = document.getElementById("color-picker");
        if (picker) picker.value = acc;
    }
    const sz = localStorage.getItem("ichat_size");
    if (sz) document.documentElement.style.setProperty("--msg-size", sz);
    const wall = localStorage.getItem("ichat_wall");
    if (wall) document.documentElement.style.setProperty("--chat-wall", wall);
    const fontData = localStorage.getItem("ichat_font_data");
    const fontName = localStorage.getItem("ichat_font_name");
    if (fontData && fontName) injectFontFace(fontData, fontName);
}

function initCustomStudio() {
    const sw = document.getElementById("accent-swatches");
    const curAcc = localStorage.getItem("ichat_accent") || "#2AABEE";
    sw.innerHTML = ACCENTS.map(c =>
        `<button type="button" class="swatch ${c.toLowerCase() === curAcc.toLowerCase() ? 'active' : ''}" style="background:${c}" onclick="applyAccent('${c}')"></button>`
    ).join("");

    const wp = document.getElementById("wall-presets");
    wp.innerHTML = WALLPAPERS.map((w, i) =>
        `<div class="wall-thumb" style="background:${w.thumb}" title="${w.name}" onclick="applyWallpaperPreset(${i})"></div>`
    ).join("");
}

function applyAccent(color) {
    document.documentElement.style.setProperty("--accent", color);
    localStorage.setItem("ichat_accent", color);
    const picker = document.getElementById("color-picker");
    if (picker) picker.value = color;
    initCustomStudio();
}

function applyFontSize(sz) {
    document.documentElement.style.setProperty("--msg-size", sz);
    localStorage.setItem("ichat_size", sz);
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
    const st = document.getElementById("font-status");
    if (st) st.textContent = "Активный шрифт: " + fileName;
}

function uploadCustomFont(e) {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 3 * 1024 * 1024) { alert("Файл шрифта слишком большой (максимум 3 МБ)"); return; }
    const reader = new FileReader();
    reader.onload = () => {
        try { localStorage.setItem("ichat_font_data", reader.result); localStorage.setItem("ichat_font_name", f.name); } catch {}
        injectFontFace(reader.result, f.name);
    };
    reader.readAsDataURL(f);
}

function resetFont() {
    localStorage.removeItem("ichat_font_data");
    localStorage.removeItem("ichat_font_name");
    document.documentElement.style.setProperty("--font-main", "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif");
    document.getElementById("font-status").textContent = "Шрифт: Системный";
}

function applyWallpaperPreset(idx) { applyWallpaper(WALLPAPERS[idx].css); }
function applyWallpaper(cssVal) {
    const val = cssVal || "none";
    document.documentElement.style.setProperty("--chat-wall", val);
    localStorage.setItem("ichat_wall", val);
}

function uploadWallpaper(e) {
    const f = e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
        const css = `url('${reader.result}')`;
        try { localStorage.setItem("ichat_wall", css); } catch {}
        document.documentElement.style.setProperty("--chat-wall", css);
    };
    reader.readAsDataURL(f);
}

function resetCustom() {
    applyAccent("#2AABEE"); applyFontSize("15px"); resetFont(); applyWallpaper("none");
}
function switchDock(tabName) {
    document.querySelectorAll(".tab-view").forEach(el => {
        el.style.display = "none";
        el.classList.remove("active");
    });
    const target = document.getElementById("view-" + tabName);
    if (target) {
        target.style.display = "flex";
        target.classList.add("active");
    }
    document.querySelectorAll(".dock-item").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.tab === tabName);
    });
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
    document.getElementById("auth-btn").textContent = mode === "login" ? "Войти" : "Создать аккаунт";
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
                captcha_id: captchaId,
                captcha_answer: document.getElementById("f-captcha").value.trim(),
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
    paintMe();
    renderUpdates();
    if (fromCache && chats.length) renderChatList();
    else await loadChats();
    connectWS();
}

function paintMe() {
    const isSuperAdmin = me.username?.toLowerCase() === "ichat";
    if (isSuperAdmin) me.role = "admin";

    document.getElementById("prof-name-title").textContent = me.display_name;
    document.getElementById("prof-tag-sub").textContent = "@" + me.username;
    document.getElementById("edit-display").value = me.display_name;
    document.getElementById("edit-username").value = me.username;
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
        const saved = localStorage.getItem("ichat_changelog");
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
    const today = new Date().toLocaleDateString("ru-RU");
    list.unshift({ id: Date.now(), title, date: today, text });
    localStorage.setItem("ichat_changelog", JSON.stringify(list));
    document.getElementById("upd-title").value = "";
    document.getElementById("upd-text").value = "";
    renderUpdates();
}

function deleteUpdate(id) {
    if (me?.username?.toLowerCase() !== "ichat") return;
    const list = getUpdatesList().filter(u => u.id !== id);
    localStorage.setItem("ichat_changelog", JSON.stringify(list));
    renderUpdates();
}
async function loadChats() {
    chats = await api("GET", "/api/chats");
    CacheStore.set("chats", chats);
    renderChatList();
    const totalUnread = chats.reduce((s, c) => s + (c.unread || 0), 0);
    const badge = document.getElementById("dock-badge");
    badge.style.display = totalUnread > 0 ? "inline-block" : "none";
    badge.textContent = totalUnread > 99 ? "99+" : totalUnread;
}

function onSearch() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderChatList, 250);
}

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
        let preview = c.type === "dm" ? "Напишите первым" : "Нет сообщений";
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
        if (!q) { box.innerHTML = `<div class="empty-hint">Введите @юзернейм сверху</div>`; return; }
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
    cancelCtx();
    clearAttach();
    renderHeader();
    renderChatList();

    const cachedMsgs = CacheStore.get("msgs_" + chatId);
    if (cachedMsgs) {
        messages = cachedMsgs;
        renderMessages(true);
    }

    const data = await api("GET", `/api/chats/${chatId}/messages`);
    const fresh = data.messages || [];
    hasMore = Boolean(data.has_more);
    const isSame = cachedMsgs && JSON.stringify(cachedMsgs) === JSON.stringify(fresh.slice(-100));
    messages = fresh;
    CacheStore.set("msgs_" + chatId, messages.slice(-100));
    if (!isSame) renderMessages(true);

    const chat = chats.find(c => c.id === chatId);
    if (chat && chat.unread > 0 && messages.length > 0) {
        chat.unread = 0;
        CacheStore.set("chats", chats);
        renderChatList();
        api("POST", `/api/chats/${chatId}/read`, { message_id: messages[messages.length - 1].id }).catch(() => {});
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
    if (typingMap.has(chat.id)) {
        sub.textContent = "печатает...";
        sub.className = "head-sub online";
    } else if (chat.type === "dm" && chat.peer) {
        const on = onlineSet.has(chat.peer.id);
        sub.textContent = on ? "в сети" : "@" + chat.peer.username;
        sub.className = on ? "head-sub online" : "head-sub";
    } else {
        sub.textContent = `${chat.member_count || 0} участников`;
        sub.className = "head-sub";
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
        }

        const timeStr = m.created_at ? new Date(m.created_at).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) : "";
        const statusMark = own && !m.deleted ? (m._pending ? " ⏳" : " ✓") : "";
        const meta = document.createElement("div");
        meta.className = "b-meta";
        meta.textContent = (m.edited_at && !m.deleted ? "изм. " : "") + timeStr + statusMark;
        bubble.appendChild(meta);
        row.appendChild(bubble);

        if (!m.deleted && !m._pending) {
            const acts = document.createElement("div");
            acts.className = "msg-actions";
            const repBtn = document.createElement("button");
            repBtn.textContent = "Ответить";
            repBtn.onclick = () => { editMsg = null; replyTo = m; showCtx("Ответ: " + (m.text || "Фото")); };
            acts.appendChild(repBtn);

            if (own && m.text) {
                const edBtn = document.createElement("button");
                edBtn.textContent = "Изменить";
                edBtn.onclick = () => {
                    replyTo = null; editMsg = m;
                    document.getElementById("msg-inp").value = m.text;
                    showCtx("Редактирование");
                };
                acts.appendChild(edBtn);
            }

            if (own || me.role === "admin") {
                const delBtn = document.createElement("button");
                delBtn.textContent = "Удалить";
                delBtn.onclick = async () => {
                    await api("DELETE", `/api/messages/${m.id}`);
                    openChat(activeChatId);
                };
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
function insertEmoji(em) {
    const inp = document.getElementById("msg-inp");
    inp.value += em; inp.focus();
}
function showCtx(text) {
    document.getElementById("ctx-text").textContent = text;
    document.getElementById("ctx-bar").style.display = "flex";
    document.getElementById("msg-inp").focus();
}
function cancelCtx() { replyTo = null; editMsg = null; document.getElementById("ctx-bar").style.display = "none"; }
function onFileSelect(e) {
    const f = e.target.files[0];
    if (!f) return;
    attachFile = f;
    document.getElementById("attach-name").textContent = "📎 " + f.name;
    document.getElementById("attach-bar").style.display = "flex";
}
function clearAttach() { attachFile = null; document.getElementById("file-inp").value = ""; document.getElementById("attach-bar").style.display = "none"; }
function sendTypingEvent() {
    if (ws?.readyState === WebSocket.OPEN && activeChatId && Date.now() - lastTypingSent > 2500) {
        lastTypingSent = Date.now();
        ws.send(JSON.stringify({ type: "typing", chat_id: activeChatId }));
    }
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

        CacheStore.set("msgs_" + targetChatId, messages.filter(m => !m._pending).slice(-100));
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
            clearTimeout(typingMap.get(ev.chat_id));
            typingMap.set(ev.chat_id, setTimeout(() => { typingMap.delete(ev.chat_id); renderHeader(); }, 3000));
            if (ev.chat_id === activeChatId) renderHeader();
        } else if (ev.type === "message_new" && ev.message) {
            if (ev.message.chat_id === activeChatId) {
                const pendingIdx = messages.findIndex(m => m._pending && m.text === ev.message.text);
                if (pendingIdx !== -1) { messages[pendingIdx] = ev.message; renderMessages(false); }
                else if (!messages.some(m => m.id === ev.message.id)) { messages.push(ev.message); renderMessages(true); }
                CacheStore.set("msgs_" + activeChatId, messages.filter(m => !m._pending).slice(-100));
            }
            loadChats();
        } else if ((ev.type === "message_edited" || ev.type === "message_deleted") && (ev.chat_id === activeChatId || ev.message?.chat_id === activeChatId)) {
            openChat(activeChatId);
        } else if (ev.type === "chat_new" || ev.type === "chat_updated" || ev.type === "chat_removed") {
            loadChats();
        } else if (ev.type === "account_status" && me.username?.toLowerCase() !== "ichat") {
            me.status = ev.status; CacheStore.set("me", me); paintMe();
            if (ev.status === "banned") { CacheStore.clearAll(); location.reload(); }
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
        CacheStore.set("me", me); paintMe(); alert("Профиль обновлён!");
    } catch (err) { alert(err.message); }
}

async function logout() {
    CacheStore.clearAll();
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

function openChatInfo() {
    const chat = chats.find(c => c.id === activeChatId);
    if (!chat) return;
    showModalBox(chat.title, "450px");
    const subText = chat.type === "dm" && chat.peer ? "@" + chat.peer.username : `${chat.member_count || 0} участников`;
    const leaveBtn = chat.type === "group" ? `<button class="btn-danger-full" onclick="leaveCurrentGroup()">Покинуть группу</button>` : "";
    document.getElementById("modal-body").innerHTML = `<div style="color:var(--subtext)">${subText}</div>${leaveBtn}`;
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
                : (u.role === "admin" ? `<span style="background:var(--accent);color:#fff;font-size:10px;padding:2px 6px;border-radius:6px;margin-left:6px">ADMIN</span>` : "");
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
                            <div style="font-size:11.5px;color:var(--subtext);display:flex;justify-content:space-between;margin-top:2px">
                                <span>ID: #${u.id} • IP: ${u.last_ip || "неизвестен"}</span>
                                ${onlineDot}
                            </div>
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
