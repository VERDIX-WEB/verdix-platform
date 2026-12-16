# VERDIX Platform

Smart recycling and rewards platform. The repository currently contains a staging foundation for three routes on one Node.js service:

- `/` — public landing page and company-interest form.
- `/rewards` — phone OTP account entry, point balance and account activity.
- `/admin` — email OTP sign-in and an admin-only company-lead dashboard.

## Run locally

Requirements: Node.js 20 or later.

```bash
npm start
```

The service listens on `http://localhost:10000` (or the `PORT` environment variable).

## Environment variables

Set these in Render's Environment page. Do not commit credentials to Git.

| Variable | Purpose |
| --- | --- |
| `SUPABASE_URL` | Supabase project API URL |
| `SUPABASE_PUBLISHABLE_KEY` | Public publishable key (safe to expose in browser; protected by RLS) |

No Supabase service-role key is used by this web service. The public key is intentionally returned to the browser by `/api/config`; database access is restricted by Row Level Security.

## Supabase project

The connected project is `verdix` (project ref `qnhtophjxgfoyohxnntu`). The database includes profiles, admin memberships, materials, point rules, partners, bins, company leads, deposits, points ledger, rewards, redemptions, collection requests and audit logs.

Migrations applied:
- `verdix_core_platform_schema`
- `verdix_admin_rls_and_company_intake`
- `verdix_private_security_helpers_and_intake_rls`

The company-interest form inserts only permitted columns. RLS checks input shape and a database trigger validates and prevents repeated submissions using the same contact details within a short interval. Administrative reads and updates are gated by the private `has_admin_role` helper.

## Enable real authentication

The rewards login calls Supabase Phone OTP. Before real SMS can be delivered, enable Phone Auth and configure a real SMS provider in Supabase Auth settings (for example Twilio, Vonage or MessageBird). Configure CAPTCHA and production rate limits before opening registration publicly.

The admin login uses Supabase email OTP. Confirm that the email provider and your production SMTP settings are configured before relying on it.

## Grant the first administrator

Admin membership is deliberately **not** granted automatically. First sign in once through `/admin` using the intended administrator email. Then, in the Supabase SQL editor, replace the placeholder with that exact verified email and run:

```sql
insert into public.admin_memberships (user_id, role)
select id, 'super_admin'
from auth.users
where lower(email) = lower('REPLACE_WITH_VERIFIED_ADMIN_EMAIL')
on conflict (user_id) do update set role = excluded.role;
```

Only an authorized project owner should run this statement. Keep a record of who receives elevated access.

## Deployment

Render web service settings:
- Runtime: Node
- Branch: `main`
- Build command: `npm install`
- Start command: `npm start`
- Health check: `/healthz`
- Region: Frankfurt (near the Supabase EU-West region)

Configure the two environment variables above, then deploy. Git pushes to the linked branch can be configured for automatic deploys.

## Important current limitations

This is a staging foundation, not a production-complete recycling operation:
- The 3D area embeds the previously supplied design-preview URL; the original GLB asset has not yet been imported into this repository.
- AI material recognition is not connected to a trained/inference model.
- Physical QR scanners, weighing scales, bin sensors and IoT telemetry are not connected.
- Deposit verification, point issuance and reward redemption require their controlled operational workflows before they should be enabled.
- SMS delivery and production SMTP require provider configuration and real credentials.
- The admin UI is an initial company-lead review screen, not the complete Super Admin control suite.
- No real user, partner, organization, contact details or impact figures have been fabricated.

## Security and repository visibility

All application credentials must remain in Render/Supabase secret settings, never in Git. The repository is currently configured as **Public**; switch it to Private in GitHub Settings before adding any non-public source, operational details or private assets. The current code contains no service-role key.

Supabase security checks reported no security findings immediately after the latest RLS migration. This is not a penetration test or a production security certification. Complete independent security review, backups, monitoring, legal/privacy review and end-to-end testing before real personal data or live operations.
