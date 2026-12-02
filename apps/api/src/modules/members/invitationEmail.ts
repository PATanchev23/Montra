import { INVITATION_DAYS, type InvitableRole } from '@montra/shared';
import { escapeHtml, type EmailMessage } from '../../lib/email';

/*
 * The email that carries an invitation link: who invites, to which business,
 * as what, and the one button to accept. In the inviter's language.
 */

type Language = 'en' | 'bg';

const copy = {
  en: {
    roles: { ACCOUNTANT: 'accountant', VIEWER: 'viewer' },
    subject: (who: string, business: string) => `${who} invited you to ${business} on Montra`,
    lead: (who: string, business: string, role: string) =>
      `${who} invited you to ${business} on Montra as ${role}.`,
    roleHint: {
      ACCOUNTANT:
        'As accountant you keep the books: transactions, imports, budgets and the bank balance.',
      VIEWER: 'As viewer you can see everything in the business, without changing it.',
    },
    button: 'Accept the invitation',
    validity: (email: string, days: number) =>
      `The link works for ${days} days, and only for ${email}: sign in or create an account with that email to accept.`,
    ignore: 'If you weren’t expecting this, you can ignore this email.',
  },
  bg: {
    roles: { ACCOUNTANT: 'счетоводител', VIEWER: 'наблюдател' },
    subject: (who: string, business: string) => `${who} ви покани в ${business} в Montra`,
    lead: (who: string, business: string, role: string) =>
      `${who} ви покани в ${business} в Montra като ${role}.`,
    roleHint: {
      ACCOUNTANT:
        'Като счетоводител водите книгите: транзакции, импорти, бюджети и банковото салдо.',
      VIEWER: 'Като наблюдател виждате всичко в бизнеса, без да го променяте.',
    },
    button: 'Приеми поканата',
    validity: (email: string, days: number) =>
      `Връзката важи ${days} дни и само за ${email}: влезте или създайте профил с този имейл, за да приемете.`,
    ignore: 'Ако не очаквате тази покана, можете да пренебрегнете имейла.',
  },
} as const;

export function invitationEmail({
  to,
  inviter,
  businessName,
  role,
  link,
  language,
}: {
  to: string;
  inviter: string;
  businessName: string;
  role: InvitableRole;
  link: string;
  language: Language;
}): EmailMessage {
  const t = copy[language];
  const lead = t.lead(inviter, businessName, t.roles[role]);
  const validity = t.validity(to, INVITATION_DAYS);
  const h = escapeHtml;
  const html = `<!doctype html>
<html lang="${language}">
<body style="margin:0;padding:32px 16px;background:#f4f6f7;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#171717">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px">
    <p style="margin:0 0 24px;font-size:15px;font-weight:600">Montra</p>
    <p style="margin:0 0 12px;font-size:17px;line-height:1.45">${h(lead)}</p>
    <p style="margin:0 0 24px;font-size:14px;line-height:1.5;color:#525252">${h(t.roleHint[role])}</p>
    <a href="${h(link)}" style="display:inline-block;background:#171717;color:#ffffff;text-decoration:none;font-size:14px;font-weight:500;padding:11px 18px;border-radius:8px">${h(t.button)}</a>
    <p style="margin:24px 0 0;font-size:13px;line-height:1.5;color:#737373">${h(validity)}</p>
    <p style="margin:12px 0 0;font-size:12px;line-height:1.5;color:#a3a3a3;word-break:break-all">${h(link)}</p>
    <p style="margin:12px 0 0;font-size:12px;line-height:1.5;color:#a3a3a3">${h(t.ignore)}</p>
  </div>
</body>
</html>`;
  const text = [
    lead,
    '',
    t.roleHint[role],
    '',
    `${t.button}: ${link}`,
    '',
    validity,
    t.ignore,
  ].join('\n');
  return { to, subject: t.subject(inviter, businessName), html, text };
}
