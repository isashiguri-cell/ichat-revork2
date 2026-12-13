import { bus, state } from './state.js';

export class ApiError extends Error {
    constructor(message, status) { super(message); this.status = status; }
}

async function request(method, url, body, isForm = false) {
    let res;
    try {
        res = await fetch(url, {
            method,
            credentials: 'same-origin',
            headers: body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : undefined,
            body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
        });
    } catch {
        throw new ApiError('Нет связи с сервером', 0);
    }
    let data = null;
    try { data = await res.json(); } catch { /* пустой ответ */ }
    if (!res.ok) {
        if (res.status === 401 && state.me) bus.emit('unauthorized');
        const message = typeof data?.detail === 'string' ? data.detail
            : res.status === 422 ? 'Проверьте введённые данные'
            : res.status === 429 ? 'Слишком часто, подождите немного'
            : 'Что-то пошло не так, попробуйте ещё раз';
        throw new ApiError(message, res.status);
    }
    return data;
}

export const api = {
    get: url => request('GET', url),
    post: (url, body = {}) => request('POST', url, body),
    patch: (url, body = {}) => request('PATCH', url, body),
    del: url => request('DELETE', url),
    upload: (url, formData) => request('POST', url, formData, true),
};
