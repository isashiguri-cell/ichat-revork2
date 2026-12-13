// Оформление: тема, акцентный цвет, размер текста. Хранится в браузере.

export const ACCENTS = [
    { id: 'plum',   name: 'Слива',    color: '#B0357F', ink: '#FFFFFF', textLight: '#B0357F', textDark: '#EE92C8' },
    { id: 'cobalt', name: 'Кобальт',  color: '#2F5BEA', ink: '#FFFFFF', textLight: '#2F5BEA', textDark: '#9DB4FF' },
    { id: 'teal',   name: 'Бирюза',   color: '#0B7A6A', ink: '#FFFFFF', textLight: '#0B7A6A', textDark: '#5FD3BF' },
    { id: 'amber',  name: 'Янтарь',   color: '#F2B01E', ink: '#2A1E00', textLight: '#8A5F00', textDark: '#F2B01E' },
    { id: 'red',    name: 'Красный',  color: '#D63D33', ink: '#FFFFFF', textLight: '#C0332A', textDark: '#FF8F86' },
];

export const SIZES = [
    { id: 'small', name: 'Мелкий', px: 14 },
    { id: 'normal', name: 'Обычный', px: 15 },
    { id: 'large', name: 'Крупный', px: 17 },
];

const KEY = 'ichat.prefs';
const DEFAULTS = { theme: 'auto', accent: 'plum', size: 'normal' };

function load() {
    try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
    catch { return { ...DEFAULTS }; }
}

export const prefs = load();

function resolvedTheme() {
    if (prefs.theme !== 'auto') return prefs.theme;
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyPrefs() {
    const root = document.documentElement;
    const theme = resolvedTheme();
    const accent = ACCENTS.find(a => a.id === prefs.accent) || ACCENTS[0];
    const size = SIZES.find(s => s.id === prefs.size) || SIZES[1];
    root.dataset.theme = theme;
    root.style.setProperty('--accent', accent.color);
    root.style.setProperty('--accent-ink', accent.ink);
    root.style.setProperty('--accent-text', theme === 'dark' ? accent.textDark : accent.textLight);
    root.style.setProperty('--msg-fs', size.px + 'px');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', accent.color);
}

export function setPref(key, value) {
    prefs[key] = value;
    try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* приватный режим */ }
    applyPrefs();
}

matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (prefs.theme === 'auto') applyPrefs();
});
