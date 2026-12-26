-- =============================================================================
-- TrustBridge Finance Ltd — Explicit Least-Privilege Grants for Supabase Roles
-- =============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- Public read-only catalog & content tables
GRANT SELECT ON TABLE
    public.site_settings,
    public.features,
    public.about_items,
    public.services,
    public.why_choose_items,
    public.how_it_works_steps,
    public.overview_stats,
    public.testimonials,
    public.faqs,
    public.partners,
    public.branches,
    public.policy_pages,
    public.fdr_plans,
    public.dps_plans,
    public.loan_plans
TO anon, authenticated;

-- Public submission forms (INSERT only; SELECT/UPDATE/DELETE remain denied)
REVOKE ALL ON TABLE public.newsletter_subscribers FROM anon, authenticated;
GRANT INSERT (email) ON TABLE public.newsletter_subscribers TO anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.newsletter_subscribers_id_seq TO anon, authenticated;

REVOKE ALL ON TABLE public.contact_messages FROM anon, authenticated;
GRANT INSERT (full_name, email, subject, message) ON TABLE public.contact_messages TO anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.contact_messages_id_seq TO anon, authenticated;

-- Authenticated user-scoped tables (RLS restricts rows to auth.uid())
REVOKE ALL ON TABLE public.profiles FROM anon;
REVOKE INSERT, DELETE, UPDATE ON TABLE public.profiles FROM authenticated;
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE (full_name, phone, address, country, is_2fa_enabled) ON TABLE public.profiles TO authenticated;

REVOKE ALL ON TABLE
    public.bank_accounts,
    public.transactions,
    public.fdr_subscriptions,
    public.dps_subscriptions,
    public.loan_applications,
    public.deposits,
    public.withdrawals
FROM anon;
GRANT SELECT ON TABLE
    public.bank_accounts,
    public.transactions,
    public.fdr_subscriptions,
    public.dps_subscriptions,
    public.loan_applications,
    public.deposits,
    public.withdrawals
TO authenticated;

REVOKE ALL ON TABLE public.beneficiaries FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.beneficiaries TO authenticated;

