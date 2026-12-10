# Noor e Quraan Academy — Administrator User Manual

## 1. Signing In
- Visit `/login/admin.html` and sign in with your Super Admin email and password.
- Public users cannot self-register as administrators or teachers.

## 2. Dashboard Overview
- Displays live counts for Total Students, Active Students, Active Teachers, Courses, Active Batches, Pending Admissions, Today's Classes (`Asia/Kolkata`), Monthly Fee Collection (INR), Pending Fees, Attendance %, New Contact Messages, and Pending UPI Donations, plus the recent security Audit Log.

## 3. Managing Students, Teachers, Courses & Batches
- **Students:** Add students (auto-generates `NQA-STU-XXXX` and temporary password), search/filter, transfer between batches (capacity enforced), reset login passwords, activate/deactivate accounts, and export CSV.
- **Teachers:** Add teachers (auto-generates `NQA-TCH-XXXX`), reset passwords, activate/deactivate accounts, and monitor batch assignments & session counts.
- **Courses:** Create, edit, archive, set INR Admission/Monthly fees, and choose whether fees appear publicly or show `"Contact Academy"`.
- **Batches:** Configure batch timings (IST), teacher, Google Meet link, and max capacity (default 25; server blocks over-enrollment).

## 4. Online Admissions Workflow
- Public applicants submit `/admission.html` and receive `NQA-ADM-XXXX`.
- Open **Admissions** in Admin Dashboard to mark applications `Under Review`, `Rejected`, or `Approve` (select target batch).
- Approving creates the student record, login account, batch enrollment, and initial fee invoices atomically, preventing duplicates if clicked twice.

## 5. Fees, Payments & Donations
- Use **Generate Monthly Invoices** or **+ Create Invoice** to bill students in INR with optional discounts/scholarships.
- Record offline cash/UPI/bank payments with automatic `NQA-RCP-XXXX` receipts, send fee reminders, or view online Razorpay verified payments.
- Under **Donations**, review direct UPI QR pledges (`pending_verification`) and click **Verify** after confirming bank receipt to issue a receipt code.

## 6. Contact Enquiries & Contact Settings
- All enquiries from `/contact.html` and homepage appear in **Contact Messages** (including Interested Course) and trigger email notifications to the configured academy email (`itsseemu00786@gmail.com`).
- Update Phone (`+91 8279-409447`), WhatsApp, Email, Address, Office Hours, and Default WhatsApp Message anytime in **Website Settings → Contact Information Settings**; changes reflect immediately across the public website, footers, receipts, and ID cards.
