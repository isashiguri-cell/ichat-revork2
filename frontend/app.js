const API_BASE = "https://onrender.com";
let authMode = "login", captchaId = "", checkTimer = null, searchTimer = null;
let me = null, chats = [], activeChatId = null, messages = [], hasMore = false;
let onlineSet = new Set(), typingMap = new Map();
let replyTo = null, editMsg = null, attachFile = null, ws = null, lastTypingSent = 0;

const ACCENTS = ["#89b4fa", "#a6e3a1", "#f38ba8", "#fab387", "#cba6f7", "#94e2d5"];

window.addEventListener("DOMContentLoaded", async () => {
    const savedAccent = localStorage.getItem("ichat_accent");
    const savedSize = localStorage.getItem("ichat_size");
    if (savedAccent) document.documentElement.style.setProperty("--accent", savedAccent);
    if (savedSize) document.documentElement.style.setProperty("--msg-size", savedSize);

    try {
        me = await api("GET", "/api/me");
        startApp();
    } catch {
        document.getElementById("auth-screen").style.display = "flex";
    }
});

async function api(method, url, body = null, isForm = false) {
    const opts = { method, credentials: "same-origin" };
    if (body !== null) {
        if (isForm) {
            opts.body = body;
        } else {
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

// === АВТОРИЗАЦИЯ ===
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
                website_trap: document.getElementById("f-trap").value
            });
        } else {
            me = await api("POST", "/api/auth/login", { username, password });
        }
        startApp();
    } catch (err) {
        errEl.textContent = err.message;
        if (authMode === "register") loadCaptcha();
    }
}

async function startApp() {
    document.getElementById("auth-screen").style.display = "none";
    document.getElementById("app-screen").style.display = "flex";
    paintMe();
    await loadChats();
    connectWS();
}

function paintMe() {
    document.getElementById("me-name").textContent = me.display_name;
    document.getElementById("me-tag").textContent = "@" + me.username;
    setAva(document.getElementById("me-ava"), me.avatar_url, me.display_name);
    const frozen = me.status === "frozen";
    document.getElementById("frozen-banner").style.display = frozen ? "block" : "none";
    document.getElementById("composer").style.display = frozen ? "none" : "block";
}

function setAva(el, url, name) {
    if (url) el.innerHTML = `<img src="${url}" alt="">`;
    else el.textContent = (name || "U")[0].toUpperCase();
}

// === СПИСОК ЧАТОВ И ПОИСК ===
async function loadChats() {
    chats = await api("GET", "/api/chats");
    renderSidebar();
}

function onSearch() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderSidebar, 250);
}

async function renderSidebar() {
    const list = document.getElementById("chat-list");
    const q = document.getElementById("search-input").value.trim();
    list.innerHTML = "";

    const needle = q.replace(/^@/, "").toLowerCase();
    const filtered = q ? chats.filter(c => c.title.toLowerCase().includes(needle) || c.peer?.username.includes(needle)) : chats;

    if (filtered.length > 0) {
        if (q) list.innerHTML += `<div class="list-title">Ваши чаты</div>`;
        filtered.forEach(c => {
            const item = document.createElement("div");
            item.className = "chat-item" + (c.id === activeChatId ? " active" : "");
            item.onclick = () => openChat(c.id);

            const last = c.last_message;
            let preview = c.type === "dm" ? "Напишите первым" : "Нет сообщений";
            if (last) preview = last.deleted ? "Сообщение удалено" : (last.text || (last.has_image ? "📷 Фото" : ""));

            const avaUrl = c.type === "dm" && c.peer ? c.peer.avatar_url : c.avatar_url;
            item.innerHTML = `
                <div class="ava">${avaUrl ? `<img src="${avaUrl}">` : (c.title[0] || "#").toUpperCase()}</div>
                <div class="chat-meta">
                    <div class="chat-top">
                        <span class="bold"></span>
                        ${c.unread > 0 ? `<span class="badge">${c.unread}</span>` : ""}
                    </div>
                    <div class="chat-preview"></div>
                </div>
            `;
            item.querySelector(".bold").textContent = c.title;
            item.querySelector(".chat-preview").textContent = preview;
            list.appendChild(item);
        });
    }

    if (needle.length >= 2) {
        try {
            const users = await api("GET", "/api/users/search?q=" + encodeURIComponent(needle));
            const knownIds = new Set(chats.filter(c => c.type === "dm" && c.peer).map(c => c.peer.id));
            const newUsers = users.filter(u => !knownIds.has(u.id));
            if (newUsers.length > 0) {
                list.innerHTML += `<div class="list-title">Люди в iChat</div>`;
                newUsers.forEach(u => {
                    const item = document.createElement("div");
                    item.className = "chat-item";
                    item.onclick = async () => {
                        const chat = await api("POST", "/api/chats/dm", { username: u.username });
                        document.getElementById("search-input").value = "";
                        await loadChats();
                        openChat(chat.id);
                    };
                    item.innerHTML = `
                        <div class="ava">${u.avatar_url ? `<img src="${u.avatar_url}">` : u.display_name[0].toUpperCase()}</div>
                        <div class="chat-meta">
                            <div class="bold"></div>
                            <div class="sub">@${u.username}</div>
                        </div>
                    `;
                    item.querySelector(".bold").textContent = u.display_name;
                    list.appendChild(item);
                });
            }
        } catch {}
    }
}
// === ОКНО ПЕРЕПИСКИ ===
async function openChat(chatId) {
    activeChatId = chatId;
    document.getElementById("app-screen").classList.add("in-chat");
    document.getElementById("empty-pane").style.display = "none";
    document.getElementById("conv-pane").style.display = "flex";
    cancelCtx();
    clearAttach();
    renderHeader();
    renderSidebar();

    const data = await api("GET", `/api/chats/${chatId}/messages`);
    messages = data.messages || [];
    hasMore = Boolean(data.has_more);
    renderMessages(true);

    const chat = chats.find(c => c.id === chatId);
    if (chat && chat.unread > 0 && messages.length > 0) {
        chat.unread = 0;
        renderSidebar();
        api("POST", `/api/chats/${chatId}/read`, { message_id: messages[messages.length - 1].id }).catch(() => {});
    }
}

function closeChat() {
    activeChatId = null;
    document.getElementById("app-screen").classList.remove("in-chat");
    document.getElementById("conv-pane").style.display = "none";
    document.getElementById("empty-pane").style.display = "flex";
    renderSidebar();
}

function renderHeader() {
    const chat = chats.find(c => c.id === activeChatId);
    if (!chat) return;
    document.getElementById("chat-title").textContent = chat.title;
    const avaUrl = chat.type === "dm" && chat.peer ? chat.peer.avatar_url : chat.avatar_url;
    setAva(document.getElementById("chat-ava"), avaUrl, chat.title);

    const sub = document.getElementById("chat-sub");
    if (typingMap.has(chat.id)) {
        sub.textContent = "печатает...";
        sub.className = "sub online";
    } else if (chat.type === "dm" && chat.peer) {
        const on = onlineSet.has(chat.peer.id);
        sub.textContent = on ? "в сети" : "@" + chat.peer.username;
        sub.className = on ? "sub online" : "sub";
    } else {
        sub.textContent = `${chat.member_count || 0} участников`;
        sub.className = "sub";
    }
}

async function loadOlder() {
    if (!activeChatId || !hasMore || messages.length === 0) return;
    const oldestId = messages[0].id;
    const data = await api("GET", `/api/chats/${activeChatId}/messages?before=${oldestId}`);
    const older = data.messages || [];
    messages = [...older, ...messages];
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
        const meta = document.createElement("div");
        meta.className = "b-meta";
        meta.textContent = (m.edited_at && !m.deleted ? "изм. " : "") + timeStr;
        bubble.appendChild(meta);
        row.appendChild(bubble);

        if (!m.deleted) {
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
                    showCtx("Редактирование сообщения");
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

function showCtx(text) {
    document.getElementById("ctx-text").textContent = text;
    document.getElementById("ctx-bar").style.display = "flex";
    document.getElementById("msg-inp").focus();
}

function cancelCtx() {
    replyTo = null; editMsg = null;
    document.getElementById("ctx-bar").style.display = "none";
}

function onFileSelect(e) {
    const f = e.target.files[0];
    if (!f) return;
    attachFile = f;
    document.getElementById("attach-name").textContent = "📎 " + f.name;
    document.getElementById("attach-bar").style.display = "flex";
}

function clearAttach() {
    attachFile = null;
    document.getElementById("file-inp").value = "";
    document.getElementById("attach-bar").style.display = "none";
}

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

    try {
        if (editMsg) {
            await api("PATCH", `/api/messages/${editMsg.id}`, { text });
            inp.value = "";
            cancelCtx();
            openChat(activeChatId);
            return;
        }

        let image_url = "";
        if (attachFile) {
            const fd = new FormData();
            fd.append("file", attachFile);
            const up = await api("POST", "/api/upload/image", fd, true);
            image_url = up.image_url || "";

        }

        const msg = await api("POST", `/api/chats/${activeChatId}/messages`, {
            text,
            image_url,
            reply_to_id: replyTo ? replyTo.id : null
        });

        inp.value = "";
        cancelCtx();
        clearAttach();

        if (!messages.some(m => m.id === msg.id)) {
            messages.push(msg);
            renderMessages(true);
        }
        loadChats();
    } catch (err) {
        alert(err.message);
    }
}
// === WEBSOCKET ===
function connectWS() {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    ws = new WebSocket(`${scheme}://${location.host}/ws`);
    ws.onopen = () => setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send('{"type":"ping"}'), 25000);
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
                if (!messages.some(m => m.id === ev.message.id)) {
                    messages.push(ev.message);
                    renderMessages(true);
                }
            }
            loadChats();
        } else if ((ev.type === "message_edited" || ev.type === "message_deleted") && (ev.chat_id === activeChatId || ev.message?.chat_id === activeChatId)) {
            openChat(activeChatId);
        } else if (ev.type === "chat_new" || ev.type === "chat_updated" || ev.type === "chat_removed") {
            loadChats();
        } else if (ev.type === "user_status" && ev.user_id === me.id) {
            me.status = ev.status;
            paintMe();
            if (ev.status === "banned") location.reload();
        }
    };
}

// === МОДАЛЬНЫЕ ОКНА (ПРОФИЛЬ, НАСТРОЙКИ, ГРУППЫ, АДМИНКА) ===
function closeModal() { document.getElementById("modal-bg").style.display = "none"; }

function openModal(tab) {
    document.getElementById("modal-bg").style.display = "flex";
    const tabsEl = document.getElementById("modal-tabs");
    if (tab === "group") {
        document.getElementById("modal-title").textContent = "Новая группа";
        tabsEl.style.display = "none";
        document.getElementById("modal-body").innerHTML = `
            <input id="grp-title" placeholder="Название группы" maxlength="60">
            <input id="grp-users" placeholder="Участники через запятую (@user1, @user2)">
            <button class="btn-primary" onclick="createGroup()">Создать группу</button>
        `;
        return;
    }

    document.getElementById("modal-title").textContent = "Настройки";
    tabsEl.style.display = "flex";
    tabsEl.innerHTML = `
        <button class="${tab === 'profile' ? 'active' : ''}" onclick="openModal('profile')">Профиль</button>
        <button class="${tab === 'look' ? 'active' : ''}" onclick="openModal('look')">Вид</button>
        ${me.role === "admin" ? `<button class="${tab === 'admin' ? 'active' : ''}" onclick="openModal('admin')">Админка</button>` : ""}
    `;

    const body = document.getElementById("modal-body");
    if (tab === "profile") {
        const avaHtml = me.avatar_url ? `<img src="${me.avatar_url}" alt="">` : me.display_name[0].toUpperCase();
        body.innerHTML = `
            <div style="display:flex;align-items:center;gap:12px">
                <div class="ava" style="width:54px;height:54px">${avaHtml}</div>
                <button class="btn-small" onclick="document.getElementById('ava-inp').click()">Сменить аватар</button>
                <input id="ava-inp" type="file" accept="image/*" style="display:none" onchange="uploadAva(event)">
            </div>
            <input id="set-name" value="${me.display_name}" placeholder="Имя в чате">
            <input id="set-user" value="${me.username}" placeholder="Юзернейм">
            <button class="btn-primary" onclick="saveProfile()">Сохранить</button>
            <button class="btn-danger" onclick="logout()">Выйти из аккаунта</button>
        `;
    } else if (tab === "look") {
        const curAcc = localStorage.getItem("ichat_accent") || "#89b4fa";
        const swatchesHtml = ACCENTS.map(c => `<button class="swatch ${curAcc === c ? 'active' : ''}" style="background:${c}" onclick="setAccent('${c}')"></button>`).join("");
        body.innerHTML = `
            <div class="sub">Акцентный цвет</div>
            <div class="swatches">${swatchesHtml}</div>
            <div class="sub">Размер шрифта сообщений</div>
            <div class="tabs">
                <button onclick="setFontSize('13px')">Мелкий</button>
                <button onclick="setFontSize('15px')">Обычный</button>
                <button onclick="setFontSize('18px')">Крупный</button>
            </div>
        `;
    } else if (tab === "admin") {
        loadAdminPanel();
    }
}

function setAccent(c) {
    document.documentElement.style.setProperty("--accent", c);
    localStorage.setItem("ichat_accent", c);
    openModal("look");
}

function setFontSize(s) {
    document.documentElement.style.setProperty("--msg-size", s);
    localStorage.setItem("ichat_size", s);
}

async function uploadAva(e) {
    const f = e.target.files[0];
    if (!f) return;
    const fd = new FormData();
    fd.append("file", f);
    const up = await api("POST", "/api/uploads", fd, true);
    me = await api("PATCH", "/api/me", { avatar_url: up.url });
    paintMe();
    openModal("profile");
}

async function saveProfile() {
    me = await api("PATCH", "/api/me", {
        display_name: document.getElementById("set-name").value.trim(),
        username: document.getElementById("set-user").value.trim()
    });
    paintMe();
    closeModal();
}

async function createGroup() {
    const title = document.getElementById("grp-title").value.trim();
    const raw = document.getElementById("grp-users").value;
    const usernames = raw.split(",").map(s => s.trim()).filter(Boolean);
    if (!title) return;
    const chat = await api("POST", "/api/chats/group", { title, usernames });
    closeModal();
    await loadChats();
    openChat(chat.id);
}

async function logout() {
    await api("POST", "/api/auth/logout").catch(() => {});
    location.reload();
}

async function loadAdminPanel() {
    const body = document.getElementById("modal-body");
    body.innerHTML = "Загрузка...";
    const data = await api("GET", "/api/admin/overview");
    const usersHtml = (data.users || []).map(u => {
        const stLabel = u.status === "frozen" ? "❄️ Заморожен" : (u.status === "banned" ? "⛔ Бан" : "🟢 Активен");
        const btns = u.id === me.id ? "" : `
            <div class="admin-btns">
                <button class="btn-small" onclick="admUser(${u.id}, '${u.status === 'frozen' ? 'active' : 'frozen'}')">${u.status === "frozen" ? "Разморозить" : "❄️ Заморозить"}</button>
                <button class="btn-danger" onclick="admUser(${u.id}, '${u.status === 'banned' ? 'active' : 'banned'}')">${u.status === "banned" ? "Разбанить" : "⛔ Бан"}</button>
                ${u.last_ip ? `<button class="btn-danger" onclick="admBanIp('${u.last_ip}')">🌐 Бан IP</button>` : ""}
            </div>
        `;
        return `<div class="admin-card"><div class="chat-top"><span><b>${u.display_name}</b> (@${u.username})</span><span>${stLabel}</span></div><div class="sub">IP: ${u.last_ip || "—"}</div>${btns}</div>`;
    }).join("");

    const ipsHtml = (data.banned_ips || []).length
        ? data.banned_ips.map(b => `<div class="admin-card"><div class="chat-top"><span>${b.ip}</span><button class="btn-small" onclick="admUnbanIp('${b.ip}')">Разбанить</button></div></div>`).join("")
        : "Нет заблокированных IP";

    body.innerHTML = `<div class="bold">Пользователи</div>${usersHtml}<div class="bold" style="margin-top:8px">Заблокированные IP</div>${ipsHtml}`;
}

async function admUser(id, status) {
    await api("PATCH", `/api/admin/users/${id}`, { status });
    loadAdminPanel();
}

async function admBanIp(ip) {
    await api("POST", "/api/admin/ip-bans", { ip });
    loadAdminPanel();
}

async function admUnbanIp(ip) {
    await api("DELETE", `/api/admin/ip-bans/${encodeURIComponent(ip)}`);
    loadAdminPanel();
}

function openChatInfo() {
    const chat = chats.find(c => c.id === activeChatId);
    if (!chat) return;
    document.getElementById("modal-bg").style.display = "flex";
    document.getElementById("modal-title").textContent = chat.title;
    document.getElementById("modal-tabs").style.display = "none";
    const subText = chat.type === "dm" && chat.peer ? "@" + chat.peer.username : `${chat.member_count || 0} участников`;
    const leaveBtn = chat.type === "group" ? `<button class="btn-danger" onclick="leaveCurrentGroup()">Покинуть группу</button>` : "";
    document.getElementById("modal-body").innerHTML = `<div class="sub">${subText}</div>${leaveBtn}`;
}

async function leaveCurrentGroup() {
    if (!activeChatId) return;
    await api("DELETE", `/api/chats/${activeChatId}/members/me`);
    closeModal();
    closeChat();
    loadChats();
}
