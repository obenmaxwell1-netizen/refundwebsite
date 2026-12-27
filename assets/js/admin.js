"use strict";

(function () {
    const { auth, db, formatCurrency, formatDate, notify } = window.TBF;
    let activeAdjustAccountId = null;
    let policyPagesCache = [];
    let loanPlanNames = new Map();

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }

    function badge(status) {
        const val = String(status || 'unknown').toLowerCase();
        return el('span', `tbf-badge tbf-badge-${val}`, val);
    }

    function emptyRow(tbody, colSpan, message) {
        const tr = document.createElement('tr');
        const td = el('td', 'tbf-empty-state', message);
        td.setAttribute('colspan', String(colSpan));
        tr.appendChild(td);
        tbody.replaceChildren(tr);
    }

    async function loadUsers() {
        const tbody = document.getElementById('adminUsersBody');
        const rows = await db.rpc('admin_list_users', {});
        document.getElementById('kpiUsers').textContent = String((rows || []).length);

        if (!rows || !rows.length) {
            return emptyRow(tbody, 7, 'No registered users yet.');
        }

        const frag = document.createDocumentFragment();
        rows.forEach((u) => {
            const tr = document.createElement('tr');

            const userTd = document.createElement('td');
            userTd.appendChild(el('div', 'fw-semibold', u.full_name || '—'));
            userTd.appendChild(el('div', 'small text-muted', u.email || '—'));
            tr.appendChild(userTd);

            tr.appendChild(el('td', '', u.account_number || '—'));
            tr.appendChild(el('td', 'fw-semibold', u.account_id ? formatCurrency(u.balance) : '—'));
            tr.appendChild(el('td', '', u.role));

            // KYC select
            const kycTd = document.createElement('td');
            const kycSel = el('select', 'form-select form-select-sm');
            ['unverified', 'pending', 'verified', 'rejected'].forEach((s) => {
                const o = el('option', '', s);
                o.value = s;
                if (u.kyc_status === s) o.selected = true;
                kycSel.appendChild(o);
            });
            kycSel.addEventListener('change', async () => {
                try {
                    await db.rpc('admin_update_kyc', { p_user_id: u.user_id, p_status: kycSel.value });
                    notify('success', `KYC updated to ${kycSel.value}.`);
                } catch (err) {
                    notify('error', err.message || 'Could not update KYC.');
                    await loadUsers();
                }
            });
            kycTd.appendChild(kycSel);
            tr.appendChild(kycTd);

            // Account status select
            const acctTd = document.createElement('td');
            if (u.account_id) {
                const stSel = el('select', 'form-select form-select-sm');
                ['active', 'frozen', 'closed'].forEach((s) => {
                    const o = el('option', '', s);
                    o.value = s;
                    if (u.account_status === s) o.selected = true;
                    stSel.appendChild(o);
                });
                stSel.addEventListener('change', async () => {
                    try {
                        await db.rpc('admin_set_account_status', {
                            p_account_id: u.account_id,
                            p_status: stSel.value
                        });
                        notify('success', `Account status updated to ${stSel.value}.`);
                    } catch (err) {
                        notify('error', err.message || 'Could not update account status.');
                        await loadUsers();
                    }
                });
                acctTd.appendChild(stSel);
            } else {
                acctTd.textContent = '—';
            }
            tr.appendChild(acctTd);

            // Audited adjustment button
            const actTd = document.createElement('td');
            if (u.account_id) {
                const adjBtn = el('button', 'btn btn-sm btn-outline-primary', 'Adjust');
                adjBtn.type = 'button';
                adjBtn.addEventListener('click', () => {
                    activeAdjustAccountId = u.account_id;
                    document.getElementById('adjAccountLabel').value =
                        `${u.account_number} (${u.email || u.full_name || 'user'}) — Current: ${formatCurrency(u.balance)}`;
                    document.getElementById('adjAmount').value = '';
                    document.getElementById('adjReason').value = '';
                    const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('adjustModal'));
                    modal.show();
                });
                actTd.appendChild(adjBtn);
            } else {
                actTd.textContent = '—';
            }
            tr.appendChild(actTd);

            frag.appendChild(tr);
        });
        tbody.replaceChildren(frag);
    }

    async function loadDeposits() {
        const tbody = document.getElementById('adminDepositsBody');
        const rows = await db.select('deposits', 'order=created_at.desc&limit=100', true);
        const pendingCount = (rows || []).filter((r) => r.status === 'pending').length;
        document.getElementById('kpiDeposits').textContent = String(pendingCount);

        if (!rows || !rows.length) {
            return emptyRow(tbody, 6, 'No deposits yet.');
        }

        const frag = document.createDocumentFragment();
        rows.forEach((d) => {
            const tr = document.createElement('tr');
            tr.appendChild(el('td', 'fw-semibold', d.reference));
            tr.appendChild(el('td', '', d.gateway));
            tr.appendChild(el('td', '', formatCurrency(d.amount)));
            const st = document.createElement('td');
            st.appendChild(badge(d.status));
            tr.appendChild(st);
            tr.appendChild(el('td', '', formatDate(d.created_at)));

            const act = document.createElement('td');
            if (d.status === 'pending') {
                const appBtn = el('button', 'btn btn-sm btn-success me-1', 'Approve');
                const rejBtn = el('button', 'btn btn-sm btn-outline-danger', 'Reject');
                appBtn.type = 'button';
                rejBtn.type = 'button';
                appBtn.addEventListener('click', () => reviewDeposit(d.id, 'approve'));
                rejBtn.addEventListener('click', () => reviewDeposit(d.id, 'reject'));
                act.appendChild(appBtn);
                act.appendChild(rejBtn);
            } else {
                act.textContent = '—';
            }
            tr.appendChild(act);
            frag.appendChild(tr);
        });
        tbody.replaceChildren(frag);
    }

    async function reviewDeposit(id, action) {
        try {
            await db.rpc('admin_review_deposit', { p_deposit_id: id, p_action: action });
            notify('success', `Deposit ${action === 'approve' ? 'approved & logged' : 'rejected'}.`);
            await Promise.all([loadDeposits(), loadUsers(), loadAuditLog()]);
        } catch (err) {
            notify('error', err.message || 'Deposit review failed.');
        }
    }

    async function loadWithdrawals() {
        const tbody = document.getElementById('adminWithdrawalsBody');
        const rows = await db.select('withdrawals', 'order=created_at.desc&limit=100', true);
        const pendingCount = (rows || []).filter((r) => r.status === 'pending').length;
        document.getElementById('kpiWithdrawals').textContent = String(pendingCount);

        if (!rows || !rows.length) {
            return emptyRow(tbody, 7, 'No withdrawals yet.');
        }

        const frag = document.createDocumentFragment();
        rows.forEach((w) => {
            const tr = document.createElement('tr');
            tr.appendChild(el('td', 'fw-semibold', w.reference));
            tr.appendChild(el('td', '', w.method));
            tr.appendChild(el('td', '', w.destination_masked));
            tr.appendChild(el('td', '', formatCurrency(w.amount)));
            const st = document.createElement('td');
            st.appendChild(badge(w.status));
            tr.appendChild(st);
            tr.appendChild(el('td', '', formatDate(w.created_at)));

            const act = document.createElement('td');
            if (w.status === 'pending') {
                const appBtn = el('button', 'btn btn-sm btn-success me-1', 'Approve');
                const rejBtn = el('button', 'btn btn-sm btn-outline-danger', 'Reject');
                appBtn.type = 'button';
                rejBtn.type = 'button';
                appBtn.addEventListener('click', () => reviewWithdrawal(w.id, 'approve'));
                rejBtn.addEventListener('click', () => reviewWithdrawal(w.id, 'reject'));
                act.appendChild(appBtn);
                act.appendChild(rejBtn);
            } else {
                act.textContent = '—';
            }
            tr.appendChild(act);
            frag.appendChild(tr);
        });
        tbody.replaceChildren(frag);
    }

    async function reviewWithdrawal(id, action) {
        try {
            await db.rpc('admin_review_withdrawal', { p_withdrawal_id: id, p_action: action });
            notify('success', `Withdrawal ${action === 'approve' ? 'approved & logged' : 'rejected'}.`);
            await Promise.all([loadWithdrawals(), loadUsers(), loadAuditLog()]);
        } catch (err) {
            notify('error', err.message || 'Withdrawal review failed.');
        }
    }

    async function loadLoans() {
        const tbody = document.getElementById('adminLoansBody');
        const rows = await db.select('loan_applications', 'order=created_at.desc&limit=100', true);
        const pendingCount = (rows || []).filter((r) => r.status === 'pending').length;
        document.getElementById('kpiLoans').textContent = String(pendingCount);

        if (!rows || !rows.length) {
            return emptyRow(tbody, 7, 'No loan applications yet.');
        }

        const frag = document.createDocumentFragment();
        rows.forEach((l) => {
            const tr = document.createElement('tr');
            tr.appendChild(el('td', 'fw-semibold', loanPlanNames.get(String(l.plan_id)) || `Plan #${l.plan_id}`));
            tr.appendChild(el('td', '', formatCurrency(l.requested_amount)));
            tr.appendChild(el('td', '', `${l.interest_rate}%`));
            tr.appendChild(el('td', 'small', l.purpose || '—'));
            const st = document.createElement('td');
            st.appendChild(badge(l.status));
            tr.appendChild(st);
            tr.appendChild(el('td', '', formatDate(l.created_at)));

            const act = document.createElement('td');
            if (l.status === 'pending') {
                const appBtn = el('button', 'btn btn-sm btn-success me-1', 'Approve');
                const rejBtn = el('button', 'btn btn-sm btn-outline-danger', 'Reject');
                appBtn.type = 'button';
                rejBtn.type = 'button';
                appBtn.addEventListener('click', () => reviewLoan(l.id, 'approve', l.requested_amount));
                rejBtn.addEventListener('click', () => reviewLoan(l.id, 'reject', null));
                act.appendChild(appBtn);
                act.appendChild(rejBtn);
            } else {
                act.textContent = '—';
            }
            tr.appendChild(act);
            frag.appendChild(tr);
        });
        tbody.replaceChildren(frag);
    }

    async function reviewLoan(id, action, amount) {
        try {
            await db.rpc('admin_review_loan', {
                p_loan_id: id,
                p_action: action,
                p_approved_amount: amount ? Number(amount) : null
            });
            notify('success', `Loan application ${action === 'approve' ? 'approved' : 'rejected'}.`);
            await loadLoans();
        } catch (err) {
            notify('error', err.message || 'Loan review failed.');
        }
    }

    async function loadAuditLog() {
        const tbody = document.getElementById('adminAuditBody');
        const rows = await db.select('transactions', 'order=created_at.desc&limit=100', true);
        if (!rows || !rows.length) {
            return emptyRow(tbody, 7, 'No ledger transactions recorded yet.');
        }
        const frag = document.createDocumentFragment();
        rows.forEach((tx) => {
            const tr = document.createElement('tr');
            tr.appendChild(el('td', 'fw-semibold', tx.reference));
            tr.appendChild(el('td', '', tx.tx_type));
            tr.appendChild(el('td', '', tx.direction));
            const sign = tx.direction === 'debit' ? '-' : '+';
            tr.appendChild(el('td', 'fw-semibold', `${sign}${formatCurrency(tx.amount)}`));
            tr.appendChild(el('td', '', formatCurrency(tx.post_balance)));
            tr.appendChild(el('td', 'small', tx.description || '—'));
            tr.appendChild(el('td', '', formatDate(tx.created_at)));
            frag.appendChild(tr);
        });
        tbody.replaceChildren(frag);
    }

    async function loadPlans() {
        const [loanPlans, fdrPlans, dpsPlans] = await Promise.all([
            db.select('loan_plans', 'order=id.asc', true),
            db.select('fdr_plans', 'order=id.asc', true),
            db.select('dps_plans', 'order=id.asc', true)
        ]);

        loanPlanNames = new Map();
        (loanPlans || []).forEach((p) => loanPlanNames.set(String(p.id), p.name));

        // Loan Plans
        const lBody = document.getElementById('adminLoanPlansBody');
        const lFrag = document.createDocumentFragment();
        (loanPlans || []).forEach((p) => {
            const tr = document.createElement('tr');
            tr.appendChild(el('td', 'fw-semibold', p.name));
            const rateIn = el('input', 'form-control form-control-sm');
            rateIn.type = 'number'; rateIn.step = '0.01'; rateIn.value = p.interest_rate;
            const minIn = el('input', 'form-control form-control-sm');
            minIn.type = 'number'; minIn.step = '0.01'; minIn.value = p.minimum_amount;
            const maxIn = el('input', 'form-control form-control-sm');
            maxIn.type = 'number'; maxIn.step = '0.01'; maxIn.value = p.maximum_amount;
            const actChk = el('input', 'form-check-input');
            actChk.type = 'checkbox'; actChk.checked = Boolean(p.is_active);
            const saveBtn = el('button', 'btn btn-sm btn--base text-white', 'Save');
            saveBtn.type = 'button';
            saveBtn.addEventListener('click', async () => {
                try {
                    await db.update('loan_plans', `id=eq.${encodeURIComponent(p.id)}`, {
                        interest_rate: Number(rateIn.value),
                        minimum_amount: Number(minIn.value),
                        maximum_amount: Number(maxIn.value),
                        is_active: actChk.checked
                    });
                    notify('success', `Saved ${p.name}.`);
                } catch (err) {
                    notify('error', err.message || 'Save failed.');
                }
            });
            [rateIn, minIn, maxIn, actChk, saveBtn].forEach((ctrl) => {
                const td = document.createElement('td');
                td.appendChild(ctrl);
                tr.appendChild(td);
            });
            lFrag.appendChild(tr);
        });
        lBody.replaceChildren(lFrag);

        // FDR Plans
        const fBody = document.getElementById('adminFdrPlansBody');
        const fFrag = document.createDocumentFragment();
        (fdrPlans || []).forEach((p) => {
            const tr = document.createElement('tr');
            tr.appendChild(el('td', 'fw-semibold', p.name));
            const rateIn = el('input', 'form-control form-control-sm');
            rateIn.type = 'number'; rateIn.step = '0.01'; rateIn.value = p.interest_rate;
            const minIn = el('input', 'form-control form-control-sm');
            minIn.type = 'number'; minIn.step = '0.01'; minIn.value = p.minimum_amount;
            const maxIn = el('input', 'form-control form-control-sm');
            maxIn.type = 'number'; maxIn.step = '0.01'; maxIn.value = p.maximum_amount;
            const actChk = el('input', 'form-check-input');
            actChk.type = 'checkbox'; actChk.checked = Boolean(p.is_active);
            const saveBtn = el('button', 'btn btn-sm btn--base text-white', 'Save');
            saveBtn.type = 'button';
            saveBtn.addEventListener('click', async () => {
                try {
                    await db.update('fdr_plans', `id=eq.${encodeURIComponent(p.id)}`, {
                        interest_rate: Number(rateIn.value),
                        minimum_amount: Number(minIn.value),
                        maximum_amount: Number(maxIn.value),
                        is_active: actChk.checked
                    });
                    notify('success', `Saved ${p.name}.`);
                } catch (err) {
                    notify('error', err.message || 'Save failed.');
                }
            });
            [rateIn, minIn, maxIn, actChk, saveBtn].forEach((ctrl) => {
                const td = document.createElement('td');
                td.appendChild(ctrl);
                tr.appendChild(td);
            });
            fFrag.appendChild(tr);
        });
        fBody.replaceChildren(fFrag);

        // DPS Plans
        const dBody = document.getElementById('adminDpsPlansBody');
        const dFrag = document.createDocumentFragment();
        (dpsPlans || []).forEach((p) => {
            const tr = document.createElement('tr');
            tr.appendChild(el('td', 'fw-semibold', p.name));
            const rateIn = el('input', 'form-control form-control-sm');
            rateIn.type = 'number'; rateIn.step = '0.01'; rateIn.value = p.interest_rate;
            const perIn = el('input', 'form-control form-control-sm');
            perIn.type = 'number'; perIn.step = '0.01'; perIn.value = p.per_installment;
            const matIn = el('input', 'form-control form-control-sm');
            matIn.type = 'number'; matIn.step = '0.01'; matIn.value = p.maturity_amount;
            const actChk = el('input', 'form-check-input');
            actChk.type = 'checkbox'; actChk.checked = Boolean(p.is_active);
            const saveBtn = el('button', 'btn btn-sm btn--base text-white', 'Save');
            saveBtn.type = 'button';
            saveBtn.addEventListener('click', async () => {
                try {
                    await db.update('dps_plans', `id=eq.${encodeURIComponent(p.id)}`, {
                        interest_rate: Number(rateIn.value),
                        per_installment: Number(perIn.value),
                        maturity_amount: Number(matIn.value),
                        is_active: actChk.checked
                    });
                    notify('success', `Saved ${p.name}.`);
                } catch (err) {
                    notify('error', err.message || 'Save failed.');
                }
            });
            [rateIn, perIn, matIn, actChk, saveBtn].forEach((ctrl) => {
                const td = document.createElement('td');
                td.appendChild(ctrl);
                tr.appendChild(td);
            });
            dFrag.appendChild(tr);
        });
        dBody.replaceChildren(dFrag);
    }

    async function loadContentAndInbox() {
        const [settings, messages, subs, policies] = await Promise.all([
            db.select('site_settings', 'id=eq.1', true),
            db.select('contact_messages', 'order=created_at.desc&limit=100', true),
            db.select('newsletter_subscribers', 'order=subscribed_at.desc&limit=200', true),
            db.select('policy_pages', 'order=slug.asc', true)
        ]);

        const s = settings && settings[0];
        if (s) {
            document.getElementById('setSiteName').value = s.site_name || '';
            document.getElementById('setDomain').value = s.domain || '';
            document.getElementById('setEmail').value = s.contact_email || '';
            document.getElementById('setPhone').value = s.contact_phone || '';
            document.getElementById('setAddress').value = s.address || '';
        }

        const newMsgCount = (messages || []).filter((m) => m.status === 'new').length;
        document.getElementById('kpiMessages').textContent = String(newMsgCount);
        document.getElementById('kpiSubscribers').textContent = String((subs || []).length);

        const mBody = document.getElementById('adminMessagesBody');
        if (!messages || !messages.length) {
            emptyRow(mBody, 5, 'No contact messages yet.');
        } else {
            const frag = document.createDocumentFragment();
            messages.forEach((m) => {
                const tr = document.createElement('tr');
                const fromTd = document.createElement('td');
                fromTd.appendChild(el('div', 'fw-semibold', m.full_name));
                fromTd.appendChild(el('div', 'small text-muted', m.email));
                tr.appendChild(fromTd);
                tr.appendChild(el('td', 'fw-semibold', m.subject));
                tr.appendChild(el('td', 'small', m.message));

                const stTd = document.createElement('td');
                const sel = el('select', 'form-select form-select-sm');
                ['new', 'read', 'replied', 'archived'].forEach((st) => {
                    const o = el('option', '', st);
                    o.value = st;
                    if (m.status === st) o.selected = true;
                    sel.appendChild(o);
                });
                sel.addEventListener('change', async () => {
                    try {
                        await db.update('contact_messages', `id=eq.${encodeURIComponent(m.id)}`, { status: sel.value });
                        notify('success', 'Message status updated.');
                    } catch (err) {
                        notify('error', err.message || 'Update failed.');
                    }
                });
                stTd.appendChild(sel);
                tr.appendChild(stTd);
                tr.appendChild(el('td', '', formatDate(m.created_at)));
                frag.appendChild(tr);
            });
            mBody.replaceChildren(frag);
        }

        const sBody = document.getElementById('adminSubscribersBody');
        if (!subs || !subs.length) {
            emptyRow(sBody, 3, 'No newsletter subscribers yet.');
        } else {
            const frag = document.createDocumentFragment();
            subs.forEach((sub) => {
                const tr = document.createElement('tr');
                tr.appendChild(el('td', 'fw-semibold', sub.email));
                const st = document.createElement('td');
                st.appendChild(badge(sub.is_active ? 'active' : 'closed'));
                tr.appendChild(st);
                tr.appendChild(el('td', '', formatDate(sub.subscribed_at)));
                frag.appendChild(tr);
            });
            sBody.replaceChildren(frag);
        }

        policyPagesCache = policies || [];
        const pSel = document.getElementById('polSlugSelect');
        const pFrag = document.createDocumentFragment();
        policyPagesCache.forEach((p) => {
            const o = el('option', '', p.title);
            o.value = p.slug;
            pFrag.appendChild(o);
        });
        pSel.replaceChildren(pFrag);
        syncPolicyInputs();
    }

    function syncPolicyInputs() {
        const slug = document.getElementById('polSlugSelect').value;
        const page = policyPagesCache.find((p) => p.slug === slug);
        if (!page) return;
        document.getElementById('polTitleInput').value = page.title || '';
        document.getElementById('polContentInput').value = page.content || '';
    }

    async function refreshAll() {
        await loadPlans();
        await Promise.all([
            loadUsers(),
            loadDeposits(),
            loadWithdrawals(),
            loadLoans(),
            loadAuditLog(),
            loadContentAndInbox()
        ]);
    }

    function bindEvents() {
        document.getElementById('adminLogoutBtn').addEventListener('click', async () => {
            await auth.signOut();
            window.location.href = './login.html';
        });

        document.getElementById('refreshAllBtn').addEventListener('click', async () => {
            try {
                await refreshAll();
                notify('info', 'Admin data refreshed.');
            } catch (err) {
                notify('error', err.message || 'Refresh failed.');
            }
        });

        document.getElementById('polSlugSelect').addEventListener('change', syncPolicyInputs);

        document.getElementById('adjustForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!activeAdjustAccountId) return;
            const direction = document.getElementById('adjDirection').value;
            const amount = Number(document.getElementById('adjAmount').value);
            const reason = String(document.getElementById('adjReason').value || '').trim();
            if (!amount || amount <= 0) {
                return notify('error', 'Enter a valid positive amount.');
            }
            if (reason.length < 5) {
                return notify('error', 'Please enter an audit reason (at least 5 characters).');
            }
            try {
                await db.rpc('admin_adjust_balance', {
                    p_account_id: activeAdjustAccountId,
                    p_direction: direction,
                    p_amount: amount,
                    p_reason: reason
                });
                const modal = bootstrap.Modal.getInstance(document.getElementById('adjustModal'));
                if (modal) modal.hide();
                notify('success', 'Audited adjustment recorded in transactions.');
                await Promise.all([loadUsers(), loadAuditLog()]);
            } catch (err) {
                notify('error', err.message || 'Adjustment failed.');
            }
        });

        document.getElementById('siteSettingsForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
                await db.update('site_settings', 'id=eq.1', {
                    site_name: String(document.getElementById('setSiteName').value || '').trim(),
                    domain: String(document.getElementById('setDomain').value || '').trim(),
                    contact_email: String(document.getElementById('setEmail').value || '').trim(),
                    contact_phone: String(document.getElementById('setPhone').value || '').trim() || null,
                    address: String(document.getElementById('setAddress').value || '').trim()
                });
                notify('success', 'Site settings saved.');
            } catch (err) {
                notify('error', err.message || 'Could not save settings.');
            }
        });

        document.getElementById('policyEditForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const slug = document.getElementById('polSlugSelect').value;
            try {
                await db.update('policy_pages', `slug=eq.${encodeURIComponent(slug)}`, {
                    title: String(document.getElementById('polTitleInput').value || '').trim(),
                    content: String(document.getElementById('polContentInput').value || '').trim()
                });
                notify('success', 'Policy page saved.');
                await loadContentAndInbox();
            } catch (err) {
                notify('error', err.message || 'Could not save policy.');
            }
        });
    }

    async function init() {
        const session = await auth.ensureSession();
        if (!session || !session.user) {
            window.location.href = './login.html';
            return;
        }
        document.getElementById('adminEmail').textContent = session.user.email || '';
        bindEvents();

        try {
            const isAdmin = await db.rpc('is_admin', {});
            if (!isAdmin) {
                document.getElementById('accessDeniedPanel').classList.remove('d-none');
                return;
            }
            document.getElementById('adminWorkspace').classList.remove('d-none');
            await refreshAll();
        } catch (err) {
            document.getElementById('accessDeniedPanel').classList.remove('d-none');
            notify('error', err.message || 'Could not verify admin privileges.');
        }
    }

    init();
})();

