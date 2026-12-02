import { PASSWORD_RESET_MINUTES } from '@montra/shared';
import { emailHtml, type EmailMessage } from '../../lib/email';

/** The "forgot password" email: one button to choose a new password, in the reader's language. */

const copy = {
  en: {
    subject: 'Reset your Montra password',
    lead: (name: string) =>
      `Hi ${name}, someone asked to reset the password for your Montra account.`,
    detail:
      'Choose a new password with the button below. Signing in again is needed on every device afterwards.',
    button: 'Choose a new password',
    validity: (minutes: number) => `The link works once, for ${minutes} minutes.`,
    ignore: 'If you didn’t ask for this, ignore this email: your password stays as it is.',
  },
  bg: {
    subject: 'Нова парола за Montra',
    lead: (name: string) =>
      `Здравейте, ${name}! Получихме заявка за нова парола за профила ви в Montra.`,
    detail:
      'Изберете нова парола с бутона по-долу. След това ще трябва да влезете отново на всяко устройство.',
    button: 'Избери нова парола',
    validity: (minutes: number) => `Връзката важи веднъж, ${minutes} минути.`,
    ignore: 'Ако не сте поискали това, пренебрегнете имейла: паролата ви остава същата.',
  },
} as const;

export function passwordResetEmail({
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
  const validity = t.validity(PASSWORD_RESET_MINUTES);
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
