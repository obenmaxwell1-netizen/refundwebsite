-- =============================================================================
-- TrustBridge Finance Ltd — Auto-Account Trigger & Safe Request RPC Functions
-- =============================================================================
-- Security guarantees:
--   * All SECURITY DEFINER functions lock search_path = ''.
--   * Every user-callable RPC requires auth.uid() IS NOT NULL and verifies
--     account ownership.
--   * No client-callable function can credit balances, approve requests, or
--     execute unverified balance-changing transfers. Those actions MUST run
--     server-side via service_role/Edge Functions with OTP/2FA verification.
-- =============================================================================

-- 1. Automatically create a USD bank_accounts row when a new profile is created
CREATE OR REPLACE FUNCTION public.handle_new_profile_account()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_acct text;
    v_tries integer := 0;
BEGIN
    LOOP
        v_tries := v_tries + 1;
        v_acct := 'TBF' || pg_catalog.lpad(
            (abs(pg_catalog.hashtextextended(gen_random_uuid()::text, v_tries)) % 10000000000)::text,
            10,
            '0'
        );
        BEGIN
            INSERT INTO public.bank_accounts (user_id, account_number, currency_code, balance, status)
            VALUES (NEW.id, v_acct, 'USD', 0.00, 'active');
            EXIT;
        EXCEPTION WHEN unique_violation THEN
            IF v_tries >= 10 THEN
                RAISE;
            END IF;
        END;
    END LOOP;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profile_create_bank_account ON public.profiles;
CREATE TRIGGER trg_profile_create_bank_account
    AFTER INSERT ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_profile_account();

-- 2. Request a pending deposit (never modifies account balance directly)
CREATE OR REPLACE FUNCTION public.request_deposit(
    p_gateway text,
    p_amount numeric
)
RETURNS public.deposits
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid uuid := auth.uid();
    v_account_id uuid;
    v_gateway text := pg_catalog.btrim(COALESCE(p_gateway, ''));
    v_ref text;
    v_row public.deposits;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    IF v_gateway = '' OR pg_catalog.char_length(v_gateway) > 80 THEN
        RAISE EXCEPTION 'Please select a valid payment gateway';
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 10000000 THEN
        RAISE EXCEPTION 'Amount must be greater than 0';
    END IF;

    SELECT id INTO v_account_id
    FROM public.bank_accounts
    WHERE user_id = v_uid AND status = 'active'
    ORDER BY created_at ASC
    LIMIT 1;

    IF v_account_id IS NULL THEN
        RAISE EXCEPTION 'No active account found';
    END IF;

    v_ref := 'DEP-' || pg_catalog.upper(pg_catalog.substring(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 12));

    INSERT INTO public.deposits (user_id, account_id, gateway, amount, charge, reference, status)
    VALUES (v_uid, v_account_id, v_gateway, pg_catalog.round(p_amount, 2), 0.00, v_ref, 'pending')
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

-- 3. Request a pending withdrawal (masks destination; never modifies balance directly)
CREATE OR REPLACE FUNCTION public.request_withdrawal(
    p_method text,
    p_amount numeric,
    p_destination text
)
RETURNS public.withdrawals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid uuid := auth.uid();
    v_account_id uuid;
    v_balance numeric(18,2);
    v_method text := pg_catalog.btrim(COALESCE(p_method, ''));
    v_dest text := pg_catalog.btrim(COALESCE(p_destination, ''));
    v_masked text;
    v_ref text;
    v_row public.withdrawals;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    IF v_method = '' OR pg_catalog.char_length(v_method) > 80 THEN
        RAISE EXCEPTION 'Please select a valid withdrawal method';
    END IF;
    IF pg_catalog.char_length(v_dest) < 4 OR pg_catalog.char_length(v_dest) > 120 THEN
        RAISE EXCEPTION 'Please enter a valid destination (minimum 4 characters)';
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 10000000 THEN
        RAISE EXCEPTION 'Amount must be greater than 0';
    END IF;

    SELECT id, balance INTO v_account_id, v_balance
    FROM public.bank_accounts
    WHERE user_id = v_uid AND status = 'active'
    ORDER BY created_at ASC
    LIMIT 1;

    IF v_account_id IS NULL THEN
        RAISE EXCEPTION 'No active account found';
    END IF;
    IF v_balance < p_amount THEN
        RAISE EXCEPTION 'Insufficient available balance';
    END IF;

    v_masked := '****' || pg_catalog.right(v_dest, 4);
    v_ref := 'WDR-' || pg_catalog.upper(pg_catalog.substring(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 12));

    INSERT INTO public.withdrawals (user_id, account_id, method, amount, charge, reference, destination_masked, status)
    VALUES (v_uid, v_account_id, v_method, pg_catalog.round(p_amount, 2), 0.00, v_ref, v_masked, 'pending')
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

-- 4. Submit a pending loan application (validates plan min/max server-side)
CREATE OR REPLACE FUNCTION public.apply_for_loan(
    p_plan_id bigint,
    p_amount numeric,
    p_purpose text DEFAULT NULL
)
RETURNS public.loan_applications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid uuid := auth.uid();
    v_account_id uuid;
    v_plan public.loan_plans;
    v_purpose text := pg_catalog.btrim(COALESCE(p_purpose, ''));
    v_row public.loan_applications;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'Amount must be greater than 0';
    END IF;
    IF pg_catalog.char_length(v_purpose) > 1000 THEN
        RAISE EXCEPTION 'Purpose must be 1000 characters or fewer';
    END IF;

    SELECT * INTO v_plan
    FROM public.loan_plans
    WHERE id = p_plan_id AND is_active = true;

    IF v_plan.id IS NULL THEN
        RAISE EXCEPTION 'Selected loan plan is unavailable';
    END IF;
    IF p_amount < v_plan.minimum_amount OR p_amount > v_plan.maximum_amount THEN
        RAISE EXCEPTION 'Amount must be between % and %', v_plan.minimum_amount, v_plan.maximum_amount;
    END IF;

    SELECT id INTO v_account_id
    FROM public.bank_accounts
    WHERE user_id = v_uid AND status = 'active'
    ORDER BY created_at ASC
    LIMIT 1;

    IF v_account_id IS NULL THEN
        RAISE EXCEPTION 'No active account found';
    END IF;

    INSERT INTO public.loan_applications (
        user_id, account_id, plan_id, requested_amount,
        interest_rate, total_installments, purpose, status
    )
    VALUES (
        v_uid, v_account_id, v_plan.id, pg_catalog.round(p_amount, 2),
        v_plan.interest_rate, v_plan.total_installments, NULLIF(v_purpose, ''), 'pending'
    )
    RETURNING * INTO v_row;

    RETURN v_row;
END;
$$;

-- Restrict RPC execution strictly to authenticated users
REVOKE ALL ON FUNCTION public.handle_new_profile_account() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.request_deposit(text, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_withdrawal(text, numeric, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.apply_for_loan(bigint, numeric, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.request_deposit(text, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_withdrawal(text, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.apply_for_loan(bigint, numeric, text) TO authenticated;

-- Seed main headquarters branch (matches site footer) & readable policy copy
INSERT INTO public.branches (name, address, city, country, phone, email, routing_code) VALUES
    ('Orlando Headquarters', '7725 N Orange Blossom Trail, Orlando, Florida 32810', 'Orlando', 'United States', '+1 (915) 227-2231', 'contact@trustbridgefinanceltd.com', 'TBFUS33')
ON CONFLICT (name) DO UPDATE SET
    phone = EXCLUDED.phone,
    email = EXCLUDED.email;

UPDATE public.policy_pages SET content =
    'TrustBridge Finance Ltd is committed to transparent, customer-first financial services built on integrity, security, and accountability. For questions regarding our operational policies, please contact contact@trustbridgefinanceltd.com.'
WHERE slug = 'company-policy';

UPDATE public.policy_pages SET content =
    'We respect your privacy and protect your personal information with strict access controls and encrypted transport. TrustBridge Finance Ltd does not sell or share account-holder data with third-party advertisers. To exercise your privacy rights, email contact@trustbridgefinanceltd.com.'
WHERE slug = 'privacy-policy';

UPDATE public.policy_pages SET content =
    'By accessing or using TrustBridge Finance Ltd services at trustbridgefinanceltd.com, you agree to provide accurate registration details, safeguard your account credentials, and comply with applicable financial regulations. Account activities requiring balance changes are subject to identity and OTP verification.'
WHERE slug = 'terms-of-service';

UPDATE public.policy_pages SET content =
    'We use essential session storage and cookies solely to maintain secure authentication, remember preferences, and improve site reliability. We do not deploy third-party advertising trackers.'
WHERE slug = 'cookie-policy';

