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

/**
 * Montra's plain email: a lead line, a detail line, one button and small print.
 * Every argument is text (escaped here), never markup.
 */
export function emailHtml({
  language,
  lead,
  detail,
  button,
  notes,
}: {
  language: string;
  lead: string;
  detail: string;
  button: { label: string; href: string };
  notes: string[];
}): string {
  const h = escapeHtml;
  const note = (text: string, extra = '') =>
    `<p style="margin:12px 0 0;font-size:12px;line-height:1.5;color:#a3a3a3${extra}">${h(text)}</p>`;
  const [first, ...rest] = notes;
  return `<!doctype html>
<html lang="${h(language)}">
<body style="margin:0;padding:32px 16px;background:#f4f6f7;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#171717">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px">
    <p style="margin:0 0 24px;font-size:15px;font-weight:600">Montra</p>
    <p style="margin:0 0 12px;font-size:17px;line-height:1.45">${h(lead)}</p>
    <p style="margin:0 0 24px;font-size:14px;line-height:1.5;color:#525252">${h(detail)}</p>
    <a href="${h(button.href)}" style="display:inline-block;background:#171717;color:#ffffff;text-decoration:none;font-size:14px;font-weight:500;padding:11px 18px;border-radius:8px">${h(button.label)}</a>
    ${first ? `<p style="margin:24px 0 0;font-size:13px;line-height:1.5;color:#737373">${h(first)}</p>` : ''}
    ${note(button.href, ';word-break:break-all')}
    ${rest.map((n) => note(n)).join('\n    ')}
  </div>
</body>
</html>`;
}
