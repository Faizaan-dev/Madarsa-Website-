import crypto from 'node:crypto';
import Razorpay from 'razorpay';
import { getConfig } from './config.mjs';

export function getRazorpayClient() {
  const cfg = getConfig();
  if (!cfg.hasRealRazorpay) return null;
  return new Razorpay({
    key_id: cfg.razorpayKeyId,
    key_secret: cfg.razorpayKeySecret,
  });
}

export async function createPaymentOrder({ amountInr, receiptCode, notes = {} }) {
  const cfg = getConfig();
  const amountPaise = Math.round(Number(amountInr) * 100);
  if (!Number.isFinite(amountPaise) || amountPaise < 100) {
    throw new Error('Payment amount must be at least ₹1.00');
  }

  const client = getRazorpayClient();
  if (client && cfg.hasRealRazorpay) {
    const order = await client.orders.create({
      amount: amountPaise,
      currency: 'INR',
      receipt: receiptCode,
      notes,
    });
    return {
      mode: cfg.paymentMode,
      provider: 'razorpay',
      keyId: cfg.razorpayKeyId,
      orderId: order.id,
      amountPaise: order.amount,
      amountInr: order.amount / 100,
      currency: order.currency,
      isSimulatedTestOrder: false,
    };
  }

  // Safe clearly labelled Test Mode order when merchant keys are not yet configured
  const orderId = `order_test_${crypto.randomBytes(8).toString('hex')}`;
  return {
    mode: 'test',
    provider: 'razorpay_test_simulator',
    keyId: 'rzp_test_demo_placeholder',
    orderId,
    amountPaise,
    amountInr: amountPaise / 100,
    currency: 'INR',
    isSimulatedTestOrder: true,
  };
}

export function signTestGatewayPayment(orderId, paymentId) {
  const cfg = getConfig();
  const secret = cfg.hasRealRazorpay ? cfg.razorpayKeySecret : cfg.sessionSecret;
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

export function verifyGatewaySignature({ orderId, paymentId, signature, isSimulatedTestOrder = false }) {
  const cfg = getConfig();
  if (!orderId || !paymentId || !signature) return false;
  const secret = !isSimulatedTestOrder && cfg.hasRealRazorpay ? cfg.razorpayKeySecret : cfg.sessionSecret;
  const expected = crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function verifyRazorpayWebhookSignature(rawBody, signatureHeader) {
  const cfg = getConfig();
  if (!cfg.razorpayWebhookSecret || !signatureHeader) return false;
  const expected = crypto.createHmac('sha256', cfg.razorpayWebhookSecret).update(rawBody).digest('hex');
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
