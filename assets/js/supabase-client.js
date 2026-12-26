"use strict";

/**
 * Lightweight, zero-dependency Supabase Auth & PostgREST client for
 * TrustBridge Finance Ltd.
 *
 * Uses ONLY the public Supabase publishable key (safe alongside RLS).
 * Never place service_role / secret keys in client-side JavaScript.
 *
 * TODO(security): For production deployment, move session storage behind a
 * Backend-for-Frontend (BFF) using HttpOnly, Secure, SameSite=Lax cookies
 * instead of browser memory/sessionStorage.
 */
(function (global) {
    const SUPABASE_URL = 'https://bzrctbmqltznbkdnkjyz.supabase.co';
    const SUPABASE_KEY = 'sb_publishable_os3CCAoFUJjo5UVm3iiLTw_kpYB58IN';
    const SESSION_KEY = 'tbf_auth_session';

    // Store session in sessionStorage (cleared when browser tab closes) rather
    // than persistent localStorage to narrow token exposure window.
    function loadSession() {
        try {
            const raw = global.sessionStorage.getItem(SESSION_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (!parsed || !parsed.access_token || !parsed.user) return null;
            return parsed;
        } catch {
            return null;
        }
    }

    function saveSession(session) {
        if (!session) {
            global.sessionStorage.removeItem(SESSION_KEY);
            return;
        }
        const safeSession = {
            access_token: session.access_token,
            refresh_token: session.refresh_token,
            expires_at: session.expires_at || (Math.floor(Date.now() / 1000) + (session.expires_in || 3600)),
            token_type: session.token_type || 'bearer',
            user: {
                id: session.user.id,
                email: session.user.email,
                user_metadata: session.user.user_metadata || {}
            }
        };
        global.sessionStorage.setItem(SESSION_KEY, JSON.stringify(safeSession));
    }

    function clearSession() {
        global.sessionStorage.removeItem(SESSION_KEY);
    }

    function baseHeaders(token, extra) {
        const headers = {
            apikey: SUPABASE_KEY,
            'Content-Type': 'application/json'
        };
        if (token) {
            headers.Authorization = `Bearer ${token}`;
        }
        return Object.assign(headers, extra || {});
    }

    async function parseResponse(res) {
        const text = await res.text();
        let data = null;
        if (text) {
            try {
                data = JSON.parse(text);
            } catch {
                data = text;
            }
        }
        if (!res.ok) {
            const message =
                (data && typeof data === 'object' && (data.msg || data.message || data.error_description || data.error)) ||
                `Request failed (${res.status})`;
            const err = new Error(message);
            err.status = res.status;
            err.details = data;
            throw err;
        }
        return data;
    }

    async function refreshSessionIfNeeded() {
        const session = loadSession();
        if (!session) return null;
        const now = Math.floor(Date.now() / 1000);
        if (session.expires_at && session.expires_at > now + 60) {
            return session;
        }
        if (!session.refresh_token) {
            clearSession();
            return null;
        }
        try {
            const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
                method: 'POST',
                headers: baseHeaders(null),
                body: JSON.stringify({ refresh_token: session.refresh_token })
            });
            const refreshed = await parseResponse(res);
            saveSession(refreshed);
            return loadSession();
        } catch {
            clearSession();
            return null;
        }
    }

    async function getAccessToken() {
        const session = await refreshSessionIfNeeded();
        return session ? session.access_token : null;
    }

    const auth = {
        getSession() {
            return loadSession();
        },
        async ensureSession() {
            return refreshSessionIfNeeded();
        },
        async signUp({ email, password, fullName }) {
            const redirectTo = `${global.location.origin}/login.html`;
            const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
                method: 'POST',
                headers: baseHeaders(null),
                body: JSON.stringify({
                    email: String(email || '').trim().toLowerCase(),
                    password: String(password || ''),
                    data: { full_name: String(fullName || '').trim() },
                    options: { emailRedirectTo: redirectTo }
                })
            });
            const data = await parseResponse(res);
            if (data && data.access_token && data.user) {
                saveSession(data);
            }
            return data;
        },
        async signIn({ email, password }) {
            const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
                method: 'POST',
                headers: baseHeaders(null),
                body: JSON.stringify({
                    email: String(email || '').trim().toLowerCase(),
                    password: String(password || '')
                })
            });
            const data = await parseResponse(res);
            if (data && data.access_token && data.user) {
                saveSession(data);
            }
            return data;
        },
        async signOut() {
            const session = loadSession();
            try {
                if (session && session.access_token) {
                    await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
                        method: 'POST',
                        headers: baseHeaders(session.access_token)
                    });
                }
            } catch {
                // Always clear local session even if remote logout fails
            }
            clearSession();
        },
        async getUser() {
            const token = await getAccessToken();
            if (!token) return null;
            const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
                method: 'GET',
                headers: baseHeaders(token)
            });
            return parseResponse(res);
        }
    };

    const db = {
        async select(table, queryString, requireAuth = false) {
            const token = await getAccessToken();
            if (requireAuth && !token) {
                throw new Error('Please sign in to continue.');
            }
            const qs = queryString ? `?${queryString}` : '';
            const res = await fetch(`${SUPABASE_URL}/rest/v1/${encodeURIComponent(table)}${qs}`, {
                method: 'GET',
                headers: baseHeaders(token)
            });
            return parseResponse(res);
        },
        async insert(table, payload, options = {}) {
            const token = await getAccessToken();
            const prefer = options.returnRow === false ? 'return=minimal' : 'return=representation';
            const res = await fetch(`${SUPABASE_URL}/rest/v1/${encodeURIComponent(table)}`, {
                method: 'POST',
                headers: baseHeaders(token, { Prefer: prefer }),
                body: JSON.stringify(payload)
            });
            return parseResponse(res);
        },
        async update(table, queryString, payload) {
            const token = await getAccessToken();
            if (!token) throw new Error('Please sign in to continue.');
            const res = await fetch(`${SUPABASE_URL}/rest/v1/${encodeURIComponent(table)}?${queryString}`, {
                method: 'PATCH',
                headers: baseHeaders(token, { Prefer: 'return=representation' }),
                body: JSON.stringify(payload)
            });
            return parseResponse(res);
        },
        async remove(table, queryString) {
            const token = await getAccessToken();
            if (!token) throw new Error('Please sign in to continue.');
            const res = await fetch(`${SUPABASE_URL}/rest/v1/${encodeURIComponent(table)}?${queryString}`, {
                method: 'DELETE',
                headers: baseHeaders(token, { Prefer: 'return=minimal' })
            });
            return parseResponse(res);
        },
        async rpc(fnName, args) {
            const token = await getAccessToken();
            if (!token) throw new Error('Please sign in to continue.');
            const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${encodeURIComponent(fnName)}`, {
                method: 'POST',
                headers: baseHeaders(token),
                body: JSON.stringify(args || {})
            });
            return parseResponse(res);
        }
    };

    function formatCurrency(value, currency = 'USD') {
        const num = Number(value) || 0;
        try {
            return new Intl.NumberFormat('en-US', {
                style: 'currency',
                currency
            }).format(num);
        } catch {
            return `$${num.toFixed(2)}`;
        }
    }

    function formatDate(iso) {
        if (!iso) return '—';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '—';
        return d.toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric'
        });
    }

    function notify(status, message) {
        const safeMsg = String(message || '');
        if (typeof global.notify === 'function') {
            global.notify(status, safeMsg);
            return;
        }
        if (typeof global.iziToast !== 'undefined' && global.iziToast[status]) {
            global.iziToast[status]({
                title: status.charAt(0).toUpperCase() + status.slice(1),
                message: safeMsg,
                position: 'topRight'
            });
        }
    }

    global.TBF = {
        url: SUPABASE_URL,
        auth,
        db,
        formatCurrency,
        formatDate,
        notify
    };
})(window);

