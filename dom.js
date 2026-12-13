// Помощники для DOM. Текст пользователей всегда вставляется как текст, а не как HTML.
import { isOnline } from './state.js';

export const $ = (selector, root = document) => root.querySelector(selector);

export function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
        if (value == null || value === false) continue;
        if (key === 'class') el.className = value;
        else if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value);
        else if (value === true) el.setAttribute(key, '');
        else el.setAttribute(key, value);
    }
    for (const child of children.flat(Infinity)) {
        if (child == null || child === false) continue;
        el.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return el;
}

// ---------- иконки ----------
const ICONS = {
    send: 'M22 2L11 13|M22 2l-7 20-4-9-9-4 20-7z',
    attach: 'M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5',
    search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z|M21 21l-4.3-4.3',
    sliders: 'M4 6h9|M17 6h3|M4 12h3|M11 12h9|M4 18h11|M19 18h1|M15 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4z|M9 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z|M17 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    back: 'M15 18l-6-6 6-6',
    close: 'M18 6L6 18|M6 6l12 12',
    reply: 'M9 14L4 9l5-5|M4 9h10a6 6 0 0 1 6 6v3',
    edit: 'M12 20h9|M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
    trash: 'M3 6h18|M8 6V4h8v2|M19 6l-1 14H6L5 6|M10 11v5|M14 11v5',
    more: 'M12 12h.01|M5 12h.01|M19 12h.01',
    users: 'M17 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2|M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z|M21 21v-2a4 4 0 0 0-3-3.9|M16 3.1a4 4 0 0 1 0 7.8',
    userPlus: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2|M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z|M19 8v6|M22 11h-6',
    check: 'M5 12l5 5L20 7',
    checks: 'M2 12.5l4.5 4.5L15 8.5|M10 15.5l1.5 1.5L21 7.5',
    down: 'M12 5v14|M19 12l-7 7-7-7',
    refresh: 'M23 4v6h-6|M1 20v-6h6|M3.5 9a9 9 0 0 1 15-3.4L23 10|M1 14l4.5 4.4A9 9 0 0 0 20.5 15',
    logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4|M16 17l5-5-5-5|M21 12H9',
    copy: 'M9 9h11v11H9z|M5 15H4V4h11v1',
    shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
};

export function icon(name, size = 20) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    for (const [k, v] of Object.entries({
        viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
        'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
    })) svg.setAttribute(k, v);
    for (const d of (ICONS[name] || '').split('|')) {
        const path = document.createElementNS(NS, 'path');
        path.setAttribute('d', d);
        svg.append(path);
    }
    return svg;
}

// ---------- аватары ----------
function colorFor(text) {
    let hash = 0;
    for (const ch of text) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
    return `hsl(${hash % 360} 38% 40%)`;
}

function initials(name) {
    const parts = (name || '?').trim().split(/\s+/).filter(Boolean);
