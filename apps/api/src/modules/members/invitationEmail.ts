import { INVITATION_DAYS, type InvitableRole } from '@montra/shared';
import { emailHtml, type EmailMessage } from '../../lib/email';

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
  const html = emailHtml({
    language,
    lead,
    detail: t.roleHint[role],
    button: { label: t.button, href: link },
    notes: [validity, t.ignore],
  });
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
