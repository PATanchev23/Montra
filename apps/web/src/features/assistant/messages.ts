import { defineMessages } from '../../i18n';

/** Ask Montra: the assistant panel opened from the top bar. */
export const assistantMessages = defineMessages(
  {
    name: 'Ask Montra',
    open: 'Ask Montra',
    close: 'Close Ask Montra',
    newConversation: 'New conversation',
    status: {
      idle: (business: string, page: string) => `${business} · ${page}`,
      listening: 'Listening',
      answering: 'Answering',
      offline: 'Can’t reach your figures',
    },
    welcome: {
      title: (greeting: string, name: string) => (name ? `${greeting}, ${name}.` : `${greeting}.`),
      lead: 'Ask about your cash in plain words. I read your own ledger and answer with the figures.',
      noticedLabel: 'Something I noticed',
      noticedLow: (date: string, amount: string) =>
        `Your balance is projected to be at its lowest on ${date}, at ${amount}.`,
      noticedBelow: (date: string, amount: string, threshold: string) =>
        `On ${date} your balance is projected to drop to ${amount}, below your ${threshold} warning level.`,
      noticedDue: (count: number, amount: string) =>
        count === 1
          ? `One payment of ${amount} is expected in the next 30 days.`
          : `${count} payments totalling ${amount} are expected in the next 30 days.`,
      tellMore: 'Tell me more',
      suggestions: 'Try asking',
    },
    questions: {
      lowest: 'When will cash be tightest?',
      due: 'What’s due in the next 30 days?',
      month: 'How did last month go?',
      budget: 'Am I on budget this month?',
    },
    steps: {
      reading: (n: number) => (n === 1 ? 'Reading 1 transaction' : `Reading ${n} transactions`),
      projecting: 'Projecting the next 90 days',
      repeating: 'Finding payments that repeat',
      nextDays: 'Checking the next 30 days',
      adding: (month: string) => `Adding up ${month}`,
      comparing: (month: string) => `Comparing it with ${month}`,
      spending: 'Reading this month’s spending',
      limits: 'Checking it against your limits',
      matching: 'Looking for what I can answer',
    },
    answers: {
      lowest: {
        above: (date: string, amount: string, threshold: string) =>
          `Your balance is lowest on ${date}, at ${amount}. That stays above your ${threshold} warning level.`,
        below: (date: string, amount: string, threshold: string) =>
          `Your balance is lowest on ${date}, at ${amount}. That is below your ${threshold} warning level, so it’s worth planning for now.`,
        noThreshold: (date: string, amount: string) =>
          `Your balance is lowest on ${date}, at ${amount}. You haven’t set a warning level yet; you can add one on Cash flow.`,
        then: (amount: string) => `In 90 days it’s projected at ${amount}.`,
        today: 'Today',
        lowest: 'Lowest',
        in90: 'In 90 days',
        chart: 'Projected balance, every two weeks',
        action: 'Open Cash flow',
      },
      due: {
        summary: (count: number, out: string) =>
          count === 1
            ? `One payment of ${out} is expected in the next 30 days.`
            : `${count} payments totalling ${out} are expected in the next 30 days.`,
        nothingOut: 'No payments are expected to go out in the next 30 days.',
        incoming: (amount: string) => `${amount} is expected to come in over the same time.`,
        largest: (description: string, date: string) => `The largest is ${description} on ${date}.`,
        none: 'Nothing that repeats is expected in the next 30 days. Payments show up here once they recur monthly in your ledger.',
        more: (n: number) => (n === 1 ? '1 more on Cash flow' : `${n} more on Cash flow`),
        scheduled: 'Scheduled',
        estimated: 'Estimated',
        action: 'See upcoming payments',
      },
      month: {
        kept: (month: string, income: string, expense: string, net: string) =>
          `In ${month} you brought in ${income} and spent ${expense}, so you kept ${net}.`,
        over: (month: string, income: string, expense: string, net: string) =>
          `In ${month} you brought in ${income} and spent ${expense}: ${net} more went out than came in.`,
        better: (month: string, amount: string) => `That’s ${amount} better than ${month}.`,
        worse: (month: string, amount: string) => `That’s ${amount} weaker than ${month}.`,
        same: (month: string) => `That’s level with ${month}.`,
        none: 'There isn’t a full month in your ledger yet. Once one closes, I can sum it up.',
        income: 'Money in',
        expenses: 'Money out',
        net: 'Kept',
        overNet: 'Over',
        chart: 'Money in and out, last six months',
        action: 'Open Cash flow',
      },
      budget: {
        summary: (spent: string, limit: string, days: number) =>
          days === 1
            ? `You’ve spent ${spent} of the ${limit} budgeted this month, with 1 day to go.`
            : `You’ve spent ${spent} of the ${limit} budgeted this month, with ${days} days to go.`,
        allWithin: 'Every category is within its limit.',
        over: (category: string, amount: string) => `${category} is over its limit by ${amount}.`,
        overMany: (n: number) => `${n} categories are over their limits.`,
        none: 'You haven’t set any budgets yet. Montra can suggest limits from your history on the Budgets page.',
        of: (spent: string, limit: string) => `${spent} of ${limit}`,
        action: 'Open Budgets',
      },
      empty:
        'There are no transactions in this business yet, so there’s nothing for me to read. Import your history or add a transaction, and ask again.',
      emptyAction: 'Go to Transactions',
      fallback:
        'I can’t answer that one yet. While I’m in preview, I answer a few questions from your ledger:',
      failed: 'I couldn’t reach your figures just now.',
      retry: 'Try again',
      source: (date: string) => `From your ledger · ${date}`,
    },
    composer: {
      label: 'Ask a question',
      placeholder: 'Ask about your cash…',
      send: 'Send',
      stop: 'Stop answering',
      note: 'Preview: answers come from your own ledger.',
    },
    stopped: 'Stopped.',
    you: 'You',
  },
  {
    name: 'Попитай Montra',
    open: 'Попитай Montra',
    close: 'Затвори „Попитай Montra“',
    newConversation: 'Нов разговор',
    status: {
      idle: (business: string, page: string) => `${business} · ${page}`,
      listening: 'Слушам',
      answering: 'Отговарям',
      offline: 'Не мога да достигна данните ви',
    },
    welcome: {
      title: (greeting: string, name: string) => (name ? `${greeting}, ${name}.` : `${greeting}.`),
      lead: 'Питайте за парите си с прости думи. Чета вашите собствени записи и отговарям с цифрите.',
      noticedLabel: 'Нещо, което забелязах',
      noticedLow: (date: string, amount: string) =>
        `Балансът ви се очаква да е най-нисък на ${date} – ${amount}.`,
      noticedBelow: (date: string, amount: string, threshold: string) =>
        `На ${date} балансът ви се очаква да падне до ${amount}, под нивото за предупреждение от ${threshold}.`,
      noticedDue: (count: number, amount: string) =>
        count === 1
          ? `През следващите 30 дни се очаква едно плащане от ${amount}.`
          : `През следващите 30 дни се очакват ${count} плащания на обща стойност ${amount}.`,
      tellMore: 'Разкажи ми повече',
      suggestions: 'Опитайте да попитате',
    },
    questions: {
      lowest: 'Кога парите ще са най-малко?',
      due: 'Какво предстои да се плати през следващите 30 дни?',
      month: 'Как мина миналият месец?',
      budget: 'В рамките на бюджета ли съм този месец?',
    },
    steps: {
      reading: (n: number) => (n === 1 ? 'Чета 1 запис' : `Чета ${n} записа`),
      projecting: 'Прогнозирам следващите 90 дни',
      repeating: 'Търся повтарящи се плащания',
      nextDays: 'Проверявам следващите 30 дни',
      adding: (month: string) => `Събирам ${month}`,
      comparing: (month: string) => `Сравнявам с ${month}`,
      spending: 'Чета разходите за този месец',
      limits: 'Сравнявам ги с лимитите ви',
      matching: 'Търся на какво мога да отговоря',
    },
    answers: {
      lowest: {
        above: (date: string, amount: string, threshold: string) =>
          `Балансът ви е най-нисък на ${date} – ${amount}. Това остава над нивото за предупреждение от ${threshold}.`,
        below: (date: string, amount: string, threshold: string) =>
          `Балансът ви е най-нисък на ${date} – ${amount}. Това е под нивото за предупреждение от ${threshold}, затова си струва да планирате отсега.`,
        noThreshold: (date: string, amount: string) =>
          `Балансът ви е най-нисък на ${date} – ${amount}. Още не сте задали ниво за предупреждение; можете да добавите такова в „Паричен поток“.`,
        then: (amount: string) => `След 90 дни се очаква да е ${amount}.`,
        today: 'Днес',
        lowest: 'Най-нисък',
        in90: 'След 90 дни',
        chart: 'Прогнозен баланс през две седмици',
        action: 'Отвори „Паричен поток“',
      },
      due: {
        summary: (count: number, out: string) =>
          count === 1
            ? `През следващите 30 дни се очаква едно плащане от ${out}.`
            : `През следващите 30 дни се очакват ${count} плащания на обща стойност ${out}.`,
        nothingOut: 'През следващите 30 дни не се очакват плащания.',
        incoming: (amount: string) => `За същия период се очаква да влязат ${amount}.`,
        largest: (description: string, date: string) => `Най-голямото е ${description} на ${date}.`,
        none: 'През следващите 30 дни не се очаква нищо повтарящо се. Плащанията се появяват тук, щом се повтарят всеки месец в записите ви.',
        more: (n: number) => (n === 1 ? 'Още 1 в „Паричен поток“' : `Още ${n} в „Паричен поток“`),
        scheduled: 'Насрочено',
        estimated: 'Приблизително',
        action: 'Виж предстоящите плащания',
      },
      month: {
        kept: (month: string, income: string, expense: string, net: string) =>
          `През ${month} получихте ${income} и похарчихте ${expense}, така че запазихте ${net}.`,
        over: (month: string, income: string, expense: string, net: string) =>
          `През ${month} получихте ${income} и похарчихте ${expense}: излязоха с ${net} повече, отколкото влязоха.`,
        better: (month: string, amount: string) => `Това е с ${amount} по-добре от ${month}.`,
        worse: (month: string, amount: string) => `Това е с ${amount} по-слабо от ${month}.`,
        same: (month: string) => `Това е наравно с ${month}.`,
        none: 'В записите ви още няма цял месец. Щом приключи един, мога да го обобщя.',
        income: 'Приходи',
        expenses: 'Разходи',
        net: 'Запазени',
        overNet: 'Превишение',
        chart: 'Приходи и разходи за последните шест месеца',
        action: 'Отвори „Паричен поток“',
      },
      budget: {
        summary: (spent: string, limit: string, days: number) =>
          days === 1
            ? `Похарчили сте ${spent} от предвидените ${limit} за този месец, като остава 1 ден.`
            : `Похарчили сте ${spent} от предвидените ${limit} за този месец, като остават ${days} дни.`,
        allWithin: 'Всяка категория е в рамките на лимита си.',
        over: (category: string, amount: string) => `„${category}“ е над лимита си с ${amount}.`,
        overMany: (n: number) => `${n} категории са над лимитите си.`,
        none: 'Още не сте задали бюджети. Montra може да предложи лимити от историята ви в „Бюджети“.',
        of: (spent: string, limit: string) => `${spent} от ${limit}`,
        action: 'Отвори „Бюджети“',
      },
      empty:
        'В този бизнес още няма записи, така че няма какво да прочета. Импортирайте историята си или добавете запис и попитайте отново.',
      emptyAction: 'Към „Транзакции“',
      fallback:
        'Още не мога да отговоря на това. Докато съм в предварителна версия, отговарям на няколко въпроса от записите ви:',
      failed: 'Не успях да достигна данните ви точно сега.',
      retry: 'Опитай отново',
      source: (date: string) => `От вашите записи · ${date}`,
    },
    composer: {
      label: 'Задайте въпрос',
      placeholder: 'Попитайте за парите си…',
      send: 'Изпрати',
      stop: 'Спри отговора',
      note: 'Предварителна версия: отговорите идват от вашите записи.',
    },
    stopped: 'Спряно.',
    you: 'Вие',
  },
);
