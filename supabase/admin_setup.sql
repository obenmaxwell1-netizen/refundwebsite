-- =============================================================================
-- TrustBridge Finance Ltd — Admin RBAC, Policies & Audited RPC Functions
-- =============================================================================
-- Security guarantees:
--   * Role-based access control lives in PostgreSQL (profiles.role).
--   * Users can NEVER modify their own role or kyc_status (column GRANT + trigger).
--   * Every admin RPC locks search_path = '', requires public.is_admin(),
--     locks rows FOR UPDATE for atomic balance updates, and writes an immutable
--     audit entry into public.transactions for every balance change.
--   * No hardcoded admin passwords or public self-promotion endpoints exist.
-- =============================================================================

-- 1. Add role column to profiles (default: 'user')
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'user'
    CHECK (role IN ('user', 'admin'));

-- 2. Harden privileged field guard trigger to protect BOTH role and kyc_status
CREATE OR REPLACE FUNCTION public.guard_profile_privileged_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF COALESCE(pg_catalog.current_setting('role', true), '') IN ('anon', 'authenticated') THEN
        IF NOT public.is_admin() THEN
            IF NEW.kyc_status IS DISTINCT FROM OLD.kyc_status THEN
                RAISE EXCEPTION 'kyc_status can only be modified by an administrator';
            END IF;
            IF NEW.role IS DISTINCT FROM OLD.role THEN
                RAISE EXCEPTION 'role can only be modified by a database administrator';
            END IF;
        ELSE
            -- Even admins cannot self-escalate/modify role through browser client
            IF NEW.role IS DISTINCT FROM OLD.role THEN
                RAISE EXCEPTION 'role can only be modified via server/SQL administration';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

-- 3. Server-side admin check helper
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles
        WHERE id = auth.uid() AND role = 'admin'
    );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- 4. Admin RLS policies (SELECT & legitimate management)
DROP POLICY IF EXISTS profiles_admin_select ON public.profiles;
CREATE POLICY profiles_admin_select ON public.profiles
    FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS bank_accounts_admin_select ON public.bank_accounts;
CREATE POLICY bank_accounts_admin_select ON public.bank_accounts
    FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS transactions_admin_select ON public.transactions;
CREATE POLICY transactions_admin_select ON public.transactions
    FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS deposits_admin_select ON public.deposits;
CREATE POLICY deposits_admin_select ON public.deposits
    FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS withdrawals_admin_select ON public.withdrawals;
CREATE POLICY withdrawals_admin_select ON public.withdrawals
    FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS loan_applications_admin_select ON public.loan_applications;
CREATE POLICY loan_applications_admin_select ON public.loan_applications
    FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS fdr_subscriptions_admin_select ON public.fdr_subscriptions;
CREATE POLICY fdr_subscriptions_admin_select ON public.fdr_subscriptions
    FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS dps_subscriptions_admin_select ON public.dps_subscriptions;
CREATE POLICY dps_subscriptions_admin_select ON public.dps_subscriptions
    FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS beneficiaries_admin_select ON public.beneficiaries;
CREATE POLICY beneficiaries_admin_select ON public.beneficiaries
    FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS newsletter_admin_select ON public.newsletter_subscribers;
CREATE POLICY newsletter_admin_select ON public.newsletter_subscribers
    FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS contact_admin_select ON public.contact_messages;
CREATE POLICY contact_admin_select ON public.contact_messages
    FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS contact_admin_update ON public.contact_messages;
CREATE POLICY contact_admin_update ON public.contact_messages
    FOR UPDATE TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- Admin management policies on catalog/CMS/plan tables
DROP POLICY IF EXISTS site_settings_admin_all ON public.site_settings;
CREATE POLICY site_settings_admin_all ON public.site_settings
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS fdr_plans_admin_all ON public.fdr_plans;
CREATE POLICY fdr_plans_admin_all ON public.fdr_plans
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS dps_plans_admin_all ON public.dps_plans;
CREATE POLICY dps_plans_admin_all ON public.dps_plans
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS loan_plans_admin_all ON public.loan_plans;
CREATE POLICY loan_plans_admin_all ON public.loan_plans
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS faqs_admin_all ON public.faqs;
CREATE POLICY faqs_admin_all ON public.faqs
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS branches_admin_all ON public.branches;
CREATE POLICY branches_admin_all ON public.branches
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS policy_pages_admin_all ON public.policy_pages;
CREATE POLICY policy_pages_admin_all ON public.policy_pages
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Grant authenticated table privileges needed for admin RLS policies
-- (Non-admins are STILL strictly blocked by RLS + is_admin() checks!)
GRANT SELECT ON TABLE public.newsletter_subscribers TO authenticated;
GRANT SELECT, UPDATE (status) ON TABLE public.contact_messages TO authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE
    public.site_settings,
    public.fdr_plans,
    public.dps_plans,
    public.loan_plans,
    public.faqs,
    public.branches,
    public.policy_pages
TO authenticated;

-- 5. Audited Admin RPC Functions (all require public.is_admin())

-- 5a. Update user KYC status
CREATE OR REPLACE FUNCTION public.admin_update_kyc(
    p_user_id uuid,
    p_status text
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_row public.profiles;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Admin access required';
    END IF;
    IF p_status NOT IN ('unverified', 'pending', 'verified', 'rejected') THEN
        RAISE EXCEPTION 'Invalid KYC status';
    END IF;

    UPDATE public.profiles
    SET kyc_status = p_status
    WHERE id = p_user_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
        RAISE EXCEPTION 'User profile not found';
    END IF;
    RETURN v_row;
END;
$$;

-- 5b. Update bank account status (active / frozen / closed)
CREATE OR REPLACE FUNCTION public.admin_set_account_status(
    p_account_id uuid,
    p_status text
)
RETURNS public.bank_accounts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_row public.bank_accounts;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Admin access required';
    END IF;
    IF p_status NOT IN ('active', 'frozen', 'closed') THEN
        RAISE EXCEPTION 'Invalid account status';
    END IF;

    UPDATE public.bank_accounts
    SET status = p_status
    WHERE id = p_account_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
        RAISE EXCEPTION 'Account not found';
    END IF;
    RETURN v_row;
END;
$$;

-- 5c. Review pending deposit (atomic balance credit + immutable transaction log)
CREATE OR REPLACE FUNCTION public.admin_review_deposit(
    p_deposit_id uuid,
    p_action text
)
RETURNS public.deposits
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_dep public.deposits;
    v_new_balance numeric(18,2);
    v_tx_ref text;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Admin access required';
    END IF;
    IF p_action NOT IN ('approve', 'reject') THEN
        RAISE EXCEPTION 'Invalid action (use approve or reject)';
    END IF;

    SELECT * INTO v_dep
    FROM public.deposits
    WHERE id = p_deposit_id
    FOR UPDATE;

    IF v_dep.id IS NULL THEN
        RAISE EXCEPTION 'Deposit not found';
    END IF;
    IF v_dep.status <> 'pending' THEN
        RAISE EXCEPTION 'Deposit has already been processed (status: %)', v_dep.status;
    END IF;

    IF p_action = 'reject' THEN
        UPDATE public.deposits
        SET status = 'cancelled'
        WHERE id = v_dep.id
        RETURNING * INTO v_dep;
        RETURN v_dep;
    END IF;

    UPDATE public.bank_accounts
    SET balance = balance + v_dep.amount
    WHERE id = v_dep.account_id
    RETURNING balance INTO v_new_balance;

    UPDATE public.deposits
    SET status = 'completed'
    WHERE id = v_dep.id
    RETURNING * INTO v_dep;

    v_tx_ref := 'TX-' || pg_catalog.upper(pg_catalog.substring(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 12));

    INSERT INTO public.transactions (
        user_id, account_id, reference, tx_type, direction,
        amount, charge, post_balance, status, description, metadata
    ) VALUES (
        v_dep.user_id, v_dep.account_id, v_tx_ref, 'deposit', 'credit',
        v_dep.amount, v_dep.charge, v_new_balance, 'completed',
        'Approved deposit via ' || v_dep.gateway || ' (' || v_dep.reference || ')',
        pg_catalog.jsonb_build_object('deposit_id', v_dep.id, 'reviewed_by', auth.uid())
    );

    RETURN v_dep;
END;
$$;

-- 5d. Review pending withdrawal (atomic balance check + debit + immutable log)
CREATE OR REPLACE FUNCTION public.admin_review_withdrawal(
    p_withdrawal_id uuid,
    p_action text
)
RETURNS public.withdrawals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_wd public.withdrawals;
    v_balance numeric(18,2);
    v_total numeric(18,2);
    v_new_balance numeric(18,2);
    v_tx_ref text;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Admin access required';
    END IF;
    IF p_action NOT IN ('approve', 'reject') THEN
        RAISE EXCEPTION 'Invalid action (use approve or reject)';
    END IF;

    SELECT * INTO v_wd
    FROM public.withdrawals
    WHERE id = p_withdrawal_id
    FOR UPDATE;

    IF v_wd.id IS NULL THEN
        RAISE EXCEPTION 'Withdrawal not found';
    END IF;
    IF v_wd.status <> 'pending' THEN
        RAISE EXCEPTION 'Withdrawal has already been processed (status: %)', v_wd.status;
    END IF;

    IF p_action = 'reject' THEN
        UPDATE public.withdrawals
        SET status = 'rejected'
        WHERE id = v_wd.id
        RETURNING * INTO v_wd;
        RETURN v_wd;
    END IF;

    SELECT balance INTO v_balance
    FROM public.bank_accounts
    WHERE id = v_wd.account_id
    FOR UPDATE;

    v_total := v_wd.amount + v_wd.charge;
    IF v_balance < v_total THEN
        RAISE EXCEPTION 'Insufficient balance to approve withdrawal';
    END IF;

    UPDATE public.bank_accounts
    SET balance = balance - v_total
    WHERE id = v_wd.account_id
    RETURNING balance INTO v_new_balance;

    UPDATE public.withdrawals
    SET status = 'completed'
    WHERE id = v_wd.id
    RETURNING * INTO v_wd;

    v_tx_ref := 'TX-' || pg_catalog.upper(pg_catalog.substring(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 12));

    INSERT INTO public.transactions (
        user_id, account_id, reference, tx_type, direction,
        amount, charge, post_balance, status, description, metadata
    ) VALUES (
        v_wd.user_id, v_wd.account_id, v_tx_ref, 'withdrawal', 'debit',
        v_wd.amount, v_wd.charge, v_new_balance, 'completed',
        'Approved withdrawal via ' || v_wd.method || ' (' || v_wd.reference || ')',
        pg_catalog.jsonb_build_object('withdrawal_id', v_wd.id, 'reviewed_by', auth.uid())
    );

    RETURN v_wd;
END;
$$;

-- 5e. Review pending loan application
CREATE OR REPLACE FUNCTION public.admin_review_loan(
    p_loan_id uuid,
    p_action text,
    p_approved_amount numeric DEFAULT NULL
)
RETURNS public.loan_applications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_loan public.loan_applications;
    v_amt numeric(18,2);
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Admin access required';
    END IF;
    IF p_action NOT IN ('approve', 'reject') THEN
        RAISE EXCEPTION 'Invalid action (use approve or reject)';
    END IF;

    SELECT * INTO v_loan
    FROM public.loan_applications
    WHERE id = p_loan_id
    FOR UPDATE;

    IF v_loan.id IS NULL THEN
        RAISE EXCEPTION 'Loan application not found';
    END IF;
    IF v_loan.status <> 'pending' THEN
        RAISE EXCEPTION 'Loan application has already been processed (status: %)', v_loan.status;
    END IF;

    IF p_action = 'reject' THEN
        UPDATE public.loan_applications
        SET status = 'rejected'
        WHERE id = v_loan.id
        RETURNING * INTO v_loan;
        RETURN v_loan;
    END IF;

    v_amt := COALESCE(p_approved_amount, v_loan.requested_amount);
    IF v_amt <= 0 THEN
        RAISE EXCEPTION 'Approved amount must be greater than 0';
    END IF;

    UPDATE public.loan_applications
    SET status = 'approved',
        approved_amount = pg_catalog.round(v_amt, 2)
    WHERE id = v_loan.id
    RETURNING * INTO v_loan;

    RETURN v_loan;
END;
$$;

-- 5f. Audited ledger adjustment (ALWAYS requires reason + creates transaction record)
CREATE OR REPLACE FUNCTION public.admin_adjust_balance(
    p_account_id uuid,
    p_direction text,
    p_amount numeric,
    p_reason text
)
RETURNS public.transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_acct public.bank_accounts;
    v_amount numeric(18,2);
    v_reason text := pg_catalog.btrim(COALESCE(p_reason, ''));
    v_new_balance numeric(18,2);
    v_tx_ref text;
    v_tx public.transactions;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Admin access required';
    END IF;
    IF p_direction NOT IN ('credit', 'debit') THEN
        RAISE EXCEPTION 'Direction must be credit or debit';
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 10000000 THEN
        RAISE EXCEPTION 'Amount must be greater than 0 and at most 10,000,000';
    END IF;
    IF pg_catalog.char_length(v_reason) < 5 OR pg_catalog.char_length(v_reason) > 500 THEN
        RAISE EXCEPTION 'A clear audit reason (5-500 characters) is required';
    END IF;

    v_amount := pg_catalog.round(p_amount, 2);

    SELECT * INTO v_acct
    FROM public.bank_accounts
    WHERE id = p_account_id
    FOR UPDATE;

    IF v_acct.id IS NULL THEN
        RAISE EXCEPTION 'Bank account not found';
    END IF;

    IF p_direction = 'debit' THEN
        IF v_acct.balance < v_amount THEN
            RAISE EXCEPTION 'Insufficient account balance for debit';
        END IF;
        v_new_balance := v_acct.balance - v_amount;
    ELSE
        v_new_balance := v_acct.balance + v_amount;
    END IF;

    UPDATE public.bank_accounts
    SET balance = v_new_balance
    WHERE id = v_acct.id;

    v_tx_ref := 'ADJ-' || pg_catalog.upper(pg_catalog.substring(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 12));

    INSERT INTO public.transactions (
        user_id, account_id, reference, tx_type, direction,
        amount, charge, post_balance, status, description, metadata
    ) VALUES (
        v_acct.user_id, v_acct.id, v_tx_ref,
        CASE WHEN p_direction = 'credit' THEN 'deposit' ELSE 'withdrawal' END,
        p_direction,
        v_amount, 0.00, v_new_balance, 'completed',
        v_reason,
        pg_catalog.jsonb_build_object('type', 'admin_adjustment', 'adjusted_by', auth.uid())
    )
    RETURNING * INTO v_tx;

    RETURN v_tx;
END;
$$;

-- 5g. Admin user directory helper (includes email from auth.users safely)
CREATE OR REPLACE FUNCTION public.admin_list_users()
RETURNS TABLE (
    user_id uuid,
    email text,
    full_name text,
    phone text,
    country text,
    role text,
    kyc_status text,
    account_id uuid,
    account_number text,
    balance numeric(18,2),
    account_status text,
    created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Admin access required';
    END IF;

    RETURN QUERY
    SELECT
        p.id AS user_id,
        u.email::text AS email,
        p.full_name,
        p.phone,
        p.country,
        p.role,
        p.kyc_status,
        a.id AS account_id,
        a.account_number,
        a.balance,
        a.status AS account_status,
        p.created_at
    FROM public.profiles p
    LEFT JOIN auth.users u ON u.id = p.id
    LEFT JOIN public.bank_accounts a ON a.user_id = p.id
    ORDER BY p.created_at DESC;
END;
$$;

-- Lock down EXECUTE permissions on all admin RPCs
REVOKE ALL ON FUNCTION public.admin_update_kyc(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_account_status(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_review_deposit(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_review_withdrawal(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_review_loan(uuid, text, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_adjust_balance(uuid, text, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_list_users() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_update_kyc(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_account_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_deposit(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_withdrawal(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_loan(uuid, text, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_adjust_balance(uuid, text, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_users() TO authenticated;

