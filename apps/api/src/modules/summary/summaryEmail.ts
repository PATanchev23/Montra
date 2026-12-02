import { escapeHtml, type EmailMessage } from '../../lib/email';

/** One business in Monday's email. Amounts in cents, dates as YYYY-MM-DD. */
export interface BusinessWeek {
  name: string;
  currency: string;
  week: { from: string; to: string; inCents: number; outCents: number };
  balanceCents: number;
  hasTransactions: boolean;
  upcoming: {
    date: string;
    description: string;
    type: 'INCOME' | 'EXPENSE';
    amountCents: number;
  }[];
  lowBalance: { cents: number; date: string } | null;
  /** The category most over its limit this month, if any. */
  overBudget: string | null;
}

type Language = 'en' | 'bg';

const copy = {
  en: {
    locale: 'en-GB',
    subject: (names: string[]) =>
      names.length === 1
        ? `Your week in Montra: ${names[0]}`
        : `Your week in Montra: ${names.length} businesses`,
    hello: (name: string) => `Good morning, ${name}. Here is last week, and what’s coming up.`,
    lastWeek: (from: string, to: string) => `Last week (${from} – ${to})`,
    moneyIn: 'Money in',
    moneyOut: 'Money out',
    balance: 'Balance today',
    comingUp: 'Due in the next 7 days',
    nothingDue: 'Nothing scheduled.',
    noTransactions: 'No transactions yet: add some or import a bank statement to see your week.',
    lowBalance: (amount: string, date: string) => `Balance falls to ${amount} on ${date}`,
    overBudget: (category: string) => `${category} is over its budget this month`,
    open: 'Open Montra',
    why: 'You get this because Weekly summary is on in Settings → Notifications.',
    turnOff: 'Turn it off',
  },
  bg: {
    locale: 'bg-BG',
    subject: (names: string[]) =>
      names.length === 1
        ? `Вашата седмица в Montra: ${names[0]}`
        : `Вашата седмица в Montra: ${names.length} бизнеса`,
    hello: (name: string) => `Добро утро, ${name}! Ето миналата седмица и какво предстои.`,
    lastWeek: (from: string, to: string) => `Миналата седмица (${from} – ${to})`,
    moneyIn: 'Приходи',
    moneyOut: 'Разходи',
    balance: 'Салдо днес',
    comingUp: 'Предстои в следващите 7 дни',
    nothingDue: 'Нищо не е насрочено.',
    noTransactions:
      'Още няма транзакции: добавете или импортирайте банково извлечение, за да видите седмицата си.',
    lowBalance: (amount: string, date: string) => `Салдото пада до ${amount} на ${date}`,
    overBudget: (category: string) => `${category} е над бюджета си този месец`,
    open: 'Отвори Montra',
    why: 'Получавате това, защото седмичното обобщение е включено в Настройки → Известия.',
    turnOff: 'Изключи го',
  },
} as const;

export function weeklySummaryEmail({
  to,
  name,
  businesses,
  link,
  settingsLink,
  language,
}: {
  to: string;
  name: string;
  businesses: BusinessWeek[];
  link: string;
  settingsLink: string;
  language: Language;
}): EmailMessage {
  const t = copy[language];
  const h = escapeHtml;
  const money = (cents: number, currency: string, sign = false) =>
    new Intl.NumberFormat(t.locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
      ...(sign && { signDisplay: 'exceptZero' as const }),
    }).format(cents / 100);
  const day = (iso: string) =>
    new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
      new Date(`${iso}T00:00:00Z`),
    );

  const sections = businesses.map((b) => {
    const lines: string[] = [];
    const html: string[] = [];
    const row = (label: string, value: string, color = '#171717') =>
      `<tr><td style="padding:4px 0;font-size:14px;color:#525252">${h(label)}</td><td style="padding:4px 0;font-size:14px;text-align:right;font-weight:500;color:${color}">${h(value)}</td></tr>`;

    lines.push(b.name.toUpperCase());
    html.push(
      `<h2 style="margin:28px 0 8px;font-size:15px;font-weight:600;color:#171717">${h(b.name)}</h2>`,
    );
    if (!b.hasTransactions) {
      lines.push(t.noTransactions);
      html.push(
        `<p style="margin:0;font-size:14px;line-height:1.5;color:#525252">${h(t.noTransactions)}</p>`,
      );
      return { text: lines.join('\n'), html: html.join('') };
    }
    const period = t.lastWeek(day(b.week.from), day(b.week.to));
    const moneyIn = money(b.week.inCents, b.currency);
    const moneyOut = money(b.week.outCents, b.currency);
    const balance = money(b.balanceCents, b.currency);
    lines.push(
      period,
      `${t.moneyIn}: ${moneyIn}`,
      `${t.moneyOut}: ${moneyOut}`,
      `${t.balance}: ${balance}`,
    );
    html.push(
      `<p style="margin:0 0 4px;font-size:12px;color:#737373">${h(period)}</p>`,
      `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${row(t.moneyIn, moneyIn, '#15803d')}${row(t.moneyOut, moneyOut)}${row(t.balance, balance)}</table>`,
    );

    const alerts = [
      b.lowBalance && t.lowBalance(money(b.lowBalance.cents, b.currency), day(b.lowBalance.date)),
      b.overBudget && t.overBudget(b.overBudget),
    ].filter((a): a is string => Boolean(a));
    for (const alert of alerts) {
      lines.push(`! ${alert}`);
      html.push(
        `<p style="margin:8px 0 0;padding:8px 10px;border-radius:6px;background:#fef2f2;font-size:13px;color:#b91c1c">${h(alert)}</p>`,
      );
    }

    lines.push(t.comingUp);
    html.push(`<p style="margin:16px 0 4px;font-size:12px;color:#737373">${h(t.comingUp)}</p>`);
    if (b.upcoming.length === 0) {
      lines.push(`  ${t.nothingDue}`);
      html.push(`<p style="margin:0;font-size:14px;color:#525252">${h(t.nothingDue)}</p>`);
    } else {
      const items = b.upcoming.map((u) => {
        const amount = money(
          u.type === 'EXPENSE' ? -u.amountCents : u.amountCents,
          b.currency,
          true,
        );
        lines.push(`  ${day(u.date)}  ${u.description}  ${amount}`);
        return row(`${day(u.date)} · ${u.description}`, amount);
      });
      html.push(
        `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${items.join('')}</table>`,
      );
    }
    return { text: lines.join('\n'), html: html.join('') };
  });

  const hello = t.hello(name);
  const html = `<!doctype html>
<html lang="${language}">
<body style="margin:0;padding:32px 16px;background:#f4f6f7;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#171717">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px">
    <p style="margin:0 0 24px;font-size:15px;font-weight:600">Montra</p>
    <p style="margin:0;font-size:16px;line-height:1.45">${h(hello)}</p>
    ${sections.map((s) => s.html).join('\n    ')}
    <a href="${h(link)}" style="display:inline-block;margin-top:28px;background:#171717;color:#ffffff;text-decoration:none;font-size:14px;font-weight:500;padding:11px 18px;border-radius:8px">${h(t.open)}</a>
    <p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#a3a3a3">${h(t.why)} <a href="${h(settingsLink)}" style="color:#737373">${h(t.turnOff)}</a></p>
  </div>
</body>
</html>`;
  const text = [
    hello,
    '',
    ...sections.map((s) => `${s.text}\n`),
    `${t.open}: ${link}`,
    '',
    `${t.why} ${t.turnOff}: ${settingsLink}`,
  ].join('\n');

  return { to, subject: copy[language].subject(businesses.map((b) => b.name)), html, text };
}
