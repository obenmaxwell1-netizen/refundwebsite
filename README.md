# TrustBridge Finance Ltd

Web application for **TrustBridge Finance Ltd** (`trustbridgefinanceltd.com`), connected to Supabase (Auth + PostgreSQL with Row Level Security).

## Pages
- `index.html` — Homepage (services, FDR/DPS/Loan plans, testimonials, FAQ, partners, newsletter)
- `register.html` — Account registration (creates `profiles` and USD `bank_accounts` automatically)
- `login.html` — User & admin sign-in
- `dashboard.html` — Authenticated user portal (balance, transactions, deposits, withdrawals, loans, plans, beneficiaries, profile)
- `admin.html` — Role-protected admin console (RBAC via `profiles.role = 'admin'`, audited balance adjustments, KYC/account status, deposits/withdrawals/loans review, plans, inbox, site settings, policies)
- `branches.html` — Branch directory
- `contact.html` — Contact form (saves to `contact_messages`)
- `policy.html` — Policy pages (`company-policy`, `privacy-policy`, `terms-of-service`, `cookie-policy`)

## Running Locally
Requires Node.js.
```bash
node server.js
```
Then open `http://127.0.0.1:8080/` (or double-click `start-localhost.bat` on Windows).

## Database Setup (Supabase)
Apply the SQL files in order via the Supabase SQL Editor:
1. `supabase/schema.sql`
2. `supabase/app_functions.sql`
3. `supabase/grants.sql`
4. `supabase/admin_setup.sql`

To grant admin access to a registered user:
```sql
UPDATE public.profiles
SET role = 'admin'
WHERE id = (SELECT id FROM auth.users WHERE email = 'your-email@example.com');
```

## Security Notes
- Only the public Supabase publishable key is used in `assets/js/supabase-client.js`; never commit `service_role` keys or personal access tokens.
- For production deployment, move authentication sessions behind an `HttpOnly`, `Secure`, `SameSite=Lax` cookie Backend-for-Frontend (BFF) and enable MFA for admin accounts.

