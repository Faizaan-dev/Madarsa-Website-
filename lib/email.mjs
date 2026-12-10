import { getConfig } from './config.mjs';

const emailOutboxLog = [];

export async function sendAcademyEmail({ to, subject, html, text }) {
  const cfg = getConfig();
  if (!to) return { sent: false, mode: cfg.appMode, reason: 'No recipient provided' };

  if (cfg.appMode !== 'production' || !cfg.hasRealResend) {
    const entry = {
      id: `demo-mail-${Date.now()}`,
      to,
      subject,
      mode: cfg.appMode,
      reason: cfg.appMode !== 'production' ? 'Suppressed in demo mode' : 'RESEND_API_KEY not configured',
      createdAt: new Date().toISOString(),
    };
    emailOutboxLog.unshift(entry);
    if (emailOutboxLog.length > 50) emailOutboxLog.pop();
    return { sent: false, simulated: true, entry };
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: cfg.emailFrom,
      to: Array.isArray(to) ? to : [to],
      subject,
      html,
      text,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Resend API error (${res.status}): ${errText}`);
  }
  const data = await res.json();
  return { sent: true, id: data.id };
}

export function getSimulatedEmailOutbox() {
  return emailOutboxLog.slice();
}
