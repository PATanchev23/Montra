import { EMAIL_VERIFICATION_HOURS } from '@montra/shared';
import { emailHtml, type EmailMessage } from '../../lib/email';

/** The "confirm your email" message: one button that proves the inbox is the reader's. */

const copy = {
  en: {
    subject: 'Confirm your email for Montra',
    lead: (name: string) => `Hi ${name}, please confirm that this is your email address.`,
    detail:
      'Confirming lets firms invite you by email, and makes sure password resets and summaries reach you.',
    button: 'Confirm my email',
    validity: (hours: number) => `The link works once, for ${hours} hours.`,
    ignore: 'If you didn’t create a Montra account, ignore this email.',
  },
  bg: {
    subject: 'Потвърдете имейла си за Montra',
    lead: (name: string) => `Здравейте, ${name}! Моля, потвърдете, че това е вашият имейл адрес.`,
    detail:
      'Потвърждаването позволява фирмите да ви канят по имейл и гарантира, че връзките за нова парола и обобщенията стигат до вас.',
    button: 'Потвърди имейла',
    validity: (hours: number) => `Връзката важи веднъж, ${hours} часа.`,
    ignore: 'Ако не сте създавали профил в Montra, пренебрегнете имейла.',
  },
} as const;

export function verificationEmail({
  to,
  name,
  link,
  language,
}: {
  to: string;
  name: string;
  link: string;
  language: 'en' | 'bg';
}): EmailMessage {
  const t = copy[language];
  const lead = t.lead(name);
  const validity = t.validity(EMAIL_VERIFICATION_HOURS);
  return {
    to,
    subject: t.subject,
    html: emailHtml({
      language,
      lead,
      detail: t.detail,
      button: { label: t.button, href: link },
      notes: [validity, t.ignore],
    }),
    text: [lead, '', t.detail, '', `${t.button}: ${link}`, '', validity, t.ignore].join('\n'),
  };
}
