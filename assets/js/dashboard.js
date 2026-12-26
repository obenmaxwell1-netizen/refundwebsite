"use strict";

(function () {
    const { auth, db, formatCurrency, formatDate, notify } = window.TBF;
    let currentUser = null;
    let loanPlansMap = new Map();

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

    function maskAccount(acct) {
        const s = String(acct || '');
        if (s.length <= 4) return s;
        return `****${s.slice(-4)}`;
    }

    async function loadProfileAndAccount() {
        const [profiles, accounts] = await Promise.all([
            db.select('profiles', `id=eq.${encodeURIComponent(currentUser.id)}&select=*`, true),
            db.select('bank_accounts', `user_id=eq.${encodeURIComponent(currentUser.id)}&order=created_at.asc`, true)
        ]);

        const profile = (profiles && profiles[0]) || null;
        const account = (accounts && accounts[0]) || null;

        const displayName = (profile && profile.full_name) || (currentUser.user_metadata && currentUser.user_metadata.full_name) || currentUser.email;
        document.getElementById('dashWelcome').textContent = `Welcome, ${displayName}`;
        document.getElementById('navUserEmail').textContent = currentUser.email || '';

        if (account) {
            document.getElementById('statBalance').textContent = formatCurrency(account.balance, account.currency_code || 'USD');
            document.getElementById('statAccountNumber').textContent = account.account_number;
            const statusNode = document.getElementById('statAccountStatus');
            statusNode.replaceChildren(badge(account.status));
        }

        const kycStatus = (profile && profile.kyc_status) || 'unverified';
        document.getElementById('statKycStatus').replaceChildren(badge(kycStatus));

        // Reveal Admin Console link strictly for accounts with server-stored admin role
        if (profile && profile.role === 'admin' && !document.getElementById('navAdminLink')) {
            const navMenu = document.querySelector('.header .main-menu');
            if (navMenu) {
                const li = document.createElement('li');
                const a = el('a', '', 'Admin');
                a.id = 'navAdminLink';
                a.href = './admin.html';
                li.appendChild(a);
                navMenu.appendChild(li);
            }
        }

        document.getElementById('profEmail').value = currentUser.email || '';
        document.getElementById('profKyc').value = kycStatus;
        document.getElementById('profFullName').value = (profile && profile.full_name) || '';
        document.getElementById('profPhone').value = (profile && profile.phone) || '';
        document.getElementById('profAddress').value = (profile && profile.address) || '';
        document.getElementById('profCountry').value = (profile && profile.country) || '';
    }

    async function loadTransactions() {
        const tbody = document.getElementById('transactionsBody');
        const rows = await db.select('transactions', 'order=created_at.desc&limit=25', true);
        if (!rows || !rows.length) {
            return emptyRow(tbody, 6, 'No transactions recorded yet.');
        }
        const frag = document.createDocumentFragment();
        rows.forEach((tx) => {
            const tr = document.createElement('tr');
            tr.appendChild(el('td', 'fw-semibold', tx.reference));
            tr.appendChild(el('td', '', String(tx.tx_type || '').replace('_', ' ')));
            const sign = tx.direction === 'debit' ? '-' : '+';
            tr.appendChild(el('td', '', `${sign}${formatCurrency(tx.amount)}`));
            tr.appendChild(el('td', '', formatCurrency(tx.charge)));
            const st = document.createElement('td');
            st.appendChild(badge(tx.status));
            tr.appendChild(st);
            tr.appendChild(el('td', '', formatDate(tx.created_at)));
            frag.appendChild(tr);
        });
        tbody.replaceChildren(frag);
    }

    async function loadDeposits() {
        const tbody = document.getElementById('depositsBody');
        const rows = await db.select('deposits', 'order=created_at.desc&limit=25', true);
        if (!rows || !rows.length) {
            return emptyRow(tbody, 5, 'No deposit requests yet.');
        }
        const frag = document.createDocumentFragment();
        rows.forEach((row) => {
            const tr = document.createElement('tr');
            tr.appendChild(el('td', 'fw-semibold', row.reference));
            tr.appendChild(el('td', '', row.gateway));
            tr.appendChild(el('td', '', formatCurrency(row.amount)));
            const st = document.createElement('td');
            st.appendChild(badge(row.status));
            tr.appendChild(st);
            tr.appendChild(el('td', '', formatDate(row.created_at)));
            frag.appendChild(tr);
        });
        tbody.replaceChildren(frag);
    }

    async function loadWithdrawals() {
        const tbody = document.getElementById('withdrawalsBody');
        const rows = await db.select('withdrawals', 'order=created_at.desc&limit=25', true);
        if (!rows || !rows.length) {
            return emptyRow(tbody, 6, 'No withdrawal requests yet.');
        }
        const frag = document.createDocumentFragment();
        rows.forEach((row) => {
            const tr = document.createElement('tr');
            tr.appendChild(el('td', 'fw-semibold', row.reference));
            tr.appendChild(el('td', '', row.method));
            tr.appendChild(el('td', '', row.destination_masked));
            tr.appendChild(el('td', '', formatCurrency(row.amount)));
            const st = document.createElement('td');
            st.appendChild(badge(row.status));
            tr.appendChild(st);
            tr.appendChild(el('td', '', formatDate(row.created_at)));
            frag.appendChild(tr);
        });
        tbody.replaceChildren(frag);
    }

    function updateLoanRangeHint() {
        const select = document.getElementById('loanPlanSelect');
        const hint = document.getElementById('loanPlanRange');
        const plan = loanPlansMap.get(String(select.value));
        if (!plan) {
            hint.textContent = '';
            return;
        }
        hint.textContent = `Allowed range: ${formatCurrency(plan.minimum_amount)} – ${formatCurrency(plan.maximum_amount)} | Interest: ${plan.interest_rate}% | ${plan.total_installments} installments`;
    }

    async function loadLoans() {
        const select = document.getElementById('loanPlanSelect');
        const tbody = document.getElementById('loanAppsBody');
        const [plans, apps] = await Promise.all([
            db.select('loan_plans', 'is_active=eq.true&order=id.asc', false),
            db.select('loan_applications', 'order=created_at.desc&limit=25', true)
        ]);

        loanPlansMap = new Map();
        const optFrag = document.createDocumentFragment();
        (plans || []).forEach((p) => {
            loanPlansMap.set(String(p.id), p);
            const opt = el('option', '', `${p.name} (${formatCurrency(p.minimum_amount)} – ${formatCurrency(p.maximum_amount)})`);
            opt.value = String(p.id);
            optFrag.appendChild(opt);
        });
        select.replaceChildren(optFrag);
        updateLoanRangeHint();

        if (!apps || !apps.length) {
            return emptyRow(tbody, 5, 'No loan applications submitted yet.');
        }
        const frag = document.createDocumentFragment();
        apps.forEach((app) => {
            const plan = loanPlansMap.get(String(app.plan_id));
            const tr = document.createElement('tr');
            tr.appendChild(el('td', 'fw-semibold', plan ? plan.name : `Plan #${app.plan_id}`));
            tr.appendChild(el('td', '', formatCurrency(app.requested_amount)));
            tr.appendChild(el('td', '', `${app.interest_rate}%`));
            const st = document.createElement('td');
            st.appendChild(badge(app.status));
            tr.appendChild(st);
            tr.appendChild(el('td', '', formatDate(app.created_at)));
            frag.appendChild(tr);
        });
        tbody.replaceChildren(frag);
    }

    async function loadPlans() {
        const [fdrPlans, dpsPlans] = await Promise.all([
            db.select('fdr_plans', 'is_active=eq.true&order=id.asc', false),
            db.select('dps_plans', 'is_active=eq.true&order=id.asc', false)
        ]);

        const fdrGrid = document.getElementById('fdrPlansGrid');
        const fdrFrag = document.createDocumentFragment();
        (fdrPlans || []).forEach((p) => {
            const col = el('div', 'col-md-4');
            const card = el('div', 'border rounded-3 p-3 h-100');
            card.appendChild(el('h5', 'mb-2', p.name));
            card.appendChild(el('p', 'mb-1 text--base fw-bold', `${p.interest_rate}% every ${p.interest_interval} days`));
            card.appendChild(el('p', 'mb-1 small text-muted', `Lock-in: ${p.lock_in_period} days`));
            card.appendChild(el('p', 'mb-0 small text-muted', `Range: ${formatCurrency(p.minimum_amount)} – ${formatCurrency(p.maximum_amount)}`));
            col.appendChild(card);
            fdrFrag.appendChild(col);
        });
        fdrGrid.replaceChildren(fdrFrag);

        const dpsGrid = document.getElementById('dpsPlansGrid');
        const dpsFrag = document.createDocumentFragment();
        (dpsPlans || []).forEach((p) => {
            const col = el('div', 'col-md-4');
            const card = el('div', 'border rounded-3 p-3 h-100');
            card.appendChild(el('h5', 'mb-2', p.name));
            card.appendChild(el('p', 'mb-1 text--base fw-bold', `${formatCurrency(p.per_installment)} / ${p.installment_interval} days`));
            card.appendChild(el('p', 'mb-1 small text-muted', `Interest: ${p.interest_rate}% | ${p.total_installments} installments`));
            card.appendChild(el('p', 'mb-0 small text-muted', `Maturity: ${formatCurrency(p.maturity_amount)}`));
            col.appendChild(card);
            dpsFrag.appendChild(col);
        });
        dpsGrid.replaceChildren(dpsFrag);
    }

    async function loadBeneficiaries() {
        const tbody = document.getElementById('beneficiariesBody');
        const rows = await db.select('beneficiaries', 'order=created_at.desc', true);
        if (!rows || !rows.length) {
            return emptyRow(tbody, 5, 'No beneficiaries saved yet.');
        }
        const frag = document.createDocumentFragment();
        rows.forEach((b) => {
            const tr = document.createElement('tr');
            tr.appendChild(el('td', '', b.bank_name));
            tr.appendChild(el('td', 'fw-semibold', b.account_name));
            tr.appendChild(el('td', '', maskAccount(b.account_number)));
            tr.appendChild(el('td', '', b.is_internal ? 'Internal' : 'External'));
            const act = document.createElement('td');
            const delBtn = el('button', 'btn btn-sm btn-outline-danger', 'Delete');
            delBtn.type = 'button';
            delBtn.addEventListener('click', async () => {
                try {
                    await db.remove('beneficiaries', `id=eq.${encodeURIComponent(b.id)}`);
                    notify('success', 'Beneficiary removed.');
                    await loadBeneficiaries();
                } catch (err) {
                    notify('error', err.message || 'Could not remove beneficiary.');
                }
            });
            act.appendChild(delBtn);
            tr.appendChild(act);
            frag.appendChild(tr);
        });
        tbody.replaceChildren(frag);
    }

    function bindForms() {
        document.getElementById('logoutBtn').addEventListener('click', async () => {
            await auth.signOut();
            window.location.href = './login.html';
        });

        document.getElementById('loanPlanSelect').addEventListener('change', updateLoanRangeHint);

        document.getElementById('depositForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const gateway = document.getElementById('depositGateway').value;
            const amount = Number(document.getElementById('depositAmount').value);
            if (!amount || amount <= 0) {
                return notify('error', 'Enter a valid deposit amount.');
            }
            try {
                await db.rpc('request_deposit', { p_gateway: gateway, p_amount: amount });
                document.getElementById('depositForm').reset();
                notify('success', 'Deposit request submitted (pending verification).');
                await loadDeposits();
            } catch (err) {
                notify('error', err.message || 'Could not submit deposit request.');
            }
        });

        document.getElementById('withdrawForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const method = document.getElementById('withdrawMethod').value;
            const amount = Number(document.getElementById('withdrawAmount').value);
            const destination = String(document.getElementById('withdrawDestination').value || '').trim();
            if (!amount || amount <= 0) {
                return notify('error', 'Enter a valid withdrawal amount.');
            }
            if (destination.length < 4) {
                return notify('error', 'Enter a valid destination (minimum 4 characters).');
            }
            try {
                await db.rpc('request_withdrawal', {
                    p_method: method,
                    p_amount: amount,
                    p_destination: destination
                });
                document.getElementById('withdrawForm').reset();
                notify('success', 'Withdrawal request submitted (pending verification).');
                await loadWithdrawals();
            } catch (err) {
                notify('error', err.message || 'Could not submit withdrawal request.');
            }
        });

        document.getElementById('loanForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const planId = Number(document.getElementById('loanPlanSelect').value);
            const amount = Number(document.getElementById('loanAmount').value);
            const purpose = String(document.getElementById('loanPurpose').value || '').trim();
            if (!planId || !amount || amount <= 0) {
                return notify('error', 'Select a loan plan and enter a valid amount.');
            }
            try {
                await db.rpc('apply_for_loan', {
                    p_plan_id: planId,
                    p_amount: amount,
                    p_purpose: purpose || null
                });
                document.getElementById('loanAmount').value = '';
                document.getElementById('loanPurpose').value = '';
                notify('success', 'Loan application submitted (pending review).');
                await loadLoans();
            } catch (err) {
                notify('error', err.message || 'Could not submit loan application.');
            }
        });

        document.getElementById('beneficiaryForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const bankName = String(document.getElementById('benBankName').value || '').trim();
            const accountName = String(document.getElementById('benAccountName').value || '').trim();
            const accountNumber = String(document.getElementById('benAccountNumber').value || '').trim();
            const isInternal = Boolean(document.getElementById('benInternal').checked);

            if (!bankName || !accountName || accountNumber.length < 4) {
                return notify('error', 'Please fill in all beneficiary fields correctly.');
            }
            try {
                await db.insert('beneficiaries', {
                    user_id: currentUser.id,
                    bank_name: bankName,
                    account_name: accountName,
                    account_number: accountNumber,
                    is_internal: isInternal
                });
                document.getElementById('beneficiaryForm').reset();
                notify('success', 'Beneficiary saved.');
                await loadBeneficiaries();
            } catch (err) {
                notify('error', err.message || 'Could not save beneficiary.');
            }
        });

        document.getElementById('profileForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const payload = {
                full_name: String(document.getElementById('profFullName').value || '').trim(),
                phone: String(document.getElementById('profPhone').value || '').trim(),
                address: String(document.getElementById('profAddress').value || '').trim(),
                country: String(document.getElementById('profCountry').value || '').trim()
            };
            try {
                await db.update('profiles', `id=eq.${encodeURIComponent(currentUser.id)}`, payload);
                notify('success', 'Profile updated.');
                await loadProfileAndAccount();
            } catch (err) {
                notify('error', err.message || 'Could not update profile.');
            }
        });
    }

    async function init() {
        const session = await auth.ensureSession();
        if (!session || !session.user) {
            window.location.href = './login.html';
            return;
        }
        currentUser = session.user;
        bindForms();

        try {
            await Promise.all([
                loadProfileAndAccount(),
                loadTransactions(),
                loadDeposits(),
                loadWithdrawals(),
                loadLoans(),
                loadPlans(),
                loadBeneficiaries()
            ]);
        } catch (err) {
            notify('error', err.message || 'Could not load dashboard data.');
        }
    }

    init();
})();

