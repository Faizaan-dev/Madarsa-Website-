import { getConfig } from '../lib/config.mjs';
import { getDbAdapter } from '../lib/db/index.mjs';
import { sendAcademyEmail } from '../lib/email.mjs';
import {
  getQuery,
  notifySuperAdmins,
  readJsonBody,
  sendError,
  sendJson,
  withHandler,
  writeAuditLog,
} from '../lib/http.mjs';
import {
  createPaymentOrder,
  signTestGatewayPayment,
  verifyGatewaySignature,
} from '../lib/razorpay.mjs';
import { checkMemoryRateLimit, getClientIp, hashIp } from '../lib/security.mjs';
import {
  admissionPublicSchema,
  contactPublicSchema,
  donationCreateSchema,
} from '../lib/validation/schemas.mjs';

export default withHandler(async function handler(req, res) {
  const q = getQuery(req);
  const action = q.action || 'bootstrap';
  const db = getDbAdapter();
  const cfg = getConfig();

  if (req.method === 'GET') {
    const [courses, teachers, announcements, settingsRows, activeStudentsCount] = await Promise.all([
      db.findAll('courses', { is_published: true, is_archived: false }, { orderBy: 'sort_order', ascending: true }),
      db.findAll('teachers', { is_public: true, status: 'active' }, { orderBy: 'created_at', ascending: true }),
      db.findAll('announcements', { target_scope: 'public', is_published: true }, { orderBy: 'publish_date', ascending: false, limit: 20 }),
      db.findAll('website_settings', {
        key: ['public_academy_info', 'public_admissions_config', 'public_donation_settings', 'public_gallery'],
      }),
      db.count('students', { status: 'active' }),
    ]);

    const settings = {};
    for (const s of settingsRows) settings[s.key] = s.value_json;

    const nowIso = new Date().toISOString();
    const activeAnnouncements = announcements.filter((a) => !a.expires_at || a.expires_at > nowIso);

    const safeTeachers = teachers.map((t) => ({
      id: t.id,
      name: t.full_name,
      role: t.role_title,
      initials: t.initials,
      qualification: t.qualification,
      bio: t.bio,
      isHead: Boolean(t.is_head),
    }));

    const safeCourses = courses.map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      category: c.category,
      icon: c.icon,
      level: c.level,
      summary: c.summary,
      description: c.description,
      duration: c.duration,
      mode: c.mode,
      feeDisplayMode: c.fee_display_mode,
      admissionFee: c.fee_display_mode === 'published' ? c.admission_fee : null,
      monthlyFee: c.fee_display_mode === 'published' ? c.monthly_fee : null,
    }));

    if (action === 'course') {
      const slugOrId = q.slug || q.id;
      const found = safeCourses.find((c) => c.slug === slugOrId || c.id === slugOrId) || safeCourses[0] || null;
      return sendJson(res, 200, { ok: true, course: found });
    }

    if (action === 'verify') {
      const type = q.type === 'certificate' ? 'certificate' : 'id';
      const code = String(q.code || '').trim().toUpperCase();
      const token = String(q.token || '').trim();
      if (!code && !token) {
        return sendError(res, 400, 'Please enter an ID or Certificate code.');
      }

      if (type === 'certificate') {
        const cert = token
          ? await db.findOne('certificates', { qr_token: token })
          : await db.findOne('certificates', { certificate_code: code });
        if (!cert) return sendError(res, 404, 'Certificate not found.');
        const [stu, crs] = await Promise.all([
          db.findOne('students', { id: cert.student_id }),
          cert.course_id ? db.findOne('courses', { id: cert.course_id }) : null,
        ]);
        const valid = cert.status === 'issued';
        return sendJson(res, 200, {
          ok: true,
          verification: {
            kind: 'certificate',
            valid,
            statusLabel: valid ? 'VALID & VERIFIED' : 'REVOKED',
            code: cert.certificate_code,
            studentName: stu?.full_name || 'Student',
            courseName: crs?.name || 'Islamic Studies',
            title: cert.title,
            issuedDate: cert.issued_date,
            completionDate: cert.completion_date || cert.issued_date,
          },
        });
      }

      // Digital Student ID Card verification (never exposes phone, email, DOB, guardian, address!)
      let card = token ? await db.findOne('digital_id_cards', { qr_token: token }) : null;
      let stu = card ? await db.findOne('students', { id: card.student_id }) : null;
      if (!stu && code) {
        if (code.startsWith('NQA-IDC-')) {
          card = await db.findOne('digital_id_cards', { card_code: code });
          if (card) stu = await db.findOne('students', { id: card.student_id });
        } else {
          stu = await db.findOne('students', { student_code: code });
          if (stu) card = await db.findOne('digital_id_cards', { student_id: stu.id });
        }
      }
      if (!stu) return sendError(res, 404, 'Student ID card not found.');
      const [crs, batch] = await Promise.all([
        stu.course_id ? db.findOne('courses', { id: stu.course_id }) : null,
        stu.batch_id ? db.findOne('batches', { id: stu.batch_id }) : null,
      ]);
      const cardStatus = card?.status || stu.id_card_status || 'active';
      const valid = stu.status === 'active' && cardStatus === 'active';
      return sendJson(res, 200, {
        ok: true,
        verification: {
          kind: 'id',
          valid,
          statusLabel: valid ? 'ACTIVE & VERIFIED' : cardStatus.toUpperCase(),
          code: stu.student_code,
          cardCode: card?.card_code || null,
          studentName: stu.full_name,
          courseName: crs?.name || 'Enrolled Program',
          batchName: batch?.name || 'Assigned Batch',
          academicYear: card?.academic_year || '2026-2027',
        },
      });
    }

    if (action === 'track-admission') {
      const code = String(q.admissionCode || '').trim().toUpperCase();
      const contact = String(q.contact || '').trim().toLowerCase();
      if (!code || !contact) {
        return sendError(res, 400, 'Both Admission Reference Number and Email/Phone are required.');
      }
      const adm = await db.findOne('admissions', { admission_code: code });
      if (!adm) return sendError(res, 404, 'Admission application not found.');
      const phoneDigits = String(adm.phone || '').replace(/\D/g, '').slice(-10);
      const contactDigits = contact.replace(/\D/g, '').slice(-10);
      const emailMatch = String(adm.email || '').toLowerCase() === contact;
      const phoneMatch = contactDigits.length >= 10 && phoneDigits === contactDigits;
      if (!emailMatch && !phoneMatch) {
        return sendError(res, 403, 'Provided email or phone does not match this admission reference.', 'FORBIDDEN');
      }
      const [crs, stu] = await Promise.all([
        db.findOne('courses', { id: adm.course_id }),
        adm.approved_student_id ? db.findOne('students', { id: adm.approved_student_id }) : null,
      ]);
      return sendJson(res, 200, {
        ok: true,
        admission: {
          admissionCode: adm.admission_code,
          fullName: adm.full_name,
          courseName: crs?.name || 'Course',
          preferredMode: adm.preferred_mode,
          status: adm.status,
          submittedAt: adm.created_at,
          reviewedAt: adm.reviewed_at,
          reviewNotes: adm.status === 'Rejected' ? (adm.review_notes || 'Please contact administration.') : adm.review_notes,
          studentCode: stu?.student_code || null,
        },
      });
    }

    return sendJson(res, 200, {
      ok: true,
      appMode: cfg.appMode,
      paymentMode: cfg.paymentMode,
      academyInfo: settings.public_academy_info || {},
      admissionsConfig: settings.public_admissions_config || {},
      donationSettings: settings.public_donation_settings || {},
      gallery: settings.public_gallery || [],
      courses: safeCourses,
      teachers: {
        head: safeTeachers.find((t) => t.isHead) || { name: 'Seema Bi', role: 'Founder & Principal', initials: 'SB', isHead: true },
        confirmed: safeTeachers.filter((t) => !t.isHead),
      },
      announcements: activeAnnouncements.map((a) => ({
        id: a.id,
        title: a.title,
        content: a.content,
        category: a.category,
        priority: a.priority,
        publishDate: a.publish_date,
      })),
      stats: {
        students: activeStudentsCount,
        teachers: Math.max(safeTeachers.length, 5),
        courses: safeCourses.length,
        established: settings.public_academy_info?.established || 2024,
      },
    });
  }

  if (req.method !== 'POST') {
    return sendError(res, 405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  }

  const body = await readJsonBody(req);
  const postAction = action || body.action || '';
  const ipHash = hashIp(getClientIp(req));

  if (postAction === 'admission') {
    const rl = checkMemoryRateLimit(`adm:${ipHash}`, 6, 15 * 60 * 1000);
    if (!rl.allowed) {
      return sendError(res, 429, `Too many submissions. Please retry in ${rl.retryAfterSec}s.`, 'RATE_LIMITED');
    }

    const parsed = admissionPublicSchema.safeParse(body);
    if (!parsed.success) {
      return sendError(res, 400, parsed.error.issues[0]?.message || 'Please complete all required admission fields.');
    }
    if (parsed.data.websiteHoneypot) {
      return sendError(res, 400, 'Spam check triggered.');
    }

    const course = parsed.data.courseId
      ? await db.findOne('courses', { id: parsed.data.courseId })
      : await db.findOne('courses', { slug: parsed.data.courseSlug || 'noorani-qaida' });
    if (!course) {
      return sendError(res, 400, 'Selected course is not available.');
    }

    const admissionCode = await db.nextCode('NQA-ADM');
    const created = await db.insert('admissions', {
      admission_code: admissionCode,
      full_name: parsed.data.fullName,
      dob: parsed.data.dob || null,
      gender: parsed.data.gender || null,
      guardian_name: parsed.data.guardianName || null,
      phone: parsed.data.phone,
      whatsapp: parsed.data.whatsapp,
      email: parsed.data.email.toLowerCase(),
      address: parsed.data.address,
      city: parsed.data.city || null,
      state: parsed.data.state || null,
      country: parsed.data.country || 'India',
      course_id: course.id,
      preferred_mode: parsed.data.preferredMode,
      preferred_timing: parsed.data.preferredTiming,
      previous_education: parsed.data.previousEducation || null,
      message: parsed.data.message || null,
      privacy_consent: true,
      status: 'Pending',
    });

    await notifySuperAdmins({
      title: `New Admission: ${admissionCode}`,
      message: `${parsed.data.fullName} applied for ${course.name} (${parsed.data.preferredMode}).`,
      category: 'Admission',
      linkUrl: '/dashboard/admin/index.html#admissions',
    });

    const academySettings = await db.findOne('website_settings', { key: 'public_academy_info' });
    const academyContact = academySettings?.value_json || {};
    const contactPhone = academyContact.phoneNumber || cfg.academyPhone || '+91 8279-409447';
    const contactEmail = academyContact.email || cfg.academyEmail || 'itsseemu00786@gmail.com';

    await sendAcademyEmail({
      to: parsed.data.email,
      subject: `Noor e Quraan Academy — Admission Application Received (${admissionCode})`,
      text: `Assalamu Alaikum ${parsed.data.fullName},\n\nYour admission application (${admissionCode}) for ${course.name} has been received. Our administration team will review it shortly.\n\nPhone / WhatsApp: ${contactPhone}\nEmail: ${contactEmail}`,
      html: `<p>Assalamu Alaikum <strong>${parsed.data.fullName}</strong>,</p><p>Your admission application (<strong>${admissionCode}</strong>) for <strong>${course.name}</strong> has been received and is pending administrative review.</p><p>For queries, call or WhatsApp <strong>${contactPhone}</strong> or email <a href="mailto:${contactEmail}">${contactEmail}</a>.</p>`,
    });

    await writeAuditLog({
      actorRole: 'public',
      action: 'admission_submitted',
      entityType: 'admissions',
      entityId: created.id,
      details: { admissionCode, course: course.name },
      req,
    });

    return sendJson(res, 201, {
      ok: true,
      admissionCode,
      status: created.status,
      courseName: course.name,
      message: `Application submitted successfully! Your reference number is ${admissionCode}.`,
    });
  }

  if (postAction === 'contact') {
    const rl = checkMemoryRateLimit(`contact:${ipHash}`, 8, 15 * 60 * 1000);
    if (!rl.allowed) {
      return sendError(res, 429, `Too many messages sent. Please retry in ${rl.retryAfterSec}s.`, 'RATE_LIMITED');
    }

    const parsed = contactPublicSchema.safeParse(body);
    if (!parsed.success) {
      return sendError(res, 400, parsed.error.issues[0]?.message || 'Please complete all required contact fields.');
    }
    if (parsed.data.websiteHoneypot) {
      return sendError(res, 400, 'Spam check triggered.');
    }

    const created = await db.insert('contact_messages', {
      name: parsed.data.name,
      phone: parsed.data.phone,
      email: parsed.data.email || null,
      interested_course: parsed.data.interestedCourse || null,
      subject: parsed.data.subject,
      message: parsed.data.message,
      status: 'New',
      ip_hash: ipHash,
    });

    await notifySuperAdmins({
      title: `New Contact Message: ${parsed.data.subject}`,
      message: `From ${parsed.data.name} (${parsed.data.phone})${parsed.data.interestedCourse ? ' • Course: ' + parsed.data.interestedCourse : ''}`,
      category: 'General',
      linkUrl: '/dashboard/admin/index.html#messages',
    });

    const academySettings = await db.findOne('website_settings', { key: 'public_academy_info' });
    const notifyRecipient = academySettings?.value_json?.email || cfg.adminNotificationEmail || 'itsseemu00786@gmail.com';
    if (notifyRecipient) {
      await sendAcademyEmail({
        to: notifyRecipient,
        subject: `[NQA Enquiry] ${parsed.data.subject}`,
        text: `Name: ${parsed.data.name}\nPhone: ${parsed.data.phone}\nEmail: ${parsed.data.email || 'N/A'}\nInterested Course: ${parsed.data.interestedCourse || 'Not specified'}\n\n${parsed.data.message}`,
        html: `<p><strong>New Contact Enquiry — Noor e Quraan Academy</strong></p><ul><li><strong>Name:</strong> ${parsed.data.name}</li><li><strong>Phone:</strong> ${parsed.data.phone}</li><li><strong>Email:</strong> ${parsed.data.email || 'N/A'}</li><li><strong>Interested Course:</strong> ${parsed.data.interestedCourse || 'Not specified'}</li><li><strong>Subject:</strong> ${parsed.data.subject}</li></ul><p>${parsed.data.message}</p>`,
      });
    }

    return sendJson(res, 201, {
      ok: true,
      id: created.id,
      message: 'Your message has been sent to Noor e Quraan Academy administration.',
    });
  }

  if (postAction === 'donation') {
    const rl = checkMemoryRateLimit(`donation:${ipHash}`, 10, 15 * 60 * 1000);
    if (!rl.allowed) {
      return sendError(res, 429, 'Too many requests. Please wait before trying again.', 'RATE_LIMITED');
    }

    const parsed = donationCreateSchema.safeParse(body);
    if (!parsed.success) {
      return sendError(res, 400, parsed.error.issues[0]?.message || 'Invalid donation input.');
    }

    const donationCode = await db.nextCode('NQA-DON');

    if (parsed.data.paymentMethod === 'upi_qr') {
      const created = await db.insert('donations', {
        donation_code: donationCode,
        donor_name: parsed.data.donorName || 'Well-wisher',
        donor_phone: parsed.data.donorPhone || null,
        donor_email: parsed.data.donorEmail || null,
        purpose: parsed.data.purpose,
        amount: parsed.data.amount,
        currency: 'INR',
        payment_method: 'upi_qr',
        upi_reference: parsed.data.upiReference || null,
        status: 'pending_verification',
      });

      await notifySuperAdmins({
        title: `UPI Donation Pending Verification (${donationCode})`,
        message: `₹${parsed.data.amount} pledged by ${created.donor_name}. Ref: ${parsed.data.upiReference || 'Not entered'}`,
        category: 'General',
        linkUrl: '/dashboard/admin/index.html#donations',
      });

      return sendJson(res, 201, {
        ok: true,
        donationId: created.id,
        donationCode,
        status: 'pending_verification',
        message: `Thank you! Your donation (${donationCode}) is recorded as pending verification until confirmed by academy administration.`,
      });
    }

    // Online payment gateway (Razorpay / Test mode)
    const order = await createPaymentOrder({
      amountInr: parsed.data.amount,
      receiptCode: donationCode,
      notes: { type: 'donation', purpose: parsed.data.purpose, donationCode },
    });

    const created = await db.insert('donations', {
      donation_code: donationCode,
      donor_name: parsed.data.donorName || 'Well-wisher',
      donor_phone: parsed.data.donorPhone || null,
      donor_email: parsed.data.donorEmail || null,
      purpose: parsed.data.purpose,
      amount: parsed.data.amount,
      currency: 'INR',
      payment_method: 'razorpay',
      gateway_order_id: order.orderId,
      status: 'pending_verification',
    });

    return sendJson(res, 201, {
      ok: true,
      donationId: created.id,
      donationCode,
      order,
    });
  }

  if (postAction === 'donation-verify') {
    const { donationId, orderId, paymentId, signature, simulateTestSuccess } = body;
    const donation = await db.findOne('donations', { id: donationId });
    if (!donation) return sendError(res, 404, 'Donation record not found.');
    if (donation.status === 'verified') {
      return sendJson(res, 200, { ok: true, donation, alreadyVerified: true });
    }

    let resolvedPaymentId = paymentId;
    let resolvedSignature = signature;
    const isTestSim = cfg.paymentMode === 'test' && !cfg.hasRealRazorpay;

    // In test mode only, allow server-assisted test checkout signing when simulateTestSuccess is requested
    if (isTestSim && simulateTestSuccess === true) {
      resolvedPaymentId = `pay_test_${Date.now()}`;
      resolvedSignature = signTestGatewayPayment(donation.gateway_order_id, resolvedPaymentId);
    }

    const valid = verifyGatewaySignature({
      orderId: orderId || donation.gateway_order_id,
      paymentId: resolvedPaymentId,
      signature: resolvedSignature,
      isSimulatedTestOrder: isTestSim,
    });

    if (!valid) {
      await db.update('donations', { id: donation.id }, { status: 'failed', notes: 'Signature verification failed' });
      return sendError(res, 400, 'Payment signature verification failed.', 'INVALID_SIGNATURE');
    }

    const receiptCode = await db.nextCode('NQA-RCP');
    const [updated] = await db.update('donations', { id: donation.id }, {
      gateway_payment_id: resolvedPaymentId,
      receipt_code: receiptCode,
      status: 'verified',
      verified_at: new Date().toISOString(),
    });

    return sendJson(res, 200, {
      ok: true,
      paymentMode: cfg.paymentMode,
      donation: updated,
      receiptCode,
      message: `Donation verified (${receiptCode}). JazakAllah Khair!`,
    });
  }

  return sendError(res, 400, 'Unknown public action.');
});
