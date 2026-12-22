'use strict';

(() => {
    const byId = id => document.getElementById(id);
    const error = message => {
        const el = byId('login-error');
        if (el) { el.textContent = message; el.style.display = 'block'; }
    };
    const clearAuth = () => {
        localStorage.removeItem('ciq_token');
        localStorage.removeItem('ciq_user');
    };
    const cleanUrl = () => {
        const url = new URL(window.location.href);
        for (const key of ['token', 'oauth', 'error']) url.searchParams.delete(key);
        history.replaceState({}, document.title, url.pathname + url.search + url.hash);
    };
    const errorMessages = Object.freeze({
        account_link_required: 'This account is already registered. Sign in using your original method or contact your workspace administrator.',
        unverified_email: 'Your identity provider did not confirm a verified email address.',
        google_sso_not_configured: 'Google sign-in is not currently configured.',
        microsoft_sso_not_configured: 'Microsoft sign-in is not currently configured.',
        session_expired: 'Sign-in could not be completed. Please sign in again.'
    });
    async function api(endpoint, body, token) {
        const response = await fetch(endpoint, {
            method: 'POST', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
            body: JSON.stringify(body || {})
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.success) throw new Error('The request could not be completed. Please check your details and try again.');
        return data;
    }
    async function enterWorkspace({ token, user }) {
        if (typeof token !== 'string' || !token || !user || typeof user !== 'object') throw new Error('Sign-in session expired. Please try again.');
        await api('/api/auth/workspace-access', {}, token);
        localStorage.setItem('ciq_token', token);
        localStorage.setItem('ciq_user', JSON.stringify(user));
        sessionStorage.setItem('ciq_workspace_navigation', '1');
        location.replace('/');
    }
    function busy(btnId, fn) {
        return async function() {
            const btn = byId(btnId);
            if (btn.disabled) return;
            btn.disabled = true;
            byId('login-error').style.display = 'none';
            try { await fn(); } catch (err) { error(err.message || 'The request could not be completed.'); }
            finally { btn.disabled = false; }
        };
    }
    window.login = busy('login-btn', async () => {
        const data = await api('/api/auth/login', { email: byId('login-email').value.trim(), password: byId('login-password').value });
        await enterWorkspace(data);
    });
    window.registerAccount = busy('register-btn', async () => {
        const data = await api('/api/auth/register', { displayName: byId('register-name').value.trim(), email: byId('register-email').value.trim(), password: byId('register-password').value });
        await enterWorkspace(data);
    });
    window.requestPasswordReset = busy('forgot-btn', async () => {
        const data = await api('/api/auth/forgot-password', { email: byId('forgot-email').value.trim() });
        const el = byId('auth-success');
        el.textContent = data.message || 'Contact your workspace administrator to reset your CloudObjectIQ password.';
        el.style.display = 'block';
    });
    window.toggleAuthMode = function(mode) {
        if (!['login','register','forgot'].includes(mode)) mode = 'login';
        for (const key of ['login','register','forgot']) byId(key+'-form').style.display = mode === key ? 'flex' : 'none';
        byId('oauth-section').style.display = mode === 'forgot' ? 'none' : 'block';
        byId('login-error').style.display = byId('auth-success').style.display = 'none';
        const registration = mode === 'register';
        byId('auth-card-title').textContent = registration ? 'Create your CloudObjectIQ account' : mode === 'forgot' ? 'Reset your CloudObjectIQ password' : 'Sign in to CloudObjectIQ';
        byId('auth-card-subtitle').textContent = registration ? 'Create a separate CloudObjectIQ account' : mode === 'forgot' ? 'Request account recovery' : 'Access your workspace and query cost controls';
        byId('auth-switch-prompt').textContent = registration ? 'Already have an account?' : "Don't have an account?";
        const button = byId('auth-switch-btn');
        button.textContent = registration ? 'Sign in' : 'Sign up';
        button.removeAttribute('onclick');
        button.onclick = () => window.toggleAuthMode(registration ? 'login' : 'register');
    };

    (async () => {
        const params = new URLSearchParams(location.search);
        // Never accept an API bearer from a query string.
        if (params.has('token')) {
            cleanUrl(); clearAuth(); error(errorMessages.session_expired); return;
        }
        if (params.has('error')) {
            cleanUrl(); clearAuth(); error(Object.hasOwn(errorMessages, params.get('error')) ? errorMessages[params.get('error')] : 'Sign-in failed. Please try again.'); return;
        }
        try {
            if (params.get('oauth') === 'complete') {
                cleanUrl(); clearAuth();
                await enterWorkspace(await api('/api/auth/session', {}));
                return;
            }
            const attempted = sessionStorage.getItem('ciq_workspace_navigation');
            sessionStorage.removeItem('ciq_workspace_navigation');
            if (attempted) { clearAuth(); error('Workspace access could not be established. Please ensure browser cookies are enabled and sign in again.'); return; }
            // Existing sessions can obtain the shell using their valid bearer; no password needed.
            const token = localStorage.getItem('ciq_token');
            const saved = localStorage.getItem('ciq_user');
            if (token && saved) await enterWorkspace({ token, user: JSON.parse(saved) });
        } catch (_) { clearAuth(); error('Your previous sign-in could not be completed. Please sign in again.'); }
    })();
})();
