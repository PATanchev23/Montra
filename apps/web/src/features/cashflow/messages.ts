import { defineMessages } from '../../i18n';

export const cashFlowMessages = defineMessages(
  {
    page: {
      title: 'Cash flow',
      description:
        'Twelve months of your transactions and a 90-day projection built from your recurring payments and recent averages.',
      loadError: 'Could not load cash flow',
      bankBalance: 'Bank balance',
      noneRecurring:
        'No recurring payments found yet. Payments that repeat monthly appear here after three months.',
      chartOwner: 'Add your first transactions to see income and expenses month by month',
      balanceOwner: 'Your balance and its 90-day projection appear once you add transactions',
      noUpcoming: 'No upcoming payments yet',
      methods: 'How it’s forecast',
    },
    methods: {
      title: 'How each category is forecast',
      description:
        'Payments that repeat every month and payouts follow their own rhythm. Everything else is projected by category: choose what fits each one.',
      income: 'Income',
      expenses: 'Expenses',
      viewOnly: 'Only the owner or the accountant can change how categories are forecast.',
      empty:
        'Nothing to choose yet. Categories appear here once they have transactions that don’t repeat every month.',
      loadError: 'Could not load the categories.',
      retry: 'Try again',
      methodLabel: (category: string) => `Forecast method for ${category}`,
      options: {
        average: 'Average of the last 90 days',
        lastYear: 'Same month last year',
        lastYearUnavailable: 'Same month last year (needs a year of history)',
        revenueShare: 'A share of income',
        fixed: 'A fixed amount a month',
      },
      averageNote: (amount: string) => `About ${amount} a month on average`,
      next: (amount: string) => `${amount} in the next 30 days`,
      amountLabel: (category: string, currency: string) =>
        `Amount a month for ${category} (${currency})`,
      growthLabel: (category: string) => `Growth on last year for ${category} (%)`,
      growthHint: (pct: number | null) =>
        pct === null
          ? 'Left empty, last year’s figures are used as they were.'
          : `Left empty: ${pct}%, as your last three months compare with a year before.`,
      lastYearMissing:
        'There is no full year of history yet, so the 90-day average is used until there is.',
      shareLabel: (category: string) => `Share of income for ${category} (%)`,
      shareHint: (pct: string | null) =>
        pct === null
          ? 'There is no recent income to take a share of yet.'
          : `Left empty: ${pct}%, its share of your income over the last 90 days.`,
      amountInvalid: 'Enter an amount such as 300 or 300.50.',
      percentInvalid: 'Enter a percentage, such as 5 or 2.5.',
      saveFailed: 'The change could not be saved. Try again.',
    },
    note: {
      from: (amount: string, date: string) =>
        `Balances start from ${amount} in the bank on ${date}, then follow your transactions.`,
      fromStart: (amount: string) =>
        `Balances start from ${amount} before your first transaction, then follow your transactions.`,
      unsetOwner:
        'Balances start from 0 until you enter what is in the bank today. Your transactions then carry it forward.',
      unsetViewer: 'Balances start from 0: the owner has not entered the bank balance yet.',
      set: 'Enter bank balance',
      mismatchTitle: 'Your bank balance and your transactions don’t add up',
      mismatch: (since: string, net: string, balance: string, on: string, start: string) =>
        `Since ${since} your transactions bring in ${net} more than they pay out, but the bank held ${balance} on ${on}. For both to be true, you would have started at ${start}.`,
      mismatchOwner: (balance: string, since: string) =>
        `If ${balance} was what you had before ${since}, choose “When my records start” in Update bank balance. Otherwise some money left that isn’t in your transactions (owner withdrawals, transfers to savings, loan payments), or the balance needs updating.`,
      mismatchViewer:
        'Usually some money left that isn’t in the transactions, or the owner needs to update the balance.',
      update: 'Update bank balance',
    },
    settings: {
      title: 'Bank balance',
      description: 'What is in your business accounts today, all together.',
      balance: (currency: string) => `Bank balance today (${currency})`,
      balanceBefore: (currency: string, first: string) =>
        `Bank balance before ${first} (${currency})`,
      balanceOn: (currency: string) => `Bank balance on a date (${currency})`,
      balanceStart: (currency: string) =>
        `Bank balance before your first transaction (${currency})`,
      asOf: 'When the balance was true',
      asOfToday: 'Today',
      asOfStart: 'When my records start',
      asOfOther: 'Another date',
      dateLabel: 'Date of the balance',
      pickDate: 'Choose the date this balance was true.',
      startPreview: (amount: string, first: string) =>
        `Your records start from ${amount} before ${first}; your transactions carry it forward to today.`,
      startPreviewEmpty: (amount: string) =>
        `Your transactions will be added on top of ${amount} as you record them.`,
      otherPreview: (amount: string, date: string) =>
        `${amount} at the end of ${date}, after that day’s transactions; everything before and after is counted from there.`,
      firstDayHint: (date: string) =>
        `Your records start on ${date}. If this was the balance before that day’s transactions, choose “When my records start”.`,
      balancePreview: (amount: string) => `Projections start from ${amount} today.`,
      balanceEmpty: 'Empty: balances start from 0.',
      balanceHint: 'Use a minus sign if overdrawn.',
      threshold: (currency: string) => `Warn me below (${currency})`,
      thresholdPlaceholder: 'Optional',
      thresholdEmpty:
        'No warning. Enter an amount to be told before cash runs low; with an overdraft, a negative one (such as -2000).',
      thresholdPreview: (amount: string) =>
        `You will be warned if the projected balance drops below ${amount}.`,
      headroom: (amount: string) => `${amount} of room before the warning.`,
      alreadyBelow: 'Your balance is already below this level, so the warning shows right away.',
      meterWarning: (amount: string) => `Warning ${amount}`,
      meterBalance: (amount: string) => `Balance ${amount}`,
      lastSaved: (amount: string, date: string) => `Last saved: ${amount} on ${date}`,
      lastSavedStart: (amount: string) => `Last saved: ${amount} before the first transaction`,
      neverSaved: 'Not saved before',
      save: 'Save',
      saving: 'Saving…',
      cancel: 'Cancel',
      saved: 'Bank balance saved',
    },
    stats: {
      title: 'Where your cash stands',
      ahead: 'The next 90 days',
      opening: 'Opening balance',
      moneyIn: 'Money in',
      moneyOut: 'Money out',
      last12: 'Last 12 months',
      today: 'Balance today',
      projected: 'Projected',
      in90: 'In 90 days',
      summary: 'Cash flow summary',
    },
    monthly: {
      title: 'Income vs. expenses',
      description:
        'What you spent each month, with what you kept on top, or in red what you spent beyond it.',
      income: 'Income',
      expenses: 'Expenses',
      spent: 'Spent',
      kept: 'Kept',
      overspent: 'Spent more than came in',
      projected: 'Projected',
      chart: 'Monthly income and expenses, with three projected months',
      keptYear: (amount: string, percent: string) =>
        `Over the last 12 months you kept ${amount}, ${percent} of what came in.`,
      overYear: (amount: string) =>
        `Over the last 12 months you spent ${amount} more than came in.`,
      projectedSuffix: ' · projected',
      net: 'Net',
    },
    balance: {
      title: 'Balance & projection',
      description:
        'Daily balance for the last five months, then the expected path with its likely range',
      balance: 'Balance',
      projection: 'Projection',
      range: 'Likely range',
      chart: 'Daily cash balance with a 90-day projection',
      today: 'Today',
      buffer: (amount: string) => `Safety buffer ${amount}`,
      lowest: 'Lowest projected balance',
      on: (date: string) => `on ${date}`,
      headroom: 'Headroom above buffer',
      change: 'Change over 90 days',
      noBuffer: 'No warning level set',
      lowestAt: (amount: string) => `Lowest ${amount}`,
      couldFall: 'Could fall to',
      couldFallHint: (date: string) => `At the bottom of the likely range, ${date}`,
      belowFrom: (date: string) => `Below it from ${date}`,
      mayGoBelowFrom: (date: string) => `May reach it from ${date}`,
    },
    payouts: {
      title: 'Payouts',
      description:
        'Card processors, marketplaces and couriers that send your sales to the bank, read from your deposits. The forecast expects each on its own rhythm.',
      from: 'From',
      rhythm: 'Comes',
      usual: 'Usual payout',
      last: 'Last',
      next: 'Next',
      every: (days: number) =>
        days === 1 ? 'Every day' : days === 7 ? 'Weekly' : `Every ${days} days`,
      late: 'Late',
      cashOnDelivery: 'Cash on delivery',
      lateNote: (name: string, date: string) =>
        `The ${name} payout was due ${date}. Check it in their account before counting on it.`,
    },
    upcoming: {
      title: 'Next 30 days',
      description:
        'Payments that repeat every month, expected payouts and transactions dated ahead, with the projected balance after each',
      in: 'In',
      out: 'Out',
      due: 'Due',
      item: 'Item',
      basis: 'Basis',
      amount: 'Amount',
      after: 'Balance after',
      scheduled: 'Scheduled',
      estimated: 'Estimated',
      showFewer: 'Show fewer',
      showAll: (n: number) => `Show all ${n}`,
    },
    vat: {
      title: (year: number) => `VAT registration threshold · ${year}`,
      description:
        'This year’s income counted toward the turnover at which a business must register for VAT. Registration is due within 7 days of passing it.',
      of: (counted: string, threshold: string) => `${counted} of ${threshold}`,
      used: (percent: number) => `${percent}% used`,
      asOf: (day: string, left: string) => `From transactions up to ${day} · ${left} left`,
      forecast: (day: string) =>
        `At this pace you’ll cross it around ${day}. Talk to your accountant before then.`,
      maybe: (asOf: string, day: string) =>
        `Your books run to ${asOf}. At your pace you may have passed the threshold around ${day}. Import your latest statement and talk to your accountant.`,
      crossed: (day: string, deadline: string) =>
        `Crossed on ${day}. Registration is due within 7 days, by ${deadline}.`,
      overdue: (day: string, deadline: string) =>
        `Crossed on ${day}. The registration deadline was ${deadline}. Contact your accountant now.`,
      beforeRecords: 'Crossed before your records start. Contact your accountant now.',
      incomplete: (day: string) =>
        `Your records start on ${day}, so earlier sales this year aren’t counted.`,
      addEarlier: 'Add them',
      countedAll: 'Counted: all income',
      countedExcept: (names: string) => `Counted: all income except ${names}`,
      change: 'Change',
      registered: 'Registered for VAT, so the threshold tracker is off',
      dialog: {
        title: 'VAT threshold',
        description: 'What Montra counts toward the VAT registration threshold.',
        registered: 'Registered for VAT',
        registeredHint: 'A registered business doesn’t need the tracker, so it turns off.',
        opening: (year: number, currency: string) =>
          `Sales in ${year} before your Montra records (${currency})`,
        openingHint: (day: string) =>
          `Your records start on ${day}. Your accountant can tell you this year’s sales before then.`,
        categories: 'Income that counts as sales',
        categoriesHint:
          'Leave out money that isn’t a sale, such as loans or the owner’s own money.',
        notSale: 'usually not a sale',
        noCategories: 'No income this year yet.',
        viewOnly: 'Only the owner or the accountant can change these settings.',
        cancel: 'Cancel',
        close: 'Close',
        save: 'Save',
        saving: 'Saving…',
        saved: 'VAT settings saved',
      },
    },
  },
  {
    page: {
      title: 'Паричен поток',
      description:
        'Дванадесет месеца от вашите транзакции и прогноза за 90 дни, изградена от повтарящите се плащания и скорошните средни стойности.',
      loadError: 'Паричният поток не може да се зареди',
      bankBalance: 'Наличност в банката',
      noneRecurring:
        'Все още няма открити повтарящи се плащания. Плащанията, които се повтарят всеки месец, се появяват тук след три месеца.',
      chartOwner: 'Добавете първите си транзакции, за да видите приходите и разходите по месеци',
      balanceOwner: 'Наличността и прогнозата за 90 дни се появяват, щом добавите транзакции',
      noUpcoming: 'Все още няма предстоящи плащания',
      methods: 'Как се прогнозира',
    },
    methods: {
      title: 'Как се прогнозира всяка категория',
      description:
        'Плащанията, които се повтарят всеки месец, и изплащанията следват собствен ритъм. Всичко останало се прогнозира по категории: изберете какво подхожда на всяка.',
      income: 'Приходи',
      expenses: 'Разходи',
      viewOnly:
        'Само собственикът или счетоводителят може да променя как се прогнозират категориите.',
      empty:
        'Все още няма какво да изберете. Категориите се появяват тук, щом имат транзакции, които не се повтарят всеки месец.',
      loadError: 'Категориите не могат да се заредят.',
      retry: 'Опитайте отново',
      methodLabel: (category: string) => `Метод на прогнозата за ${category}`,
      options: {
        average: 'Средно за последните 90 дни',
        lastYear: 'Същият месец миналата година',
        lastYearUnavailable: 'Същият месец миналата година (нужна е година история)',
        revenueShare: 'Дял от приходите',
        fixed: 'Фиксирана сума на месец',
      },
      averageNote: (amount: string) => `Средно около ${amount} на месец`,
      next: (amount: string) => `${amount} през следващите 30 дни`,
      amountLabel: (category: string, currency: string) =>
        `Сума на месец за ${category} (${currency})`,
      growthLabel: (category: string) => `Ръст спрямо миналата година за ${category} (%)`,
      growthHint: (pct: number | null) =>
        pct === null
          ? 'Ако е празно, се използват миналогодишните суми без промяна.'
          : `Ако е празно: ${pct}%, колкото последните три месеца спрямо година по-рано.`,
      lastYearMissing:
        'Все още няма пълна година история, затова се използва средното за 90 дни, докато има.',
      shareLabel: (category: string) => `Дял от приходите за ${category} (%)`,
      shareHint: (pct: string | null) =>
        pct === null
          ? 'Все още няма скорошни приходи, от които да се вземе дял.'
          : `Ако е празно: ${pct}%, делът ѝ от приходите през последните 90 дни.`,
      amountInvalid: 'Въведете сума, например 300 или 300,50.',
      percentInvalid: 'Въведете процент, например 5 или 2,5.',
      saveFailed: 'Промяната не може да се запази. Опитайте отново.',
    },
    note: {
      from: (amount: string, date: string) =>
        `Балансът започва от ${amount} в банката на ${date}, след което следва вашите транзакции.`,
      fromStart: (amount: string) =>
        `Балансът започва от ${amount} преди първата ви транзакция, след което следва вашите транзакции.`,
      unsetOwner:
        'Балансът започва от 0, докато не въведете колко има в банката днес. След това транзакциите ви го продължават.',
      unsetViewer: 'Балансът започва от 0: собственикът още не е въвел наличността в банката.',
      set: 'Въведи наличност',
      mismatchTitle: 'Наличността в банката и транзакциите ви не се връзват',
      mismatch: (since: string, net: string, balance: string, on: string, start: string) =>
        `От ${since} транзакциите ви носят с ${net} повече, отколкото плащат, но в банката е имало ${balance} на ${on}. За да са верни и двете, бихте започнали от ${start}.`,
      mismatchOwner: (balance: string, since: string) =>
        `Ако ${balance} е била наличността ви преди ${since}, изберете „Началото на записите“ в „Обнови наличността“. Иначе са излезли пари, които ги няма в транзакциите (тегления от собственика, преводи към спестовна сметка, вноски по заем), или наличността трябва да се обнови.`,
      mismatchViewer:
        'Обикновено това означава, че са излезли пари, които ги няма в транзакциите, или че собственикът трябва да обнови наличността.',
      update: 'Обнови наличността',
    },
    settings: {
      title: 'Наличност в банката',
      description: 'Колко има по фирмените ви сметки днес, общо.',
      balance: (currency: string) => `Наличност в банката днес (${currency})`,
      balanceBefore: (currency: string, first: string) =>
        `Наличност в банката преди ${first} (${currency})`,
      balanceOn: (currency: string) => `Наличност в банката на дата (${currency})`,
      balanceStart: (currency: string) =>
        `Наличност в банката преди първата транзакция (${currency})`,
      asOf: 'Към кога е наличността',
      asOfToday: 'Днес',
      asOfStart: 'Началото на записите',
      asOfOther: 'Друга дата',
      dateLabel: 'Дата на наличността',
      pickDate: 'Изберете датата, към която е тази наличност.',
      startPreview: (amount: string, first: string) =>
        `Записите ви започват от ${amount} преди ${first}; транзакциите ви я пренасят до днес.`,
      startPreviewEmpty: (amount: string) =>
        `Транзакциите ви ще се добавят към ${amount}, щом ги въведете.`,
      otherPreview: (amount: string, date: string) =>
        `${amount} в края на ${date}, след транзакциите от този ден; всичко преди и след това се отчита оттам.`,
      firstDayHint: (date: string) =>
        `Записите ви започват на ${date}. Ако това е била наличността преди транзакциите от този ден, изберете „Началото на записите“.`,
      balancePreview: (amount: string) => `Прогнозите започват от ${amount} днес.`,
      balanceEmpty: 'Празно: балансите започват от 0.',
      balanceHint: 'Използвайте знак минус при овърдрафт.',
      threshold: (currency: string) => `Предупреди ме под (${currency})`,
      thresholdPlaceholder: 'По избор',
      thresholdEmpty:
        'Без предупреждение. Въведете сума, за да научите навреме, преди парите да намалеят; при овърдрафт — отрицателна (например -2000).',
      thresholdPreview: (amount: string) =>
        `Ще получите предупреждение, ако прогнозният баланс падне под ${amount}.`,
      headroom: (amount: string) => `${amount} запас до предупреждението.`,
      alreadyBelow:
        'Наличността ви вече е под това ниво, така че предупреждението се показва веднага.',
      meterWarning: (amount: string) => `Предупреждение ${amount}`,
      meterBalance: (amount: string) => `Наличност ${amount}`,
      lastSaved: (amount: string, date: string) => `Последно запазено: ${amount} на ${date}`,
      lastSavedStart: (amount: string) => `Последно запазено: ${amount} преди първата транзакция`,
      neverSaved: 'Не е запазвано досега',
      save: 'Запази',
      saving: 'Запазване…',
      cancel: 'Отказ',
      saved: 'Наличността е запазена',
    },
    stats: {
      title: 'Къде са парите ви',
      ahead: 'Следващите 90 дни',
      opening: 'Начален баланс',
      moneyIn: 'Постъпления',
      moneyOut: 'Плащания',
      last12: 'За 12 месеца',
      today: 'Баланс днес',
      projected: 'Прогноза',
      in90: 'След 90 дни',
      summary: 'Обобщение на паричния поток',
    },
    monthly: {
      title: 'Приходи и разходи',
      description:
        'Колко сте похарчили всеки месец, а отгоре – колко е останало или, в червено, колко сте похарчили над постъпилото.',
      income: 'Приходи',
      expenses: 'Разходи',
      spent: 'Похарчено',
      kept: 'Останало',
      overspent: 'Похарчено над постъпилото',
      projected: 'Прогноза',
      chart: 'Месечни приходи и разходи, с три прогнозни месеца',
      keptYear: (amount: string, percent: string) =>
        `За последните 12 месеца ви останаха ${amount}, ${percent} от постъпилото.`,
      overYear: (amount: string) =>
        `За последните 12 месеца похарчихте ${amount} повече, отколкото постъпи.`,
      projectedSuffix: ' · прогноза',
      net: 'Нетно',
    },
    balance: {
      title: 'Баланс и прогноза',
      description:
        'Дневен баланс за последните пет месеца, след това очакваният ход с вероятния диапазон',
      balance: 'Баланс',
      projection: 'Прогноза',
      range: 'Вероятен диапазон',
      chart: 'Дневен паричен баланс с прогноза за 90 дни',
      today: 'Днес',
      buffer: (amount: string) => `Предпазен резерв ${amount}`,
      lowest: 'Най-нисък прогнозен баланс',
      on: (date: string) => `на ${date}`,
      headroom: 'Запас над резерва',
      change: 'Промяна за 90 дни',
      noBuffer: 'Няма зададено ниво за предупреждение',
      lowestAt: (amount: string) => `Най-ниско ${amount}`,
      couldFall: 'Може да падне до',
      couldFallHint: (date: string) => `В долния край на вероятния диапазон, ${date}`,
      belowFrom: (date: string) => `Под него от ${date}`,
      mayGoBelowFrom: (date: string) => `Може да го достигне от ${date}`,
    },
    payouts: {
      title: 'Преводи от продажби',
      description:
        'Платежни услуги, платформи и куриери, които превеждат продажбите ви в банката, разпознати по постъпленията ви. Прогнозата очаква всеки в неговия ритъм.',
      from: 'От',
      rhythm: 'Идва',
      usual: 'Обичаен превод',
      last: 'Последен',
      next: 'Следващ',
      every: (days: number) =>
        days === 1 ? 'Всеки ден' : days === 7 ? 'Всяка седмица' : `На всеки ${days} дни`,
      late: 'Закъснява',
      cashOnDelivery: 'Наложен платеж',
      lateNote: (name: string, date: string) =>
        `Преводът от ${name} се очакваше на ${date}. Проверете го в профила си там, преди да разчитате на него.`,
    },
    upcoming: {
      title: 'Следващите 30 дни',
      description:
        'Плащания, които се повтарят всеки месец, очаквани преводи от продажби и транзакции с бъдеща дата, с прогнозния баланс след всяко',
      in: 'Постъпления',
      out: 'Плащания',
      due: 'Падеж',
      item: 'Позиция',
      basis: 'Основание',
      amount: 'Сума',
      after: 'Остатък',
      scheduled: 'Планирано',
      estimated: 'Прогнозно',
      showFewer: 'Покажи по-малко',
      showAll: (n: number) => `Покажи всички ${n}`,
    },
    vat: {
      title: (year: number) => `Праг за регистрация по ДДС · ${year}`,
      description:
        'Приходите от тази година, отчетени към оборота, при който фирмата трябва да се регистрира по ДДС. Регистрацията е в 7-дневен срок от надхвърлянето му.',
      of: (counted: string, threshold: string) => `${counted} от ${threshold}`,
      used: (percent: number) => `${percent}% използвани`,
      asOf: (day: string, left: string) => `По транзакции до ${day} · остават ${left}`,
      forecast: (day: string) =>
        `При това темпо ще го надхвърлите около ${day}. Говорете със счетоводителя си преди това.`,
      maybe: (asOf: string, day: string) =>
        `Данните ви са до ${asOf}. При вашето темпо може да сте надхвърлили прага около ${day}. Импортирайте последното си извлечение и говорете със счетоводителя си.`,
      crossed: (day: string, deadline: string) =>
        `Надхвърлен на ${day}. Регистрацията е в 7-дневен срок, до ${deadline}.`,
      overdue: (day: string, deadline: string) =>
        `Надхвърлен на ${day}. Срокът за регистрация беше ${deadline}. Свържете се със счетоводителя си веднага.`,
      beforeRecords:
        'Надхвърлен преди началото на данните ви в Montra. Свържете се със счетоводителя си веднага.',
      incomplete: (day: string) =>
        `Данните ви започват на ${day}, така че по-ранните продажби тази година не са отчетени.`,
      addEarlier: 'Добавете ги',
      countedAll: 'Отчитат се: всички приходи',
      countedExcept: (names: string) => `Отчитат се: всички приходи без ${names}`,
      change: 'Промяна',
      registered: 'Регистрирани по ДДС, затова следенето на прага е изключено',
      dialog: {
        title: 'Праг по ДДС',
        description: 'Какво Montra отчита към прага за регистрация по ДДС.',
        registered: 'Регистрирани по ДДС',
        registeredHint: 'Регистрираната фирма няма нужда от следенето, затова то се изключва.',
        opening: (year: number, currency: string) =>
          `Продажби през ${year} преди данните ви в Montra (${currency})`,
        openingHint: (day: string) =>
          `Данните ви започват на ${day}. Счетоводителят ви може да каже продажбите от тази година преди това.`,
        categories: 'Приходи, които са продажби',
        categoriesHint: 'Изключете пари, които не са продажба, като заеми или собствени средства.',
        notSale: 'обикновено не е продажба',
        noCategories: 'Още няма приходи тази година.',
        viewOnly: 'Само собственикът или счетоводителят могат да променят тези настройки.',
        cancel: 'Отказ',
        close: 'Затвори',
        save: 'Запази',
        saving: 'Запазване…',
        saved: 'Настройките за ДДС са запазени',
      },
    },
  },
);
