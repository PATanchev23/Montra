import type {
  DateFormat,
  DecimalSeparator,
  ImportEntryStatus,
  ImportField,
  ImportRequirement,
  ImportStatus,
} from '@montra/shared';
import { defineMessages } from '../../i18n';

const en = (n: string, count: number, one: string, many = `${one}s`) =>
  `${n} ${count === 1 ? one : many}`;
const bg = (n: string, count: number, one: string, many: string) =>
  `${n} ${count === 1 ? one : many}`;

export const importMessages = defineMessages(
  {
    fields: {
      date: 'Date',
      description: 'Description',
      amount: 'Amount',
      type: 'Type',
      category: 'Category',
      currency: 'Currency',
      externalId: 'External ID',
    } satisfies Record<ImportField, string>,
    fieldHints: {
      date: 'When the money moved.',
      description: 'What the payment was for.',
      amount: 'The value of each record.',
      typeRequired: 'Says Income or Expense.',
      typeOptional: 'Optional. Without it, negative amounts are expenses and others income.',
      category: 'Optional when a default category is set below.',
      currency: 'Optional. Records in another currency are refused, never converted.',
      externalId: 'Optional. A reference that stops the same record being imported twice.',
    },
    requirements: {
      date: 'Choose the column with the dates.',
      description: 'Choose the column with the descriptions.',
      amount: 'Choose the column with the amounts.',
      type: 'Choose the column that says Income or Expense.',
      category: 'Choose a category column, or set a default category.',
      currency: 'Choose the currency column.',
      externalId: 'Choose the external ID column.',
      dateFormat: 'Choose how dates are written: some could be read either way.',
    } satisfies Record<ImportRequirement, string>,
    dateFormats: {
      auto: 'Detect from the file',
      YMD: 'Year first · 2026-10-05',
      DMY: 'Day first · 05.10.2026',
      MDY: 'Month first · 10/05/2026',
    } satisfies Record<DateFormat | 'auto', string>,
    decimals: {
      auto: 'Detect from the file',
      '.': 'Point · 1250.50',
      ',': 'Comma · 1250,50',
    } satisfies Record<DecimalSeparator | 'auto', string>,
    status: {
      AWAITING_MAPPING: 'Needs mapping',
      READY: 'Ready to review',
      COMPLETED: 'Imported',
      FAILED: 'Failed',
      CANCELLED: 'Cancelled',
      EXPIRED: 'Expired',
    } satisfies Record<ImportStatus, string>,
    entryStatus: {
      VALID: 'Valid',
      INVALID: 'Invalid',
      DUPLICATE: 'Duplicate',
      POSSIBLE_DUPLICATE: 'Possible duplicate',
    } satisfies Record<ImportEntryStatus, string>,
    records: (n: string, count: number) => en(n, count, 'record'),
    transactions: (n: string, count: number) => en(n, count, 'transaction'),
    outcome: {
      columnsToMap: 'Columns to map',
      nothing: 'Nothing imported',
      imported: (n: string) => `${n} imported`,
      skipped: (n: string) => `${n} skipped`,
      invalid: (n: string) => `${n} invalid`,
    },
    history: {
      title: 'Imports',
      loadError: 'Could not load imports',
      waiting: (n: number, canEdit: boolean) =>
        `${n} waiting for review. Nothing is saved until ${canEdit ? 'you confirm' : 'the owner confirms'}.`,
      intro: 'Files brought in from spreadsheets and bank statements.',
      review: 'Review',
      view: 'View',
      showFewer: 'Show fewer',
      showAll: (n: number) => `Show all ${n} imports`,
      remove: (fileName: string) => `Remove ${fileName}`,
      removeTitle: 'Remove this import?',
      removeBody: (fileName: string, n: number) =>
        n === 0
          ? `${fileName} added no transactions, so only the import is removed.`
          : `${fileName} and the ${n === 1 ? 'transaction' : `${n} transactions`} it added will be deleted, including any you edited since. Transactions you entered by hand or imported from other files stay. This cannot be undone.`,
      removeConfirm: 'Remove import',
      removing: 'Removing…',
      removed: (fileName: string, n: number) =>
        n === 0
          ? `Removed ${fileName}`
          : `Removed ${fileName} and ${n === 1 ? '1 transaction' : `${n} transactions`}`,
    },
    upload: {
      what: 'What are you importing?',
      genericTitle: 'A CSV or Excel file',
      genericBody: 'A bank statement or any spreadsheet. You check how its columns are read.',
      templateTitle: 'The Montra template',
      templateBody:
        'Columns are already in Montra’s format. The Excel file explains how to fill it in, with an example.',
      revolutTitle: 'A Revolut statement',
      revolutBody: 'Downloaded from Revolut as CSV or Excel. Read as it is: no columns to check.',
      revolutHow:
        'In Revolut, open the account’s statement, choose Excel or CSV and the months, and download it.',
      notRevolutHint:
        'Download the statement from Revolut as Excel or CSV (not PDF), or choose “A CSV or Excel file” and map its columns.',
      download: 'Download the template:',
      another: 'Choose another file',
      choose: 'Choose a file or drop it here',
      limits: (mb: number, rows: string) => `.csv or .xlsx · up to ${mb} MB and ${rows} rows`,
      fileLabel: 'File to import',
      uploadFailed: 'The file could not be uploaded. Check your connection and try again.',
      notTemplateHint: 'To import it anyway, choose “A CSV or Excel file” and map its columns.',
      nothingYet: 'Nothing is imported until you review and confirm.',
      cancel: 'Cancel',
      uploading: 'Uploading…',
      submit: 'Upload and preview',
      wrongType: 'Choose a .csv or .xlsx file. Older .xls workbooks need saving as .xlsx first.',
      empty: 'This file is empty.',
      tooLarge: (mb: number) => `This file is larger than ${mb} MB.`,
    },
    mapping: {
      required: 'Required',
      requiredMissing: 'Required — not mapped',
      notInFile: 'Not in this file',
      column: (field: string) => `${field} column`,
      columnN: (n: number) => `Column ${n}`,
      example: (name: string, sample: string) => `${name} — e.g. ${sample}`,
      datesWritten: 'Dates are written',
      datesHint: 'Detected when the file’s dates can only be read one way.',
      dateFormat: 'Date format',
      decimal: 'Decimal separator',
      decimalHint: 'How amounts mark cents.',
      defaultCategory: 'Default category',
      defaultCategoryHint: 'Used for records without a category.',
      defaultCategoryPlaceholder: 'e.g. Uncategorised',
      defaultCategoryProblem: (message: string) => `Default category: ${message}`,
    },
    sheet: {
      title: 'Import transactions',
      reviewHint: 'Check how the file is read. Nothing is saved until the import is confirmed.',
      uploadHint: 'Bring in transactions from a spreadsheet or bank statement.',
      loadError: 'Could not load this import',
      uploaded: 'uploaded',
      keptUntil: (when: string) => `kept for review until ${when}`,
      importedToast: (what: string) => `Imported ${what}`,
      cancelled: 'Import cancelled',
      nothingImported: 'Nothing was imported.',
      seenBefore:
        'This exact file was imported before. Records it already brought in show as duplicates and will be skipped.',
      mapToPreview: 'Map the columns to see a preview.',
      columns: 'Columns',
      hide: 'Hide',
      reviewMapping: 'Review mapping',
      showMapping: 'Show mapping',
      readAsTemplate: 'Read as the Montra template.',
      readAsRevolut: 'Read as a Revolut statement.',
      matchedByHeaders: 'Columns matched by their headers.',
      updateToSee: 'Update the preview to see the effect.',
      undo: 'Undo changes',
      updating: 'Updating…',
      update: 'Update preview',
      preview: 'Preview',
      toImport: 'To import',
      toSkip: 'To skip',
      invalid: 'Invalid',
      possibleDuplicates: (canEdit: boolean) =>
        `Possible duplicates match an existing transaction’s date, type, amount and description. They are skipped unless ${canEdit ? 'you tick' : 'the owner ticks'} them.`,
      updateFailed: 'The import could not be updated. Try again.',
      cancelImport: 'Cancel import',
      noRecords: 'No records to import.',
      importing: 'Importing…',
      importN: (what: string) => `Import ${what}`,
      viewOnly: 'View only. The business owner reviews and confirms imports.',
      cancelTitle: 'Cancel this import?',
      cancelBody:
        'The uploaded data is discarded and nothing is imported. You can upload the file again later.',
      keepReviewing: 'Keep reviewing',
      cancelling: 'Cancelling…',
      cancelFailed: 'The import could not be cancelled.',
      imported: 'Imported',
      skipped: 'Skipped',
      allInvalid:
        'No record could be imported: every record in the file was invalid. Correct the file and upload it again.',
      added: (what: string, _count: number, when: string | null) =>
        `${what} added to your history${when ? ` on ${when}` : ''}.`,
      skippedLine: (what: string, count: number) =>
        ` ${what} matched transactions already recorded and ${count === 1 ? 'was' : 'were'} skipped.`,
      invalidLine: (n: string, count: number) =>
        ` ${en(n, count, 'invalid record')} ${count === 1 ? 'was' : 'were'} left out.`,
      expired:
        'This import was not confirmed within 24 hours, so its data was discarded. Nothing was imported.',
      cancelledBefore: 'This import was cancelled before confirmation. Nothing was imported.',
      done: 'Done',
    },
    preview: {
      row: (n: number) => `Row ${n}`,
      unreadable: 'Could not be read',
      importAnyway: 'Import anyway',
      filters: {
        all: 'All',
        VALID: 'Valid',
        INVALID: 'Invalid',
        DUPLICATE: 'Duplicates',
        POSSIBLE_DUPLICATE: 'Possible duplicates',
      },
      show: 'Show records',
      records: 'Records in the file',
      range: (first: string, last: string, total: string) => `${first}–${last} of ${total}`,
      previous: 'Previous records',
      next: 'Next records',
    },
  },
  {
    fields: {
      date: 'Дата',
      description: 'Описание',
      amount: 'Сума',
      type: 'Тип',
      category: 'Категория',
      currency: 'Валута',
      externalId: 'Външен идентификатор',
    },
    fieldHints: {
      date: 'Кога са се движили парите.',
      description: 'За какво е плащането.',
      amount: 'Стойността на всеки запис.',
      typeRequired: 'Съдържа „приход“ или „разход“ (Income или Expense).',
      typeOptional: 'По избор. Без нея отрицателните суми са разходи, а останалите — приходи.',
      category: 'По избор, ако по-долу е зададена категория по подразбиране.',
      currency: 'По избор. Записи в друга валута се отказват, никога не се превалутират.',
      externalId:
        'По избор. Идентификатор, който не позволява един и същ запис да се импортира два пъти.',
    },
    requirements: {
      date: 'Изберете колоната с датите.',
      description: 'Изберете колоната с описанията.',
      amount: 'Изберете колоната със сумите.',
      type: 'Изберете колоната, която казва дали е приход или разход.',
      category: 'Изберете колона за категория или задайте категория по подразбиране.',
      currency: 'Изберете колоната с валутата.',
      externalId: 'Изберете колоната с външния идентификатор.',
      dateFormat: 'Изберете как са записани датите: някои могат да се прочетат и по двата начина.',
    },
    dateFormats: {
      auto: 'Разпознай от файла',
      YMD: 'Първо годината · 2026-10-05',
      DMY: 'Първо денят · 05.10.2026',
      MDY: 'Първо месецът · 10/05/2026',
    },
    decimals: {
      auto: 'Разпознай от файла',
      '.': 'Точка · 1250.50',
      ',': 'Запетая · 1250,50',
    },
    status: {
      AWAITING_MAPPING: 'Нужно е съпоставяне',
      READY: 'Готов за преглед',
      COMPLETED: 'Импортиран',
      FAILED: 'Неуспешен',
      CANCELLED: 'Отказан',
      EXPIRED: 'Изтекъл',
    },
    entryStatus: {
      VALID: 'Валиден',
      INVALID: 'Невалиден',
      DUPLICATE: 'Дубликат',
      POSSIBLE_DUPLICATE: 'Възможен дубликат',
    },
    records: (n: string, count: number) => bg(n, count, 'запис', 'записа'),
    transactions: (n: string, count: number) => bg(n, count, 'транзакция', 'транзакции'),
    outcome: {
      columnsToMap: 'Колони за съпоставяне',
      nothing: 'Нищо не е импортирано',
      imported: (n: string) => `${n} импортирани`,
      skipped: (n: string) => `${n} пропуснати`,
      invalid: (n: string) => `${n} невалидни`,
    },
    history: {
      title: 'Импорти',
      loadError: 'Импортите не могат да се заредят',
      waiting: (n: number, canEdit: boolean) =>
        `${n === 1 ? '1 импорт чака' : `${n} импорта чакат`} преглед. Нищо не се запазва, докато ${
          canEdit ? 'не потвърдите' : 'собственикът не потвърди'
        }.`,
      intro: 'Файлове, внесени от таблици и банкови извлечения.',
      review: 'Прегледай',
      view: 'Виж',
      showFewer: 'Покажи по-малко',
      showAll: (n: number) => `Покажи всички ${n} импорта`,
      remove: (fileName: string) => `Премахни ${fileName}`,
      removeTitle: 'Да премахнем ли този импорт?',
      removeBody: (fileName: string, n: number) =>
        n === 0
          ? `${fileName} не е добавил транзакции, затова се премахва само импортът.`
          : `${fileName} и ${n === 1 ? 'транзакцията, която е добавил' : `${n}-те транзакции, които е добавил`}, ще бъдат изтрити, включително редактираните след това. Транзакциите, въведени ръчно или импортирани от други файлове, остават. Това действие е необратимо.`,
      removeConfirm: 'Премахни импорта',
      removing: 'Премахване…',
      removed: (fileName: string, n: number) =>
        n === 0
          ? `${fileName} е премахнат`
          : `${fileName} е премахнат заедно с ${n === 1 ? '1 транзакция' : `${n} транзакции`}`,
    },
    upload: {
      what: 'Какво импортирате?',
      genericTitle: 'CSV или Excel файл',
      genericBody:
        'Банково извлечение или каквато и да е таблица. Вие проверявате как се четат колоните.',
      templateTitle: 'Шаблонът на Montra',
      templateBody:
        'Колоните вече са във формата на Montra. Excel файлът обяснява как да се попълни, с пример.',
      revolutTitle: 'Извлечение от Revolut',
      revolutBody:
        'Изтеглено от Revolut като CSV или Excel. Чете се директно, без колони за проверка.',
      revolutHow:
        'В Revolut отворете извлечението на сметката, изберете Excel или CSV и месеците и го изтеглете.',
      notRevolutHint:
        'Изтеглете извлечението от Revolut като Excel или CSV (не PDF) или изберете „CSV или Excel файл“ и съпоставете колоните му.',
      download: 'Изтеглете шаблона:',
      another: 'Изберете друг файл',
      choose: 'Изберете файл или го пуснете тук',
      limits: (mb: number, rows: string) => `.csv или .xlsx · до ${mb} MB и ${rows} реда`,
      fileLabel: 'Файл за импорт',
      uploadFailed: 'Файлът не може да се качи. Проверете връзката си и опитайте отново.',
      notTemplateHint:
        'За да го импортирате все пак, изберете „CSV или Excel файл“ и съпоставете колоните му.',
      nothingYet: 'Нищо не се импортира, докато не прегледате и потвърдите.',
      cancel: 'Отказ',
      uploading: 'Качване…',
      submit: 'Качи и прегледай',
      wrongType:
        'Изберете файл .csv или .xlsx. По-старите работни книги .xls трябва първо да се запазят като .xlsx.',
      empty: 'Този файл е празен.',
      tooLarge: (mb: number) => `Този файл е по-голям от ${mb} MB.`,
    },
    mapping: {
      required: 'Задължително',
      requiredMissing: 'Задължително — не е съпоставено',
      notInFile: 'Няма го във файла',
      column: (field: string) => `Колона за ${field.toLowerCase()}`,
      columnN: (n: number) => `Колона ${n}`,
      example: (name: string, sample: string) => `${name} — напр. ${sample}`,
      datesWritten: 'Как са записани датите',
      datesHint: 'Разпознава се, когато датите във файла могат да се прочетат само по един начин.',
      dateFormat: 'Формат на датите',
      decimal: 'Десетичен знак',
      decimalHint: 'Как сумите отделят центовете.',
      defaultCategory: 'Категория по подразбиране',
      defaultCategoryHint: 'Използва се за записи без категория.',
      defaultCategoryPlaceholder: 'напр. Без категория',
      defaultCategoryProblem: (message: string) => `Категория по подразбиране: ${message}`,
    },
    sheet: {
      title: 'Импорт на транзакции',
      reviewHint:
        'Проверете как се чете файлът. Нищо не се запазва, докато импортът не бъде потвърден.',
      uploadHint: 'Внесете транзакции от таблица или банково извлечение.',
      loadError: 'Този импорт не може да се зареди',
      uploaded: 'качен на',
      keptUntil: (when: string) => `пази се за преглед до ${when}`,
      importedToast: (what: string) => `Импортирани: ${what}`,
      cancelled: 'Импортът е отказан',
      nothingImported: 'Нищо не е импортирано.',
      seenBefore:
        'Точно този файл вече е бил импортиран. Записите, които вече е внесъл, се показват като дубликати и ще бъдат пропуснати.',
      mapToPreview: 'Съпоставете колоните, за да видите преглед.',
      columns: 'Колони',
      hide: 'Скрий',
      reviewMapping: 'Прегледай съпоставянето',
      showMapping: 'Покажи съпоставянето',
      readAsTemplate: 'Прочетен като шаблона на Montra.',
      readAsRevolut: 'Прочетено като извлечение от Revolut.',
      matchedByHeaders: 'Колоните са съпоставени по заглавията им.',
      updateToSee: 'Обновете прегледа, за да видите ефекта.',
      undo: 'Отмени промените',
      updating: 'Обновяване…',
      update: 'Обнови прегледа',
      preview: 'Преглед',
      toImport: 'За импорт',
      toSkip: 'За пропускане',
      invalid: 'Невалидни',
      possibleDuplicates: (canEdit: boolean) =>
        `Възможните дубликати съвпадат по дата, тип, сума и описание със съществуваща транзакция. Пропускат се, освен ако ${
          canEdit ? 'не ги отметнете' : 'собственикът не ги отметне'
        }.`,
      updateFailed: 'Импортът не може да се обнови. Опитайте отново.',
      cancelImport: 'Откажи импорта',
      noRecords: 'Няма записи за импорт.',
      importing: 'Импортиране…',
      importN: (what: string) => `Импортирай ${what}`,
      viewOnly: 'Само преглед. Собственикът на бизнеса преглежда и потвърждава импортите.',
      cancelTitle: 'Да се откаже ли този импорт?',
      cancelBody:
        'Качените данни се изтриват и нищо не се импортира. Можете да качите файла отново по-късно.',
      keepReviewing: 'Продължи прегледа',
      cancelling: 'Отказване…',
      cancelFailed: 'Импортът не може да се откаже.',
      imported: 'Импортирани',
      skipped: 'Пропуснати',
      allInvalid:
        'Нито един запис не можа да се импортира: всички записи във файла бяха невалидни. Поправете файла и го качете отново.',
      added: (what: string, count: number, when: string | null) =>
        `${what} ${count === 1 ? 'е добавена' : 'са добавени'} към историята ви${
          when ? ` на ${when}` : ''
        }.`,
      skippedLine: (what: string, count: number) =>
        ` ${what} ${count === 1 ? 'съвпадна' : 'съвпаднаха'} с вече записани транзакции и ${
          count === 1 ? 'беше пропуснат' : 'бяха пропуснати'
        }.`,
      invalidLine: (n: string, count: number) =>
        ` ${count === 1 ? `${n} невалиден запис беше изключен` : `${n} невалидни записа бяха изключени`}.`,
      expired:
        'Този импорт не беше потвърден в рамките на 24 часа, затова данните му бяха изтрити. Нищо не е импортирано.',
      cancelledBefore: 'Този импорт беше отказан преди потвърждение. Нищо не е импортирано.',
      done: 'Готово',
    },
    preview: {
      row: (n: number) => `Ред ${n}`,
      unreadable: 'Не може да се прочете',
      importAnyway: 'Импортирай въпреки това',
      filters: {
        all: 'Всички',
        VALID: 'Валидни',
        INVALID: 'Невалидни',
        DUPLICATE: 'Дубликати',
        POSSIBLE_DUPLICATE: 'Възможни дубликати',
      },
      show: 'Покажи записите',
      records: 'Записи във файла',
      range: (first: string, last: string, total: string) => `${first}–${last} от ${total}`,
      previous: 'Предишни записи',
      next: 'Следващи записи',
    },
  },
);
