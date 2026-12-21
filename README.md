# Noor e Quraan Academy — Full-Stack Online Madrasa LMS

**Noor e Quraan Academy** (Est. 2024 • Founder & Principal: **Seema Bi** • Rampur, Uttar Pradesh, India) upgraded from a static website into a full-stack Learning Management System (LMS) supporting **Super Admin**, **Teacher**, and **Student** portals, online admissions, Google Meet live classes, attendance, homework, tests, progress tracking, INR fees & Razorpay payments, donations, multi-language RTL (English, Urdu, Arabic), and centralized contact management.

---

## Official Academy Contact Configuration
- **Academy Name:** Noor e Quraan Academy
- **Phone Number:** `+91 8279-409447` (`tel:+918279409447`)
- **WhatsApp:** `+91 8279-409447` (`https://wa.me/918279409447` with pre-filled welcome message)
- **Email:** `itsseemu00786@gmail.com` (`mailto:itsseemu00786@gmail.com`)
- **Address:** Bismillah Colony, Near Metro Hospital, Rampur, Uttar Pradesh, India.
- **Timezone:** `Asia/Kolkata`

All contact fields are centralized in `js/config.js` (`NQA_CONTACT`) and persisted dynamically in `website_settings` (`public_academy_info`), editable from **Admin Dashboard → Website Settings → Contact Information Settings**.

---

## Architecture Overview
- **Frontend:** Preserved public HTML/CSS/Vanilla JS pages (`index.html`, `about.html`, `courses.html`, `course-details.html`, `teachers.html`, `gallery.html`, `events.html`, `fees.html`, `donation.html`, `admission.html`, `contact.html`, `verify.html`, `privacy.html`, `terms.html`) + Auth Portals (`login/*.html`) + Role Dashboards (`dashboard/admin/`, `dashboard/teacher/`, `dashboard/student/`).
- **Backend APIs:** 10 Vercel Serverless Functions in `/api/` (`health.js`, `auth.js`, `public.js`, `admin-users.js`, `admin-academics.js`, `teacher.js`, `student.js`, `payments.js`, `notifications.js`, `files.js`).
- **Database & Auth:**
  - **Production / Vercel:** Supabase PostgreSQL (`supabase/migrations/001`–`008`), Supabase Auth, and Supabase Private Storage.
  - **Isolated Local Demo / E2E Test DB:** Node 24 `node:sqlite` (`lib/db/sqlite-adapter.mjs`) with identical relational constraints, triggers, scrypt password hashing, and signed HTTP-only session cookies.

---

## Quick Start (Isolated Demo Mode)

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Copy environment template (optional for demo defaults):**
   ```bash
   cp .env.example .env
   ```
3. **Seed the isolated demo database (generates random secure demo passwords):**
   ```bash
   npm run seed:demo
   ```
   Generated demo credentials are printed in the terminal and saved locally to `data/DEMO_CREDENTIALS.txt` (gitignored).
4. **Start the local server:**
   ```bash
   npm run dev
   ```
   Open `http://127.0.0.1:3000`.
5. **Run verification checks:**
   ```bash
   npm run lint
   npm test
   npm run build
   ```

---

## Key Portals & Account Creation
- **Unified Portal Login:** `/login/index.html` (Student / Teacher / Admin tabs with Show/Hide Password, Remember Me, Forgot Password, and Contact Support)
- **Student Login:** `/login/student.html` (supports `NQA-STU-XXXX` or email)
- **Teacher Login:** `/login/teacher.html` (supports `NQA-TCH-XXXX` or email)
- **Admin Login:** `/login/admin.html` (Super Admin email + password)
- **Forgot / Reset Password:** `/login/forgot-password.html` & `/login/reset-password.html`

### Initial Admin, Teacher & Student Setup
1. **Initial Super Admin (Production/Local):**
   ```bash
   npm run setup:admin -- --name "Seema Bi" --email "itsseemu00786@gmail.com"
   ```
   Generates a strong temporary/initial password (or prompts interactively) without storing any hardcoded password in source code.
2. **Teachers & Students:** Created securely only by an authenticated Super Admin inside **Admin Dashboard → Teachers / Students**, or automatically when Admin approves an application in **Admin Dashboard → Admissions**. Public users cannot self-register as Teachers or Admins.

---

## Documentation
- [Supabase, Razorpay, Resend & Vercel Deployment Guide](docs/SUPABASE_AND_VERCEL_GUIDE.md)
- [Administrator User Manual](docs/ADMIN_MANUAL.md)
