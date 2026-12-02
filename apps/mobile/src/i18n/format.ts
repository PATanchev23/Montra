import { useMemo } from 'react';
import { localeOf, useLanguage, useT } from './index';

/** Money, dates and days in the reader's language; amounts are integer cents. */
export function useFormat() {
  const language = useLanguage();
  const t = useT();
  return useMemo(() => {
    const locale = localeOf(language);
    // Only plain currency formatting: the phone's engine (Hermes) has no
    // formatToParts and may ignore newer options such as signDisplay, so the
    // sign is added here, as a true minus.
    const moneyFormats = new Map<string, Intl.NumberFormat>();
    const moneyFormat = (currency: string, decimals: 0 | 2) => {
      const key = `${currency}|${decimals}`;
      let f = moneyFormats.get(key);
      if (!f) {
        f = new Intl.NumberFormat(locale, {
          style: 'currency',
          currency,
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        });
        moneyFormats.set(key, f);
      }
      return f;
    };
    const money = (
      cents: number,
      currency: string,
      opts: { sign?: boolean; whole?: boolean } = {},
    ) => {
      const body = moneyFormat(currency, opts.whole ? 0 : 2).format(Math.abs(cents) / 100);
      if (cents < 0) return `−${body}`;
      return opts.sign && cents > 0 ? `+${body}` : body;
    };
    const asDate = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`);
    const dayMonth = new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
    const weekdayDayMonth = new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
    const fullDate = new Intl.DateTimeFormat(locale, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
    const dateTime = new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    const monthName = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' });
    const monthShort = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });

    return {
      /** €1,240.56 / 1 240,56 €; with sign: +€1,240.56 / −€86.40. */
      money,
      /**
       * The amount split so the cents can be set smaller: €18,420 | .65, or
       * 18 420 | ,65 € in Bulgarian, where the currency follows the cents.
       */
      moneyParts: (cents: number, currency: string) => {
        const text = money(cents, currency);
        const m = /^(.*\d)([.,]\d{2})(\D*)$/.exec(text);
        return m ? { main: m[1]!, decimals: `${m[2]}${m[3]}` } : { main: text, decimals: '' };
      },
      dayMonth: (iso: string) => dayMonth.format(asDate(iso)),
      weekdayDayMonth: (iso: string) => weekdayDayMonth.format(asDate(iso)),
      fullDate: (iso: string) => fullDate.format(asDate(iso)),
      dateTime: (iso: string) => dateTime.format(new Date(iso)),
      month: (yyyyMm: string) => monthName.format(asDate(`${yyyyMm}-15`)),
      monthShort: (yyyyMm: string) => monthShort.format(asDate(`${yyyyMm}-15`)),
      /** "Today", "Yesterday" or the weekday and date, for a day-grouped list. */
      dayHeading: (iso: string, today: string) => {
        if (iso === today) return t.common.today;
        const y = new Date(asDate(today).getTime() - 86_400_000).toISOString().slice(0, 10);
        if (iso === y) return t.common.yesterday;
        return weekdayDayMonth.format(asDate(iso));
      },
    };
  }, [language, t]);
}
