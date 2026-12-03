import { defineMessages } from '../../i18n';

export const memberMessages = defineMessages(
  {
    people: {
      title: 'People',
      description: 'Who can open this business, and what they can do in it.',
      you: 'You',
      roles: {
        OWNER: 'Owner',
        ACCOUNTANT: 'Accountant',
        VIEWER: 'Viewer',
      },
      roleHints: {
        OWNER: 'Runs the business: everything, including billing and people.',
        ACCOUNTANT: 'Keeps the books: transactions, imports, budgets and the bank balance.',
        VIEWER: 'Sees everything, changes nothing.',
      },
      remove: 'Remove',
      removeTitle: (name: string) => `Remove ${name}?`,
      removeBody: (business: string) =>
        `They will no longer be able to open ${business}. Their past changes stay.`,
      removed: (name: string) => `${name} no longer has access`,
      leave: 'Leave this business',
      leaveTitle: (business: string) => `Leave ${business}?`,
      leaveBody: 'You will need a new invitation from the owner to come back.',
      left: (business: string) => `You left ${business}`,
      loadError: 'Could not load the people with access',
    },
    invite: {
      title: 'Invite someone',
      email: 'Their email',
      emailHint: 'They sign in (or sign up) with this email to accept.',
      role: 'Role',
      create: 'Send invitation',
      created: 'Invitation link ready',
      emailed: (email: string) => `Invitation emailed to ${email}`,
      linkLabel: 'Invitation link',
      linkHint: (email: string, days: number) =>
        `Send this link to ${email}. It works for ${days} days, and only for that email.`,
      linkHintEmailed: (email: string, days: number) =>
        `We emailed this link to ${email}; you can also send it yourself. It works for ${days} days, and only for that email.`,
      copy: 'Copy link',
      copied: 'Link copied',
      pending: 'Waiting to accept',
      expires: (date: string) => `Link valid until ${date}`,
      expired: 'Link expired',
      renew: 'New link',
      withdraw: 'Withdraw',
      withdrawn: 'Invitation withdrawn',
      invalidEmail: 'Enter a valid email address.',
    },
    accept: {
      title: 'Invitation',
      loading: 'Opening the invitation…',
      invalid: 'This invitation link is not valid any more.',
      invalidHint: 'Ask the owner to send a new one.',
      invited: (who: string, business: string, role: string) =>
        `${who} invited you to ${business} as ${role.toLowerCase()}.`,
      invitedAnonymous: (business: string, role: string) =>
        `You are invited to ${business} as ${role.toLowerCase()}.`,
      expired: 'This invitation has expired. Ask the owner for a new link.',
      otherAccount: (email: string, you: string) =>
        `This invitation is for ${email}, and you are signed in as ${you}. Sign in with that account to accept it.`,
      signOut: 'Sign in with another account',
      already: 'You already have access to this business.',
      open: 'Open the business',
      accept: 'Accept and open',
      decline: 'Not now',
    },
    clients: {
      title: 'Your clients',
      greeting: (name: string) => `Hello, ${name}`,
      description: 'The firms whose books you keep. Open one to work in it.',
      allClients: 'All clients',
      open: 'Open',
      openFirm: (name: string) => `Open ${name}`,
      as: (role: string) => `You are its ${role.toLowerCase()}`,
      invitations: 'Invitations for you',
      invitationLine: (who: string, role: string) => `From ${who}, as ${role.toLowerCase()}`,
      invitationLineAnonymous: (role: string) => `As ${role.toLowerCase()}`,
      validUntil: (date: string) => `Valid until ${date}`,
      accept: 'Accept',
      acceptFirm: (name: string) => `Accept the invitation to ${name}`,
      joined: (name: string) => `You joined ${name}`,
      noneTitle: 'No clients yet',
      noneBody: (email: string) =>
        `Ask your clients to invite ${email} from Settings → People in Montra. Their invitations appear here.`,
      copyEmail: 'Copy my email',
      copied: 'Email copied',
      signOut: 'Sign out',
      loadError: 'Could not load your invitations',
      clientsError: 'Could not load your clients’ figures',
      balance: 'Balance today',
      thisMonth: 'This month',
      moneyIn: 'In',
      moneyOut: 'Out',
      lastChange: (date: string, who: string | null, edited: boolean) =>
        `${edited ? 'Last edit' : 'Last entry'} ${date}${who ? ` by ${who}` : ''}`,
      noTransactions: 'No transactions yet',
      lowBalance: (amount: string, date: string) => `Balance falls to ${amount} on ${date}`,
      overBudget: (n: number) =>
        n === 1 ? '1 budget over its limit' : `${n} budgets over their limits`,
      allClear: 'Nothing needs attention',
      needsAttention: (n: number) =>
        n === 1 ? '1 client needs attention' : `${n} clients need attention`,
      openReview: 'Open the list',
    },
    review: {
      title: 'To review',
      description: 'What to check in your clients’ books, month by month.',
      summary: (n: number, month: string) =>
        n === 0
          ? `Nothing to check in ${month}`
          : n === 1
            ? `1 thing to check in ${month}`
            : `${n} things to check in ${month}`,
      previous: 'Previous month',
      next: 'Next month',
      allClear:
        'All clear. Montra looks through each client’s books for payments entered twice, categories that don’t match, unusually large expenses and missing receipts.',
      loadError: 'Could not load what to review',
      toCheck: (n: number) => `${n} to check`,
      kinds: {
        DUPLICATE: 'Possible duplicate',
        CATEGORY: 'Category to check',
        UNUSUAL: 'Unusually large',
        NO_RECEIPT: 'No receipt',
      },
      duplicate: (n: number, dates: string) =>
        `Entered ${n === 2 ? 'twice' : `${n} times`}: ${dates}`,
      category: (usual: string, seen: number, now: string) =>
        `Filed under ${usual} ${seen} times before, now under ${now}`,
      unusual: (times: string, usual: string, category: string) =>
        `About ${times}× the usual ${usual} for ${category}`,
      noReceipt: (category: string) => `${category}, kept without a receipt`,
      deleteCopy: 'Delete the copy',
      notDuplicate: 'Not a duplicate',
      moveTo: (category: string) => `Move to ${category}`,
      looksRight: 'Looks right',
      addReceipt: 'Add receipt',
      notNeeded: 'Not needed',
      open: 'Open',
      showMore: (n: number) => `Show ${n} more`,
      showLess: 'Show less',
      checked: 'Marked as checked',
      moved: (category: string) => `Moved to ${category}`,
      deleted: 'Copy deleted',
      receiptAdded: 'Receipt added',
      receiptDiffers: (read: string, booked: string) =>
        `The receipt reads ${read}; the transaction says ${booked}.`,
      confirmTitle: 'Delete the copy?',
      confirmBody: (description: string, date: string) =>
        `“${description}” entered on ${date} will be deleted. The first entry stays.`,
      confirm: 'Delete',
      deleting: 'Deleting…',
      failed: 'That didn’t work. Try again.',
      receiptType: 'That isn’t a photo or a PDF.',
      receiptSize: 'That file is too large. Use a photo, or a PDF under 3 MB.',
      receiptImage: 'That photo couldn’t be opened. Try a JPEG or PNG.',
    },
  },
  {
    people: {
      title: 'Хора',
      description: 'Кой може да отваря този бизнес и какво може да прави в него.',
      you: 'Вие',
      roles: {
        OWNER: 'Собственик',
        ACCOUNTANT: 'Счетоводител',
        VIEWER: 'Наблюдател',
      },
      roleHints: {
        OWNER: 'Управлява бизнеса: всичко, включително плана и хората.',
        ACCOUNTANT: 'Води счетоводството: транзакции, импорти, бюджети и банковото салдо.',
        VIEWER: 'Вижда всичко, не променя нищо.',
      },
      remove: 'Премахване',
      removeTitle: (name: string) => `Да се премахне ли ${name}?`,
      removeBody: (business: string) =>
        `Няма да може повече да отваря ${business}. Направените промени остават.`,
      removed: (name: string) => `${name} вече няма достъп`,
      leave: 'Напускане на бизнеса',
      leaveTitle: (business: string) => `Да напуснете ли ${business}?`,
      leaveBody: 'За да се върнете, ще ви трябва нова покана от собственика.',
      left: (business: string) => `Напуснахте ${business}`,
      loadError: 'Списъкът с хора не можа да се зареди',
    },
    invite: {
      title: 'Покана',
      email: 'Имейл',
      emailHint: 'Влиза (или се регистрира) с този имейл, за да приеме.',
      role: 'Роля',
      create: 'Изпрати покана',
      created: 'Линкът за покана е готов',
      emailed: (email: string) => `Поканата е изпратена на ${email}`,
      linkLabel: 'Линк за покана',
      linkHint: (email: string, days: number) =>
        `Изпратете този линк на ${email}. Важи ${days} дни и само за този имейл.`,
      linkHintEmailed: (email: string, days: number) =>
        `Изпратихме този линк на ${email}; можете да го изпратите и сами. Важи ${days} дни и само за този имейл.`,
      copy: 'Копирай линка',
      copied: 'Линкът е копиран',
      pending: 'Чака приемане',
      expires: (date: string) => `Линкът важи до ${date}`,
      expired: 'Линкът е изтекъл',
      renew: 'Нов линк',
      withdraw: 'Оттегляне',
      withdrawn: 'Поканата е оттеглена',
      invalidEmail: 'Въведете валиден имейл адрес.',
    },
    accept: {
      title: 'Покана',
      loading: 'Отваряне на поканата…',
      invalid: 'Този линк за покана вече не е валиден.',
      invalidHint: 'Помолете собственика за нов.',
      invited: (who: string, business: string, role: string) =>
        `${who} ви покани в ${business} като ${role.toLowerCase()}.`,
      invitedAnonymous: (business: string, role: string) =>
        `Поканени сте в ${business} като ${role.toLowerCase()}.`,
      expired: 'Поканата е изтекла. Помолете собственика за нов линк.',
      otherAccount: (email: string, you: string) =>
        `Поканата е за ${email}, а сте влезли като ${you}. Влезте с този профил, за да я приемете.`,
      signOut: 'Вход с друг профил',
      already: 'Вече имате достъп до този бизнес.',
      open: 'Към бизнеса',
      accept: 'Приемам',
      decline: 'Не сега',
    },
    clients: {
      title: 'Вашите клиенти',
      greeting: (name: string) => `Здравейте, ${name}`,
      description: 'Фирмите, чието счетоводство водите. Отворете някоя, за да работите в нея.',
      allClients: 'Всички клиенти',
      open: 'Отвори',
      openFirm: (name: string) => `Отвори ${name}`,
      as: (role: string) => `Вие сте ${role.toLowerCase()}`,
      invitations: 'Покани за вас',
      invitationLine: (who: string, role: string) => `От ${who}, като ${role.toLowerCase()}`,
      invitationLineAnonymous: (role: string) => `Като ${role.toLowerCase()}`,
      validUntil: (date: string) => `Важи до ${date}`,
      accept: 'Приемам',
      acceptFirm: (name: string) => `Приемане на поканата за ${name}`,
      joined: (name: string) => `Присъединихте се към ${name}`,
      noneTitle: 'Още нямате клиенти',
      noneBody: (email: string) =>
        `Помолете клиентите си да поканят ${email} от Настройки → Хора в Montra. Поканите им ще се появят тук.`,
      copyEmail: 'Копирай имейла ми',
      copied: 'Имейлът е копиран',
      signOut: 'Изход',
      loadError: 'Поканите не можаха да се заредят',
      clientsError: 'Данните на клиентите не можаха да се заредят',
      balance: 'Салдо днес',
      thisMonth: 'Този месец',
      moneyIn: 'Приходи',
      moneyOut: 'Разходи',
      lastChange: (date: string, who: string | null, edited: boolean) =>
        `${edited ? 'Последна промяна' : 'Последен запис'} ${date}${who ? ` от ${who}` : ''}`,
      noTransactions: 'Още няма транзакции',
      lowBalance: (amount: string, date: string) => `Салдото пада до ${amount} на ${date}`,
      overBudget: (n: number) =>
        n === 1 ? '1 бюджет е надхвърлен' : `${n} бюджета са надхвърлени`,
      allClear: 'Нищо не изисква внимание',
      needsAttention: (n: number) =>
        n === 1 ? '1 клиент изисква внимание' : `${n} клиента изискват внимание`,
      openReview: 'Към списъка',
    },
    review: {
      title: 'За проверка',
      description: 'Какво да проверите в счетоводството на клиентите си, месец по месец.',
      summary: (n: number, month: string) =>
        n === 0
          ? `Няма нищо за проверка за ${month}`
          : n === 1
            ? `1 нещо за проверка за ${month}`
            : `${n} неща за проверка за ${month}`,
      previous: 'Предишен месец',
      next: 'Следващ месец',
      allClear:
        'Всичко е наред. Montra преглежда счетоводството на всеки клиент за плащания, въведени два пъти, несъответстващи категории, необичайно големи разходи и липсващи бележки.',
      loadError: 'Прегледът не може да се зареди',
      toCheck: (n: number) => `${n} за проверка`,
      kinds: {
        DUPLICATE: 'Възможен дубликат',
        CATEGORY: 'Категория за проверка',
        UNUSUAL: 'Необичайно голям',
        NO_RECEIPT: 'Без бележка',
      },
      duplicate: (n: number, dates: string) =>
        `Въведено ${n === 2 ? 'два пъти' : `${n} пъти`}: ${dates}`,
      category: (usual: string, seen: number, now: string) =>
        `Досега ${seen} пъти в ${usual}, сега в ${now}`,
      unusual: (times: string, usual: string, category: string) =>
        `Около ${times}× обичайните ${usual} за ${category}`,
      noReceipt: (category: string) => `${category}, без запазена бележка`,
      deleteCopy: 'Изтрий копието',
      notDuplicate: 'Не е дубликат',
      moveTo: (category: string) => `Премести в ${category}`,
      looksRight: 'Наред е',
      addReceipt: 'Добави бележка',
      notNeeded: 'Не е нужна',
      open: 'Отвори',
      showMore: (n: number) => `Покажи още ${n}`,
      showLess: 'Покажи по-малко',
      checked: 'Отбелязано като проверено',
      moved: (category: string) => `Преместено в ${category}`,
      deleted: 'Копието е изтрито',
      receiptAdded: 'Бележката е добавена',
      receiptDiffers: (read: string, booked: string) =>
        `В бележката пише ${read}, а в транзакцията — ${booked}.`,
      confirmTitle: 'Да се изтрие ли копието?',
      confirmBody: (description: string, date: string) =>
        `„${description}“, въведено на ${date}, ще бъде изтрито. Първият запис остава.`,
      confirm: 'Изтрий',
      deleting: 'Изтриване…',
      failed: 'Не стана. Опитайте отново.',
      receiptType: 'Това не е снимка или PDF.',
      receiptSize: 'Файлът е твърде голям. Използвайте снимка или PDF до 3 MB.',
      receiptImage: 'Снимката не може да се отвори. Опитайте с JPEG или PNG.',
    },
  },
);
