"use strict";

(function () {
    const statusBox = document.getElementById('authStatus');

    function showStatus(type, message) {
        if (!statusBox) return;
        statusBox.className = `tbf-status-box show is-${type}`;
        statusBox.textContent = String(message || '');
    }

    // Redirect already signed-in users straight to dashboard
    if (window.TBF && window.TBF.auth) {
        window.TBF.auth.ensureSession().then((session) => {
            if (session) {
                window.location.href = './dashboard.html';
            }
        });
    }

    const registerForm = document.getElementById('registerForm');
    if (registerForm) {
        registerForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const fullName = String(document.getElementById('regFullName').value || '').trim();
            const email = String(document.getElementById('regEmail').value || '').trim().toLowerCase();
            const password = String(document.getElementById('regPassword').value || '');
            const confirmPassword = String(document.getElementById('regConfirmPassword').value || '');
            const termsChecked = Boolean(document.getElementById('regTerms').checked);
            const submitBtn = document.getElementById('registerSubmit');

            if (!fullName || fullName.length < 2) {
                showStatus('error', 'Please enter your full name.');
                return;
            }
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                showStatus('error', 'Please enter a valid email address.');
                return;
            }
            if (password.length < 8) {
                showStatus('error', 'Password must be at least 8 characters long.');
                return;
            }
            if (password !== confirmPassword) {
                showStatus('error', 'Passwords do not match.');
                return;
            }
            if (!termsChecked) {
                showStatus('error', 'Please agree to the Terms of Service and Privacy Policy.');
                return;
            }

            submitBtn.disabled = true;
            submitBtn.textContent = 'Creating account...';

            try {
                const res = await window.TBF.auth.signUp({ email, password, fullName });
                if (res && res.access_token) {
                    showStatus('success', 'Account created! Redirecting to your dashboard...');
                    setTimeout(() => {
                        window.location.href = './dashboard.html';
                    }, 800);
                } else {
                    showStatus(
                        'success',
                        'Account created! Please check your email inbox to confirm your email address, then sign in.'
                    );
                    registerForm.reset();
                }
            } catch (err) {
                showStatus('error', err.message || 'Could not create account. Please try again.');
            } finally {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Create Account';
            }
        });
    }

    const loginForm = document.getElementById('loginForm');
    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const email = String(document.getElementById('loginEmail').value || '').trim().toLowerCase();
            const password = String(document.getElementById('loginPassword').value || '');
            const submitBtn = document.getElementById('loginSubmit');

            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                showStatus('error', 'Please enter a valid email address.');
                return;
            }
            if (!password) {
                showStatus('error', 'Please enter your password.');
                return;
            }

            submitBtn.disabled = true;
            submitBtn.textContent = 'Signing in...';

            try {
                await window.TBF.auth.signIn({ email, password });
                showStatus('success', 'Signed in! Redirecting to your dashboard...');
                setTimeout(() => {
                    window.location.href = './dashboard.html';
                }, 400);
            } catch (err) {
                showStatus('error', err.message || 'Invalid email or password.');
            } finally {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Sign In';
            }
        });
    }
})();

