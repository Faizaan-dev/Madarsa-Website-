import { getConfig } from '../lib/config.mjs';
import { getDbAdapter } from '../lib/db/index.mjs';
import { sendAcademyEmail } from '../lib/email.mjs';
import {
  getQuery,
  getSessionContext,
  readJsonBody,
  readRawBody,
  requireAuth,
  sendError,
  sendJson,
  withHandler,
  writeAuditLog,
} from '../lib/http.mjs';
import {
  createPaymentOrder,
  signTestGatewayPayment,
  verifyGatewaySignature,
  verifyRazorpayWebhookSignature,
} from '../lib/razorpay.mjs';
import { invoiceCreateSchema, offlinePaymentSchema } from '../lib/validation/schemas.mjs';

function computeInvoiceStatus(netAmount, paidAmount, dueDate, currentStatus) {
  if (paidAmount >= netAmount && netAmount >= 0) return 'Paid';
  if (paidAmount > 0 && paidAmount < netAmount) return 'Partially Paid';
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  if (dueDate && dueDate < today) return 'Overdue';
  return currentStatus === 'Paid' ? 'Pending' : (currentStatus || 'Pending');
}

async function applyVerifiedPaymentToInvoice(db, payment) {
  const inv = await db.findOne('invoices', { id: payment.invoice_id });
  if (!inv) return null;
  const allVerified = await db.findAll('payments', { invoice_id: inv.id, status: 'verified' });
  const totalPaid = allVerified.reduce((s, p) => s + Number(p.amount), 0);
  const nextStatus = computeInvoiceStatus(Number(inv.net_amount), totalPaid, inv.due_date, inv.status);
  const [updated] = await db.update('invoices', { id: inv.id }, {
    paid_amount: totalPaid,
    status: nextStatus,
  });
  return updated;
}

export default withHandler(async function handler(req, res) {
  const db = getDbAdapter();
  const cfg = getConfig();
  const q = getQuery(req);
  const action = q.action || 'overview';

  // --- RAZORPAY WEBHOOK (HMAC Verified, No Session Cookie) ---
  if (req.method === 'POST' && action === 'webhook') {
    const rawBuf = await readRawBody(req);
    const sigHeader = req.headers['x-razorpay-signature'];
    if (!verifyRazorpayWebhookSignature(rawBuf, sigHeader)) {
      return sendError(res, 401, 'Invalid webhook signature.', 'INVALID_WEBHOOK_SIGNATURE');
    }
    const event = JSON.parse(rawBuf.toString('utf8'));
    const evType = event.event;
    const payEntity = event.payload?.payment?.entity;

    if (evType === 'payment.captured' && payEntity?.order_id) {
      const existingByPayId = await db.findOne('payments', { gateway_payment_id: payEntity.id });
      if (existingByPayId && existingByPayId.status === 'verified') {
        return sendJson(res, 200, { ok: true, deduplicated: true });
      }
      const pending = await db.findOne('payments', { gateway_order_id: payEntity.order_id });
      if (pending && pending.status !== 'verified') {
        await db.update('payments', { id: pending.id }, {
          gateway_payment_id: payEntity.id,
          status: 'verified',
          verified_at: new Date().toISOString(),
        });
        await applyVerifiedPaymentToInvoice(db, pending);
      } else {
        const don = await db.findOne('donations', { gateway_order_id: payEntity.order_id });
        if (don && don.status !== 'verified') {
          const receiptCode = don.receipt_code || (await db.nextCode('NQA-RCP'));
          await db.update('donations', { id: don.id }, {
            gateway_payment_id: payEntity.id,
            receipt_code: receiptCode,
            status: 'verified',
            verified_at: new Date().toISOString(),
          });
        }
      }
    } else if (evType === 'payment.failed' && payEntity?.order_id) {
      const pending = await db.findOne('payments', { gateway_order_id: payEntity.order_id });
      if (pending && pending.status === 'pending') {
        await db.update('payments', { id: pending.id }, {
          status: 'failed',
          failure_reason: payEntity.error_description || 'Payment failed at gateway',
        });
      }
    }

    return sendJson(res, 200, { ok: true, received: evType });
  }

  // --- RECEIPT FETCH (Student own or Admin) ---
  if (req.method === 'GET' && action === 'receipt') {
    const ctx = await requireAuth(req, res, ['super_admin', 'student']);
    if (!ctx) return;
    const payment = await db.findOne('payments', { id: q.paymentId });
    if (!payment) return sendError(res, 404, 'Payment receipt not found.');
    if (ctx.role === 'student' && payment.student_id !== ctx.student?.id) {
      return sendError(res, 403, 'You may only view your own receipts.', 'FORBIDDEN');
    }
    const [student, invoice, infoSetting] = await Promise.all([
      db.findOne('students', { id: payment.student_id }),
      db.findOne('invoices', { id: payment.invoice_id }),
      db.findOne('website_settings', { key: 'public_academy_info' }),
    ]);
    const [course, batch] = await Promise.all([
      invoice?.course_id ? db.findOne('courses', { id: invoice.course_id }) : null,
      invoice?.batch_id ? db.findOne('batches', { id: invoice.batch_id }) : null,
    ]);
    const academyInfo = infoSetting?.value_json || {};
    const totalFeeAmount = Number(invoice?.net_amount || payment.amount);
    const totalPaidOnInvoice = Number(invoice?.paid_amount || payment.amount);
    const remainingBalance = Math.max(0, totalFeeAmount - totalPaidOnInvoice);
    const transactionId =
      payment.gateway_payment_id ||
      payment.metadata_json?.reference ||
      payment.gateway_order_id ||
      payment.receipt_code;

    return sendJson(res, 200, {
      ok: true,
      receipt: {
        receiptCode: payment.receipt_code,
        amount: payment.amount,
        totalFeeAmount,
        totalPaidOnInvoice,
        remainingBalance,
        currency: payment.currency,
        paymentMethod: payment.payment_method,
        transactionId,
        status: payment.status,
        verifiedAt: payment.verified_at || payment.created_at,
        studentName: student?.full_name || 'Student',
        studentCode: student?.student_code || '',
        invoiceCode: invoice?.invoice_code || '',
        feeType: invoice?.fee_type || '',
        billingMonth: invoice?.billing_month || '',
        courseName: course?.name || '',
        batchName: batch?.name || '',
        academyName: academyInfo.academyName || 'Noor e Quraan Academy',
        academyAddress: academyInfo.address || 'Bismillah Colony, Near Metro Hospital, Rampur, Uttar Pradesh, India.',
        academyPhone: academyInfo.phoneNumber || '+91 8279-409447',
        academyEmail: academyInfo.email || 'itsseemu00786@gmail.com',
      },
    });
  }

  // --- CREATE PAYMENT ORDER (Student own invoice or Admin) ---
  if (req.method === 'POST' && action === 'create-order') {
    const ctx = await requireAuth(req, res, ['super_admin', 'student']);
    if (!ctx) return;
    const body = await readJsonBody(req);
    const invoice = await db.findOne('invoices', { id: body.invoiceId });
    if (!invoice) return sendError(res, 404, 'Invoice not found.');
    if (ctx.role === 'student' && invoice.student_id !== ctx.student?.id) {
      return sendError(res, 403, 'You can only pay your own invoices.', 'FORBIDDEN');
    }
    const remaining = Math.max(0, Number(invoice.net_amount) - Number(invoice.paid_amount));
    const payAmount = body.amount ? Math.min(Number(body.amount), remaining) : remaining;
    if (payAmount <= 0) return sendError(res, 400, 'This invoice has no remaining balance.');

    const receiptCode = await db.nextCode('NQA-RCP');
    const order = await createPaymentOrder({
      amountInr: payAmount,
      receiptCode,
      notes: { invoiceId: invoice.id, invoiceCode: invoice.invoice_code, studentId: invoice.student_id },
    });

    const payment = await db.insert('payments', {
      receipt_code: receiptCode,
      invoice_id: invoice.id,
      student_id: invoice.student_id,
      amount: payAmount,
      currency: 'INR',
      payment_method: 'razorpay',
      gateway_order_id: order.orderId,
      status: 'pending',
    });

    return sendJson(res, 201, { ok: true, paymentId: payment.id, receiptCode, order });
  }

  // --- VERIFY ONLINE PAYMENT SIGNATURE (Student own or Admin) ---
  if (req.method === 'POST' && action === 'verify-payment') {
    const ctx = await requireAuth(req, res, ['super_admin', 'student']);
    if (!ctx) return;
    const body = await readJsonBody(req);
    const payment = await db.findOne('payments', { id: body.paymentId });
    if (!payment) return sendError(res, 404, 'Payment record not found.');
    if (ctx.role === 'student' && payment.student_id !== ctx.student?.id) {
      return sendError(res, 403, 'Forbidden.', 'FORBIDDEN');
    }
    if (payment.status === 'verified') {
      return sendJson(res, 200, { ok: true, payment, alreadyVerified: true });
    }

    let gatewayPayId = body.gatewayPaymentId;
    let signature = body.signature;
    const isTestSim = cfg.paymentMode === 'test' && !cfg.hasRealRazorpay;

    if (isTestSim && body.simulateTestSuccess === true) {
      gatewayPayId = `pay_test_${Date.now()}`;
      signature = signTestGatewayPayment(payment.gateway_order_id, gatewayPayId);
    }

    // Duplicate gateway_payment_id check
    if (gatewayPayId) {
      const dup = await db.findOne('payments', { gateway_payment_id: gatewayPayId });
      if (dup && dup.id !== payment.id) {
        return sendError(res, 409, 'Duplicate gateway payment ID detected.', 'DUPLICATE_PAYMENT');
      }
    }

    const valid = verifyGatewaySignature({
      orderId: body.orderId || payment.gateway_order_id,
      paymentId: gatewayPayId,
      signature,
      isSimulatedTestOrder: isTestSim,
    });

    if (!valid) {
      await db.update('payments', { id: payment.id }, { status: 'failed', failure_reason: 'Signature verification failed' });
      return sendError(res, 400, 'Payment verification failed: invalid signature.', 'INVALID_SIGNATURE');
    }

    const [verifiedPay] = await db.update('payments', { id: payment.id }, {
      gateway_payment_id: gatewayPayId,
      gateway_signature: signature,
      status: 'verified',
      verified_by: ctx.userId,
      verified_at: new Date().toISOString(),
    });
    const updatedInvoice = await applyVerifiedPaymentToInvoice(db, verifiedPay);
    const stu = await db.findOne('students', { id: verifiedPay.student_id });
    if (stu?.user_id) {
      await db.insert('notifications', {
        user_id: stu.user_id,
        title: `Payment Verified (${verifiedPay.receipt_code})`,
        message: `₹${verifiedPay.amount} payment verified. Your PDF receipt is ready to download.`,
        category: 'Fee Reminder',
        is_read: false,
      });
    }

    await writeAuditLog({
      actorUserId: ctx.userId,
      actorRole: ctx.role,
      action: 'payment_verified',
      entityType: 'payments',
      entityId: payment.id,
      details: { receiptCode: payment.receipt_code, amount: payment.amount, mode: cfg.paymentMode },
      req,
    });

    return sendJson(res, 200, {
      ok: true,
      paymentMode: cfg.paymentMode,
      payment: verifiedPay,
      invoice: updatedInvoice,
      message: `Payment verified! Receipt: ${payment.receipt_code}`,
    });
  }

  // --- ADMIN ONLY ROUTES BELOW ---
  const adminCtx = await requireAuth(req, res, ['super_admin']);
  if (!adminCtx) return;

  if (req.method === 'GET' && action === 'overview') {
    const [invoices, payments, donations, students, courses] = await Promise.all([
      db.findAll('invoices', {}, { orderBy: 'created_at', ascending: false }),
      db.findAll('payments', {}, { orderBy: 'created_at', ascending: false }),
      db.findAll('donations', {}, { orderBy: 'created_at', ascending: false }),
      db.findAll('students'),
      db.findAll('courses'),
    ]);
    const stuMap = Object.fromEntries(students.map((s) => [s.id, s]));
    const cMap = Object.fromEntries(courses.map((c) => [c.id, c.name]));

    const enrichedInvoices = invoices.map((i) => ({
      ...i,
      studentName: stuMap[i.student_id]?.full_name || 'Unknown',
      studentCode: stuMap[i.student_id]?.student_code || '',
      courseName: cMap[i.course_id] || 'General',
    }));

    if (q.format === 'csv') {
      const headers = ['Invoice #', 'Student ID', 'Student Name', 'Fee Type', 'Month', 'Net Amount', 'Paid Amount', 'Due Date', 'Status'];
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = [headers.join(','), ...enrichedInvoices.map((i) => [i.invoice_code, i.studentCode, i.studentName, i.fee_type, i.billing_month, i.net_amount, i.paid_amount, i.due_date, i.status].map(esc).join(','))].join('\n');
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="nqa-financial-report.csv"');
      return res.end(csv);
    }

    return sendJson(res, 200, {
      ok: true,
      paymentMode: cfg.paymentMode,
      invoices: enrichedInvoices,
      payments: payments.map((p) => ({
        ...p,
        studentName: stuMap[p.student_id]?.full_name || 'Unknown',
        studentCode: stuMap[p.student_id]?.student_code || '',
      })),
      donations,
    });
  }

  if (req.method === 'POST' && action === 'create-invoice') {
    const body = await readJsonBody(req);
    const parsed = invoiceCreateSchema.safeParse(body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0]?.message || 'Invalid invoice input.');
    const d = parsed.data;
    const stu = await db.findOne('students', { id: d.studentId });
    if (!stu) return sendError(res, 404, 'Student not found.');

    const netAmount = Math.max(0, d.baseAmount - d.discountAmount - d.scholarshipAmount);
    const invoiceCode = await db.nextCode('NQA-INV');
    const inv = await db.insert('invoices', {
      invoice_code: invoiceCode,
      student_id: stu.id,
      course_id: stu.course_id,
      batch_id: stu.batch_id,
      fee_type: d.feeType,
      billing_month: d.billingMonth || new Date().toISOString().slice(0, 7),
      base_amount: d.baseAmount,
      discount_amount: d.discountAmount,
      scholarship_amount: d.scholarshipAmount,
      net_amount: netAmount,
      paid_amount: 0,
      due_date: d.dueDate,
      status: netAmount === 0 ? 'Paid' : 'Pending',
      notes: d.notes || null,
      created_by: adminCtx.userId,
    });
    return sendJson(res, 201, { ok: true, invoice: inv });
  }

  if (req.method === 'POST' && action === 'generate-monthly') {
    const body = await readJsonBody(req);
    const billingMonth = body.billingMonth || new Date().toISOString().slice(0, 7);
    const dueDate = body.dueDate || `${billingMonth}-10`;
    const [students, courses, existingInvs] = await Promise.all([
      db.findAll('students', { status: 'active' }),
      db.findAll('courses'),
      db.findAll('invoices', { fee_type: 'monthly', billing_month: billingMonth }),
    ]);
    const cMap = Object.fromEntries(courses.map((c) => [c.id, c]));
    const alreadyHas = new Set(existingInvs.map((i) => i.student_id));
    let createdCount = 0;

    for (const s of students) {
      if (alreadyHas.has(s.id)) continue;
      const course = cMap[s.course_id];
      const base = s.custom_monthly_fee ?? course?.monthly_fee ?? 0;
      if (base <= 0) continue;
      const discount = Number(s.fee_discount || 0);
      const scholarship = Number(s.scholarship_amount || 0);
      const net = Math.max(0, base - discount - scholarship);
      const code = await db.nextCode('NQA-INV');
      await db.insert('invoices', {
        invoice_code: code,
        student_id: s.id,
        course_id: s.course_id,
        batch_id: s.batch_id,
        fee_type: 'monthly',
        billing_month: billingMonth,
        base_amount: base,
        discount_amount: discount,
        scholarship_amount: scholarship,
        net_amount: net,
        paid_amount: 0,
        due_date: dueDate,
        status: net === 0 ? 'Paid' : 'Pending',
        created_by: adminCtx.userId,
      });
      createdCount += 1;
    }

    return sendJson(res, 200, { ok: true, billingMonth, createdCount });
  }

  if (req.method === 'POST' && action === 'record-offline') {
    const body = await readJsonBody(req);
    const parsed = offlinePaymentSchema.safeParse(body);
    if (!parsed.success) return sendError(res, 400, parsed.error.issues[0]?.message || 'Invalid offline payment.');
    const d = parsed.data;
    const inv = await db.findOne('invoices', { id: d.invoiceId });
    if (!inv) return sendError(res, 404, 'Invoice not found.');
    const remaining = Math.max(0, Number(inv.net_amount) - Number(inv.paid_amount));
    if (d.amount > remaining) return sendError(res, 400, `Payment exceeds remaining balance (₹${remaining}).`);

    const receiptCode = await db.nextCode('NQA-RCP');
    const pay = await db.insert('payments', {
      receipt_code: receiptCode,
      invoice_id: inv.id,
      student_id: inv.student_id,
      amount: d.amount,
      currency: 'INR',
      payment_method: d.paymentMethod,
      status: 'verified',
      verified_by: adminCtx.userId,
      verified_at: new Date().toISOString(),
      metadata_json: d.reference ? { reference: d.reference } : {},
    });
    const updatedInv = await applyVerifiedPaymentToInvoice(db, pay);
    await writeAuditLog({
      actorUserId: adminCtx.userId,
      actorRole: adminCtx.role,
      action: 'offline_payment_recorded',
      entityType: 'payments',
      entityId: pay.id,
      details: { receiptCode, amount: d.amount },
      req,
    });
    return sendJson(res, 201, { ok: true, payment: pay, invoice: updatedInv });
  }

  if (req.method === 'POST' && action === 'send-reminder') {
    const body = await readJsonBody(req);
    const inv = await db.findOne('invoices', { id: body.invoiceId });
    if (!inv) return sendError(res, 404, 'Invoice not found.');
    const stu = await db.findOne('students', { id: inv.student_id });
    if (stu?.user_id) {
      await db.insert('notifications', {
        user_id: stu.user_id,
        title: `Fee Reminder: ${inv.invoice_code}`,
        message: `Balance of ₹${Math.max(0, Number(inv.net_amount) - Number(inv.paid_amount))} is due on ${inv.due_date}.`,
        category: 'Fee Reminder',
        is_read: false,
      });
    }
    if (stu?.email) {
      await sendAcademyEmail({
        to: stu.email,
        subject: `Noor e Quraan Academy — Fee Reminder (${inv.invoice_code})`,
        text: `Assalamu Alaikum ${stu.full_name},\n\nThis is a gentle reminder for invoice ${inv.invoice_code}. Due date: ${inv.due_date}.`,
      });
    }
    return sendJson(res, 200, { ok: true, message: 'Fee reminder dispatched.' });
  }

  if (req.method === 'PATCH' && action === 'verify-donation') {
    const body = await readJsonBody(req);
    const don = await db.findOne('donations', { id: body.id });
    if (!don) return sendError(res, 404, 'Donation not found.');
    const status = body.status === 'failed' ? 'failed' : 'verified';
    const receiptCode = status === 'verified' ? (don.receipt_code || (await db.nextCode('NQA-RCP'))) : don.receipt_code;
    const [updated] = await db.update('donations', { id: don.id }, {
      status,
      receipt_code: receiptCode,
      verified_by: adminCtx.userId,
      verified_at: new Date().toISOString(),
      notes: body.notes || don.notes,
    });
    await writeAuditLog({
      actorUserId: adminCtx.userId,
      actorRole: adminCtx.role,
      action: `donation_${status}`,
      entityType: 'donations',
      entityId: don.id,
      req,
    });
    return sendJson(res, 200, { ok: true, donation: updated });
  }

  if (req.method === 'PATCH' && action === 'refund') {
    const body = await readJsonBody(req);
    const pay = await db.findOne('payments', { id: body.paymentId });
    if (!pay) return sendError(res, 404, 'Payment not found.');
    const refundStatus = body.refundStatus === 'processed' ? 'processed' : 'requested';
    const nextPayStatus = refundStatus === 'processed' ? 'refunded' : pay.status;
    const [updated] = await db.update('payments', { id: pay.id }, {
      refund_status: refundStatus,
      status: nextPayStatus,
    });
    await applyVerifiedPaymentToInvoice(db, pay);
    return sendJson(res, 200, { ok: true, payment: updated });
  }

  return sendError(res, 400, 'Unknown payments action.');
});
