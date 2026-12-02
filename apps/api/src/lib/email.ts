import { Resend } from 'resend';

/** One email, with an HTML body and a plain-text one for clients that show no HTML. */
export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Sending again with the same key within 24 hours does not send a second email. */
  idempotencyKey?: string;
}

/**
 * Sends one email; rejects when it could not be handed over. The app makes
 * it from RESEND_API_KEY; tests pass a fake that records what was sent.
 */
export type Mailer = (message: EmailMessage) => Promise<void>;

/** Email through Resend, from a verified domain's address (EMAIL_FROM). */
export function resendMailer(apiKey: string, from: string): Mailer {
  const resend = new Resend(apiKey);
  return async ({ to, subject, html, text, idempotencyKey }) => {
    const { error } = await resend.emails.send(
      { from, to, subject, html, text },
      idempotencyKey ? { idempotencyKey } : undefined,
    );
    if (error) throw new Error(`Email not sent: ${error.name}: ${error.message}`);
  };
}

/** Text for HTML: what a name or business name may contain is shown, never run. */
export const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
