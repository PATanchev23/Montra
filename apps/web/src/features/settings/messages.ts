import { defineMessages } from '../../i18n';

export const settingsMessages = defineMessages(
  {
    sections: {
      profile: 'Profile',
      business: 'Business',
      people: 'People',
      categories: 'Categories',
      plan: 'Plan',
      appearance: 'Appearance',
      language: 'Language',
      notifications: 'Notifications',
      deleteAccount: 'Delete account',
    },
    sectionsLabel: 'Settings sections',
    categories: {
      description:
        'Keep one name for each category, and let rules file transactions by what they mention.',
      viewOnly: 'Only the owner or the accountant can merge categories or change the rules.',
      similarTitle: 'These look like the same category',
      similarNone: 'No categories look alike.',
      mergeInto: (name: string) => `Merge into “${name}”`,
      mergeTitle: 'Merge categories',
      mergeWhat:
        'Every transaction, forecast method and rule under the ticked names moves to the name you keep, and their budgets add up. This cannot be undone.',
      keep: 'Keep the name',
      merge: 'Merge',
      merging: 'Merging…',
      mergeTooFew: 'Tick at least two names to merge.',
      merged: (count: number, name: string) =>
        count === 1
          ? `1 transaction is now in ${name}`
          : `${count} transactions are now in ${name}`,
      rulesTitle: 'Rules',
      rulesHint:
        'A rule files every import whose description mentions its text; the longest matching text wins.',
      rulesNone: 'No rules yet.',
      rule: (text: string, category: string) => `“${text}” → ${category}`,
      ruleFor: { any: 'Income and expenses', INCOME: 'Income', EXPENSE: 'Expenses' },
      ruleMatches: (count: number) =>
        count === 1
          ? '1 transaction it matches is filed elsewhere'
          : `${count} transactions it matches are filed elsewhere`,
      deleteRule: (text: string) => `Delete rule “${text}”`,
      contains: 'When the description mentions',
      containsPlaceholder: 'e.g. meta ads',
      type: 'For',
      category: 'File it under',
      categoryPlaceholder: 'e.g. Advertising',
      applyToExisting: 'Also refile the transactions it matches now',
      add: 'Add rule',
      adding: 'Adding…',
      added: (count: number) =>
        count === 0
          ? 'Rule added'
          : count === 1
            ? 'Rule added; 1 transaction refiled'
            : `Rule added; ${count} transactions refiled`,
      failed: 'That could not be saved. Try again.',
    },
    saveChanges: 'Save changes',
    page: {
      eyebrow: 'Settings',
      title: 'Settings',
      description: 'Your profile, business details and how Montra looks and notifies you.',
    },
    profile: {
      description: 'How you appear across Montra.',
      save: 'Save changes',
      saving: 'Saving…',
      saved: 'Profile saved',
      currentPassword: 'Current password',
      currentPasswordHint: 'Needed to change your email.',
      passwordNeeded: 'Enter your current password to change your email.',
      password: {
        title: 'Password',
        description: 'Changing it signs you out on your other devices.',
        current: 'Current password',
        new: 'New password',
        newHint: (min: number) => `At least ${min} characters. A short phrase works well.`,
        submit: 'Change password',
        changed: 'Password changed. Your other devices are signed out.',
      },
      owner: 'Owner',
      accountant: 'Accountant',
      viewer: 'Viewer',
      fullName: 'Full name',
      email: 'Email',
    },
    business: {
      description: 'Used for reports, exports and currency formatting.',
      save: 'Save changes',
      saving: 'Saving…',
      saved: 'Business details saved',
      currencyLocked:
        'Fixed once money is recorded: every amount is stored in this currency, so changing it would relabel them, not convert them.',
      ownerOnly: 'Only the owner can change these.',
      name: 'Business name',
      type: 'Business type',
      currency: 'Currency',
      currencyHint: 'Bulgaria uses the euro since 1 January 2026.',
      euro: 'Euro (€)',
      timeZone: 'Time zone',
    },
    plan: {
      description: 'What your account includes.',
      open: 'See plans',
    },
    appearance: {
      description: 'Dark is Montra’s signature theme; light suits bright rooms and printing.',
      theme: 'Theme',
      dark: 'Dark',
      light: 'Light',
      system: 'System',
    },
    language: {
      description:
        'The language of the interface, dates and figures. Your own entries stay as you typed them.',
    },
    notifications: {
      description: 'Choose what Montra tells you about. Saved on this device.',
      desktop: {
        title: 'Show on this computer',
        body: 'Pop-ups in your computer’s notification area for the alerts below, while Montra is open in a browser tab.',
        blocked:
          'Blocked by your browser. Allow notifications for this site in the browser’s site settings, then turn this on.',
        unsupported: 'This browser can’t show desktop notifications.',
        enabledTitle: 'Desktop notifications are on',
        enabledBody:
          'Montra will tell you here about payments due, budgets over their limit and low balances.',
      },
      dueReminders: {
        title: 'Payment reminders',
        body: 'Two days before a supplier invoice or recurring payment is due.',
      },
      budgetAlerts: {
        title: 'Budget alerts',
        body: 'When a category reaches 90% of its monthly limit.',
      },
      lowBalance: {
        title: 'Low balance warnings',
        body: 'When the projected balance drops below your safety buffer.',
      },
      vatThreshold: {
        title: 'VAT threshold',
        body: 'When this year’s sales reach 70% and 90% of the VAT registration threshold, and when they may pass it.',
      },
      teamActivity: {
        title: 'Team activity',
        body: 'When someone else joins the business, imports a file, or adds or edits transactions.',
      },
      weeklySummary: {
        title: 'Weekly summary',
        body: 'A Monday email with last week’s cash flow and what’s coming up.',
        confirmFirst: 'Confirm your email first: the summary goes only to a confirmed address.',
      },
    },
    deleteAccount: {
      description: 'Remove your account and everything it owns from Montra.',
      profileOnly: 'Your profile is deleted and you’re signed out on every device.',
      withBusinesses: (names: string) =>
        `Your profile is deleted and you’re signed out on every device. ${names} goes too, with all of its transactions and imports, unless it has another owner.`,
      irreversible: 'This cannot be undone.',
      open: 'Delete account',
      dialogTitle: 'Delete your account?',
      password: 'Password',
      passwordHint: 'Enter your password to confirm it’s you.',
      passwordMissing: 'Enter your password.',
      confirm: 'Delete account',
      deleting: 'Deleting…',
    },
  },
  {
    sections: {
      profile: 'Профил',
      business: 'Бизнес',
      people: 'Хора',
      categories: 'Категории',
      plan: 'План',
      appearance: 'Външен вид',
      language: 'Език',
      notifications: 'Известия',
      deleteAccount: 'Изтриване на профила',
    },
    sectionsLabel: 'Раздели на настройките',
    categories: {
      description:
        'Пазете по едно име за всяка категория и оставете правила да разпределят транзакциите според това, което споменават.',
      viewOnly:
        'Само собственикът или счетоводителят може да обединява категории или да променя правилата.',
      similarTitle: 'Тези изглеждат като една и съща категория',
      similarNone: 'Няма категории, които си приличат.',
      mergeInto: (name: string) => `Обедини в „${name}“`,
      mergeTitle: 'Обединяване на категории',
      mergeWhat:
        'Всички транзакции, методи за прогноза и правила с отметнатите имена преминават към запазеното име, а бюджетите им се събират. Това не може да бъде отменено.',
      keep: 'Запази името',
      merge: 'Обедини',
      merging: 'Обединяване…',
      mergeTooFew: 'Отметнете поне две имена за обединяване.',
      merged: (count: number, name: string) =>
        count === 1 ? `1 транзакция вече е в ${name}` : `${count} транзакции вече са в ${name}`,
      rulesTitle: 'Правила',
      rulesHint:
        'Правилото разпределя всеки импорт, чието описание споменава текста му; печели най-дългият съвпадащ текст.',
      rulesNone: 'Все още няма правила.',
      rule: (text: string, category: string) => `„${text}“ → ${category}`,
      ruleFor: { any: 'Приходи и разходи', INCOME: 'Приходи', EXPENSE: 'Разходи' },
      ruleMatches: (count: number) =>
        count === 1
          ? '1 съвпадаща транзакция е в друга категория'
          : `${count} съвпадащи транзакции са в друга категория`,
      deleteRule: (text: string) => `Изтрий правилото „${text}“`,
      contains: 'Когато описанието споменава',
      containsPlaceholder: 'напр. meta ads',
      type: 'За',
      category: 'Постави в категория',
      categoryPlaceholder: 'напр. Реклама',
      applyToExisting: 'Премести и транзакциите, които съвпадат сега',
      add: 'Добави правило',
      adding: 'Добавяне…',
      added: (count: number) =>
        count === 0
          ? 'Правилото е добавено'
          : count === 1
            ? 'Правилото е добавено; 1 транзакция е преместена'
            : `Правилото е добавено; ${count} транзакции са преместени`,
      failed: 'Не може да се запази. Опитайте отново.',
    },
    saveChanges: 'Запази промените',
    page: {
      eyebrow: 'Настройки',
      title: 'Настройки',
      description: 'Вашият профил, данните на бизнеса и как Montra изглежда и ви известява.',
    },
    profile: {
      description: 'Как се показвате в Montra.',
      save: 'Запази промените',
      saving: 'Запазване…',
      saved: 'Профилът е запазен',
      currentPassword: 'Текуща парола',
      currentPasswordHint: 'Нужна е, за да смените имейла.',
      passwordNeeded: 'Въведете текущата си парола, за да смените имейла.',
      password: {
        title: 'Парола',
        description: 'Смяната ѝ ви изписва от другите ви устройства.',
        current: 'Текуща парола',
        new: 'Нова парола',
        newHint: (min: number) => `Поне ${min} знака. Кратка фраза върши добра работа.`,
        submit: 'Смени паролата',
        changed: 'Паролата е сменена. Другите ви устройства са изписани.',
      },
      owner: 'Собственик',
      accountant: 'Счетоводител',
      viewer: 'Наблюдател',
      fullName: 'Име и фамилия',
      email: 'Имейл',
    },
    business: {
      description: 'Използва се за отчети, експорти и форматиране на валутата.',
      save: 'Запази промените',
      saving: 'Запазване…',
      saved: 'Данните на бизнеса са запазени',
      currencyLocked:
        'Не може да се променя, след като има записани суми: всички суми са в тази валута и смяната би сменила само етикета им, без да ги превърне.',
      ownerOnly: 'Само собственикът може да ги променя.',
      name: 'Име на бизнеса',
      type: 'Вид бизнес',
      currency: 'Валута',
      currencyHint: 'България използва еврото от 1 януари 2026 г.',
      euro: 'Евро (€)',
      timeZone: 'Часова зона',
    },
    plan: {
      description: 'Какво включва вашият профил.',
      open: 'Вижте плановете',
    },
    appearance: {
      description:
        'Тъмната тема е запазената марка на Montra; светлата е удобна в светли стаи и при печат.',
      theme: 'Тема',
      dark: 'Тъмна',
      light: 'Светла',
      system: 'Като системата',
    },
    language: {
      description:
        'Езикът на интерфейса, датите и сумите. Вашите собствени записи остават така, както сте ги въвели.',
    },
    notifications: {
      description: 'Изберете за какво да ви известява Montra. Запазва се на това устройство.',
      desktop: {
        title: 'Показвай на този компютър',
        body: 'Изскачащи известия в зоната за известия на компютъра за сигналите отдолу, докато Montra е отворена в раздел на браузъра.',
        blocked:
          'Блокирано от браузъра. Разрешете известията за този сайт в настройките на сайта в браузъра и след това ги включете.',
        unsupported: 'Този браузър не може да показва известия на работния плот.',
        enabledTitle: 'Известията на работния плот са включени',
        enabledBody:
          'Montra ще ви известява тук за предстоящи плащания, превишени бюджети и нисък баланс.',
      },
      dueReminders: {
        title: 'Напомняния за плащания',
        body: 'Два дни преди падежа на фактура от доставчик или повтарящо се плащане.',
      },
      budgetAlerts: {
        title: 'Сигнали за бюджета',
        body: 'Когато категория достигне 90% от месечния си лимит.',
      },
      lowBalance: {
        title: 'Предупреждения за нисък баланс',
        body: 'Когато прогнозният баланс падне под предпазния ви резерв.',
      },
      vatThreshold: {
        title: 'Праг по ДДС',
        body: 'Когато продажбите тази година достигнат 70% и 90% от прага за регистрация по ДДС и когато може да го надхвърлят.',
      },
      teamActivity: {
        title: 'Действия на екипа',
        body: 'Когато някой друг се присъедини към бизнеса, импортира файл или добави или редактира транзакции.',
      },
      weeklySummary: {
        title: 'Седмично обобщение',
        body: 'Имейл всеки понеделник с паричния поток от миналата седмица и предстоящото.',
        confirmFirst: 'Първо потвърдете имейла си: обобщението се изпраща само до потвърден адрес.',
      },
    },
    deleteAccount: {
      description: 'Премахнете профила си и всичко, което притежава, от Montra.',
      profileOnly: 'Профилът ви се изтрива и излизате от всички устройства.',
      withBusinesses: (names: string) =>
        `Профилът ви се изтрива и излизате от всички устройства. ${names} също се изтрива, с всички транзакции и импорти, освен ако няма друг собственик.`,
      irreversible: 'Това действие е необратимо.',
      open: 'Изтрий профила',
      dialogTitle: 'Да изтрием ли профила ви?',
      password: 'Парола',
      passwordHint: 'Въведете паролата си, за да потвърдите, че сте вие.',
      passwordMissing: 'Въведете паролата си.',
      confirm: 'Изтрий профила',
      deleting: 'Изтриване…',
    },
  },
);
