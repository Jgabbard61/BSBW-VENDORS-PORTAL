import { Resend } from 'resend';
import { prisma } from './db';

// Lazy: the Resend SDK throws at construction time if the key is missing, which
// would crash this module just from being imported (e.g. during Next.js's build-time
// page-data collection) if RESEND_API_KEY isn't set yet.
let resendClient: Resend | null = null;
function getResend(): Resend {
  if (!resendClient) resendClient = new Resend(process.env.RESEND_API_KEY);
  return resendClient;
}

// Admin address that receives delivery-failure alerts.
const ADMIN_ALERT_EMAIL = 'Jake@bsbwinc.com';
const FROM_ADDRESS = 'BSBW Inc <noreply@bsbwinc.com>';

export type EmailMeta = {
  /** e.g. 'application-approved', 'io-documents', 'verification-code' */
  emailType?: string;
  vendorId?: string;
  relatedId?: string;
  /** When true, do NOT log a failure row or fire an admin alert. Used by the
   *  admin-alert email itself (to prevent recursion) and by resend attempts. */
  skipFailureLog?: boolean;
};

type SendResult = { success: boolean; disabled?: boolean; throttled?: boolean; message?: string; error?: string; raw?: any; results?: SendResult[] };

export async function sendNotificationEmail(params: {
  notificationId: string;
  subject: string;
  body: string;
  recipientEmail: string;
  replyTo?: string;
  meta?: EmailMeta;
}): Promise<SendResult> {
  // A vendor record can carry more than one contact address (e.g.
  // "a@x.com,b@x.com") — the mail API only accepts a single recipient per
  // call, so fan out and send to each individually rather than passing the
  // joined string straight through (that silently reached no one).
  const recipients = params.recipientEmail.split(',').map((r) => r.trim()).filter(Boolean);
  if (recipients.length > 1) {
    const results = await Promise.all(recipients.map((r) => sendNotificationEmail({ ...params, recipientEmail: r })));
    const allSent = results.every((r) => r.success);
    return { success: allSent, results };
  }

  try {
    const { data, error } = await getResend().emails.send({
      from: FROM_ADDRESS,
      to: params.recipientEmail,
      subject: params.subject,
      html: params.body,
      replyTo: params.replyTo,
    });

    if (error) {
      console.error('Email API error (not sent):', JSON.stringify(error));
      const throttled = error.name === 'rate_limit_exceeded';
      await recordEmailFailure(params, error.message || 'Email was not sent', throttled);
      return { success: false, throttled, message: error.message || 'Email was not sent', raw: error };
    }

    return { success: true, message: data?.id, raw: data };
  } catch (error: any) {
    console.error('Email send error:', error?.message ?? error);
    await recordEmailFailure(params, error?.message ?? 'Unknown error', false);
    return { success: false, error: error?.message ?? 'Unknown error' };
  }
}

/**
 * Best-effort fallback when an email fails to send:
 *   1. Persist a row in email_failure_log (survives even if the email channel is
 *      completely down) so the admin can see and resend it from the admin panel.
 *   2. Fire a best-effort admin alert email (guarded against recursion).
 * Never throws — failures here must not break the calling flow.
 */
async function recordEmailFailure(
  params: { notificationId: string; subject: string; body: string; recipientEmail: string; meta?: EmailMeta },
  errorMessage: string,
  throttled: boolean,
) {
  // The admin-alert email itself, and resend attempts, opt out of logging to
  // avoid infinite recursion / duplicate rows.
  if (params.meta?.skipFailureLog) return;

  try {
    await prisma.email_failure_log.create({
      data: {
        recipient: params.recipientEmail ?? '',
        subject: params.subject ?? '',
        body: params.body ?? '',
        notification: params.notificationId ?? null,
        email_type: params.meta?.emailType ?? null,
        vendor_id: params.meta?.vendorId ?? null,
        related_id: params.meta?.relatedId ?? null,
        error_message: errorMessage,
        throttled,
      },
    });
  } catch (logErr: any) {
    console.error('[email] failed to write email_failure_log:', logErr?.message ?? logErr);
  }

  // Best-effort admin alert. This may itself fail if the email service is fully
  // down (e.g. out of compute points) — that's fine, the DB log is the durable
  // fallback. skipFailureLog prevents this alert from recursing.
  try {
    const alertContent = `
      <p style="color: #374151;">Heads up — a vendor-facing email <strong>failed to send</strong> from the BSBW vendor portal.</p>
      <div style="background: #fef2f2; padding: 16px; border-radius: 8px; margin: 16px 0; border: 1px solid #fecaca;">
        <p style="margin: 6px 0; color: #991b1b;"><strong>Type:</strong> ${params.meta?.emailType ?? 'vendor email'}</p>
        <p style="margin: 6px 0; color: #991b1b;"><strong>Intended recipient:</strong> ${params.recipientEmail ?? 'unknown'}</p>
        <p style="margin: 6px 0; color: #991b1b;"><strong>Subject:</strong> ${params.subject ?? ''}</p>
        <p style="margin: 6px 0; color: #991b1b;"><strong>Reason:</strong> ${errorMessage}${throttled ? ' (email service throttled / out of compute points)' : ''}</p>
      </div>
      <p style="color: #374151;">This email has been saved to the <strong>Failed Emails</strong> panel in your admin dashboard. Once the issue is resolved you can resend it with one click.</p>
    `;
    await sendNotificationEmail({
      notificationId: process.env.NOTIF_ID_EMAIL_DELIVERY_FAILURE_ALERT ?? '',
      subject: `⚠️ Email delivery failed — ${params.meta?.emailType ?? 'vendor email'}`,
      body: emailTemplate('Email Delivery Failed', alertContent),
      recipientEmail: ADMIN_ALERT_EMAIL,
      meta: { skipFailureLog: true },
    });
  } catch (alertErr: any) {
    console.error('[email] failed to send admin failure alert:', alertErr?.message ?? alertErr);
  }
}

export function emailTemplate(title: string, content: string) {
  return `
    <div style="font-family: 'Helvetica Neue', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff;">
      <div style="background: linear-gradient(135deg, #7c3aed, #9333ea); padding: 24px 32px; border-radius: 8px 8px 0 0;">
        <h1 style="color: #ffffff; margin: 0; font-size: 20px; font-weight: 600;">BSBW Inc</h1>
        <p style="color: #e9d5ff; margin: 4px 0 0 0; font-size: 13px;">Vendor Portal</p>
      </div>
      <div style="padding: 32px; border: 1px solid #f3e8ff; border-top: none; border-radius: 0 0 8px 8px;">
        <h2 style="color: #1f2937; font-size: 18px; margin: 0 0 16px 0;">${title}</h2>
        ${content}
        <hr style="border: none; border-top: 1px solid #f3e8ff; margin: 24px 0;" />
        <p style="color: #9ca3af; font-size: 12px; margin: 0;">This is an automated message from BSBW Inc Vendor Portal. Please do not reply directly to this email.</p>
      </div>
    </div>
  `;
}
