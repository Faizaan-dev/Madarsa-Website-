# Supabase, Payment, Email & Vercel Deployment Guide

## 1. Required Environment Variables

Configure these in `.env` locally (never commit `.env`) and in **Vercel → Project Settings → Environment Variables**:

| Variable | Required For | Description |
|---|---|---|
| `APP_MODE` | Runtime | `demo` for isolated demo/preview, `production` for live academy |
| `DB_DRIVER` | Database | `supabase` in production/Vercel; `sqlite` for local demo |
| `SESSION_SECRET` | Auth | 64-char random hex secret (`openssl rand -hex 32`) |
| `PASSWORD_PEPPER` | Auth | 32+ char random string (`openssl rand -hex 24`) |
| `APP_BASE_URL` | Links | Full HTTPS URL e.g. `https://noorequraan.vercel.app` |
| `SUPABASE_URL` | Production DB | Project URL from Supabase Settings → API |
| `SUPABASE_ANON_KEY` | Production DB | Anon public key from Supabase Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | Production DB | **Server-only** service role key (never expose in `js/`) |
| `SUPABASE_STORAGE_BUCKET` | Private Files | Private bucket name, default `nqa-protected-files` |
| `PAYMENT_MODE` | Payments | `test` until Razorpay live KYC is approved, then `live` |
| `RAZORPAY_KEY_ID` | Payments | `rzp_test_...` or `rzp_live_...` |
| `RAZORPAY_KEY_SECRET` | Payments | Razorpay API secret for order creation & HMAC verification |
| `RAZORPAY_WEBHOOK_SECRET` | Webhooks | Secret configured in Razorpay Dashboard → Webhooks |
| `RESEND_API_KEY` | Emails | `re_...` key from Resend.com (suppressed in `APP_MODE=demo`) |
| `EMAIL_FROM` | Emails | Verified sender address in Resend |
| `ADMIN_NOTIFICATION_EMAIL` | Emails | `itsseemu00786@gmail.com` |
| `ACADEMY_TIMEZONE` | Schedules | `Asia/Kolkata` |
| `ACADEMY_PHONE` | Contact | `+91 8279-409447` |
| `ACADEMY_WHATSAPP` | Contact | `+91 8279-409447` |
| `ACADEMY_EMAIL` | Contact | `itsseemu00786@gmail.com` |

---

## 2. Supabase Configuration Steps

1. Create a free-tier Supabase project in Mumbai (`ap-south-1`).
2. Open **SQL Editor** and run migrations in order:
   1. `supabase/migrations/001_initial_schema.sql`
   2. `supabase/migrations/002_rls_policies.sql`
   3. `supabase/migrations/003_functions_and_triggers.sql`
   4. `supabase/migrations/004_seed_core_data.sql`
   5. `supabase/migrations/005_update_academy_contact_email.sql`
   6. `supabase/migrations/006_contact_upgrades.sql`
   7. `supabase/migrations/007_advanced_auth_and_lms.sql`
   8. `supabase/migrations/008_advanced_lms_modules.sql`
3. Open **Storage → Create Bucket**:
   - Name: `nqa-protected-files`
   - Public bucket: **OFF (Private)** — all homework, submissions, and study materials are accessed via short-lived signed URLs.
4. Create the first **Super Admin** user via CLI (with `DB_DRIVER=supabase` and `SUPABASE_*` set in `.env`):
   ```bash
   npm run setup:admin -- --name "Seema Bi" --email "itsseemu00786@gmail.com"
   ```
   (Or create the user in Supabase **Authentication → Users** and insert their `profiles` + `user_roles` (`role = 'super_admin'`) rows via SQL Editor.)

---

## 3. Razorpay & Webhook Setup

1. Keep `PAYMENT_MODE=test` while verifying test payments.
2. In Razorpay Dashboard → Webhooks, point webhook URL to:
   `https://<your-domain>/api/payments?action=webhook`
   Enable events: `payment.captured`, `payment.failed`, `refund.processed`.
3. Copy the Webhook Secret into `RAZORPAY_WEBHOOK_SECRET`.

---

## 4. GitHub & Vercel Deployment

1. Push the `advanced-lms-upgrade` branch to GitHub (merge to `main` only after reviewing demo preview).
2. In Vercel, import the GitHub repository:
   - Build Command: `npm run build`
   - Output Directory: `dist`
   - Serverless Functions: automatically served from `/api/*.js` (10 functions, compatible with Vercel Hobby free tier).
3. Add the environment variables above and deploy a Preview URL before switching `APP_MODE=production`.

---

## 5. Database Backup & Recovery

- **Supabase PostgreSQL:** Enable daily automated backups in Supabase Dashboard or run scheduled `pg_dump` exports via Supabase connection string into encrypted storage.
- **CSV Snapshots:** Admins can export Students, Attendance, and Financial Reports at any time from **Admin Dashboard → Reports**.
