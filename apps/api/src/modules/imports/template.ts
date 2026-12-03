import { IMPORT_MAX_ROWS, MONTRA_TEMPLATE_COLUMNS } from '@montra/shared';
import { writeWorkbook, type StyledCell, type StyledSheet, type WorkbookStyles } from './xlsx';

/*
 * The Montra template as an Excel workbook: the Transactions sheet to fill in
 * (row 1 is the headings the importer looks for, so they stay in English),
 * and a "How to fill it in" sheet in the reader's language. That sheet says
 * it in words (steps, every column, mistakes to avoid) and shows it: the
 * columns coloured as on the Transactions sheet, and an example of a filled
 * sheet. The importer reads only the first sheet, so the guide is never
 * imported. Colours are the website's light theme.
 */

export type TemplateLanguage = 'en' | 'bg';

const INK = 'FF1D1D1F';
const MUTED = 'FF67676C';
const LINE = 'FFE5E5E8';
const HOVER = 'FFECECEF';
const CANVAS = 'FFF5F5F7';
const POSITIVE = 'FF17794B';
const POSITIVE_SOFT = 'FFE7F3EC';
const NEGATIVE = 'FFC2352B';
const NEGATIVE_SOFT = 'FFFBECEB';

const font = (size: number, color: string, { bold = false, italic = false } = {}) =>
  `<font>${bold ? '<b/>' : ''}${italic ? '<i/>' : ''}<sz val="${size}"/><color rgb="${color}"/><name val="Calibri"/></font>`;
const fill = (color: string) =>
  `<fill><patternFill patternType="solid"><fgColor rgb="${color}"/><bgColor indexed="64"/></patternFill></fill>`;
const xf = (
  fontId: number,
  fillId: number,
  borderId: number,
  {
    horizontal,
    vertical = 'center',
    wrap = false,
    numFmtId = 0,
    indent = 0,
  }: {
    horizontal?: 'left' | 'center' | 'right';
    vertical?: 'top' | 'center';
    wrap?: boolean;
    numFmtId?: number;
    indent?: number;
  } = {},
) =>
  `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"${numFmtId ? ' applyNumberFormat="1"' : ''}><alignment${horizontal ? ` horizontal="${horizontal}"` : ''} vertical="${vertical}"${wrap ? ' wrapText="1"' : ''}${indent ? ` indent="${indent}"` : ''}/></xf>`;

const F = {
  body: 0,
  bold: 1,
  onInk: 2,
  title: 3,
  muted: 4,
  section: 5,
  positive: 6,
  negative: 7,
  stepNumber: 8,
  small: 9,
} as const;
const FILL = {
  none: 0,
  gray125: 1,
  ink: 2,
  hover: 3,
  canvas: 4,
  positive: 5,
  negative: 6,
} as const;
const BORDER = { none: 0, line: 1 } as const;

const styles: WorkbookStyles = {
  fonts: [
    font(11, INK),
    font(11, INK, { bold: true }),
    font(11, 'FFFFFFFF', { bold: true }),
    font(20, INK, { bold: true }),
    font(11, MUTED),
    font(13, INK, { bold: true }),
    font(11, POSITIVE, { bold: true }),
    font(11, NEGATIVE, { bold: true }),
    font(12, 'FFFFFFFF', { bold: true }),
    font(10, MUTED, { italic: true }),
  ],
  fills: [
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    fill(INK),
    fill(HOVER),
    fill(CANVAS),
    fill(POSITIVE_SOFT),
    fill(NEGATIVE_SOFT),
  ],
  borders: [
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    `<border><left style="thin"><color rgb="${LINE}"/></left><right style="thin"><color rgb="${LINE}"/></right><top style="thin"><color rgb="${LINE}"/></top><bottom style="thin"><color rgb="${LINE}"/></bottom><diagonal/></border>`,
  ],
  numFmts: ['<numFmt numFmtId="164" formatCode="0.00"/>'],
  cellXfs: [],
};

/** Cell styles, by name; their order is their index in cellXfs. */
const S = (() => {
  const named = {
    plain: xf(F.body, FILL.none, BORDER.none),
    /** A required heading: white on ink, as on the Transactions sheet. */
    required: xf(F.onInk, FILL.ink, BORDER.line, { horizontal: 'left', indent: 1 }),
    /** An optional heading: ink on grey. */
    optional: xf(F.bold, FILL.hover, BORDER.line, { horizontal: 'left', indent: 1 }),
    title: xf(F.title, FILL.none, BORDER.none, { vertical: 'center' }),
    intro: xf(F.muted, FILL.none, BORDER.none, { wrap: true, vertical: 'top' }),
    section: xf(F.section, FILL.none, BORDER.none, { vertical: 'center' }),
    stepNumber: xf(F.stepNumber, FILL.ink, BORDER.none, { horizontal: 'center' }),
    stepText: xf(F.body, FILL.canvas, BORDER.none, { wrap: true, indent: 1 }),
    tableHead: xf(F.onInk, FILL.ink, BORDER.line, { indent: 1 }),
    cell: xf(F.body, FILL.none, BORDER.line, { wrap: true, vertical: 'top', indent: 1 }),
    cellMuted: xf(F.muted, FILL.none, BORDER.line, { wrap: true, vertical: 'top', indent: 1 }),
    cellBold: xf(F.bold, FILL.none, BORDER.line, { vertical: 'top', indent: 1 }),
    exampleText: xf(F.body, FILL.none, BORDER.line, { indent: 1 }),
    exampleMuted: xf(F.muted, FILL.none, BORDER.line, { indent: 1 }),
    exampleAmount: xf(F.body, FILL.none, BORDER.line, { horizontal: 'right', numFmtId: 164 }),
    income: xf(F.positive, FILL.positive, BORDER.line, { indent: 1 }),
    expense: xf(F.negative, FILL.negative, BORDER.line, { indent: 1 }),
    wrong: xf(F.negative, FILL.negative, BORDER.none, { wrap: true, indent: 1 }),
    right: xf(F.positive, FILL.positive, BORDER.none, { wrap: true, indent: 1 }),
    note: xf(F.small, FILL.none, BORDER.none, { wrap: true, vertical: 'top' }),
    swatchRequired: xf(F.onInk, FILL.ink, BORDER.line),
    swatchOptional: xf(F.bold, FILL.hover, BORDER.line),
  };
  styles.cellXfs = Object.values(named);
  return Object.fromEntries(Object.keys(named).map((key, i) => [key, i])) as Record<
    keyof typeof named,
    number
  >;
})();

const rows = IMPORT_MAX_ROWS.toLocaleString('en-US');

/** The guide's words. Values a reader types (Income, 2026-10-01) are ones the importer reads. */
const COPY = {
  en: {
    sheet: 'Transactions',
    guide: 'How to fill it in',
    title: 'How to fill in the Montra template',
    intro:
      'Put your transactions on the Transactions sheet, one per row, then import the file in Montra. This sheet is never imported.',
    stepsTitle: '1  ·  Steps',
    steps: [
      'Open the Transactions sheet. Keep row 1 exactly as it is: Montra finds your columns by these headings.',
      'From row 2 down, write one transaction per row. Fill every dark column; the grey ones may stay empty.',
      'Save the file as Excel (.xlsx). A CSV with the same headings works too.',
      'In Montra, open Transactions → Import, choose “The Montra template” and pick the file, then “Upload and preview”.',
      'Check the preview and confirm. Nothing is saved until you confirm.',
    ],
    columnsTitle: '2  ·  What goes in each column',
    head: ['Column', 'Required', 'What to write', 'Example'],
    yes: 'Yes',
    no: 'No',
    columns: {
      date: [
        'The day it happened. 2026-10-01 is clearest; 01.10.2026 and Excel date cells work too.',
        '2026-10-01',
      ],
      type: [
        'Income for money in, Expense for money out. Pick it from the list in the cell.',
        'Expense',
      ],
      amount: [
        'The amount without a minus sign; Type says which way the money went. Up to two decimals, with a dot or a comma.',
        '89.99',
      ],
      description: ['Who it was with, or what it was for.', 'Website hosting'],
      category: [
        'Your own category, written the same way each time, so totals add up.',
        'Software',
      ],
      currency: [
        'Leave it empty for your business’s currency. Amounts in another currency are not imported.',
        'EUR',
      ],
      externalId: [
        'Your own reference, such as an invoice or order number. A row whose reference was imported before is skipped, so a file can be imported again safely.',
        'INV-1042',
      ],
    },
    exampleTitle: '3  ·  How a filled sheet looks',
    legendRequired: 'Dark heading: required, fill it on every row',
    legendOptional: 'Grey heading: optional, may stay empty',
    example: [
      ['2026-10-01', 'Income', 1500, 'Wholesale order', 'Sales', 'EUR', 'INV-1042'],
      ['2026-10-02', 'Expense', 89.99, 'Website hosting', 'Software', '', ''],
      ['2026-10-03', 'Expense', 1200, 'Warehouse rent', 'Rent', '', ''],
      ['2026-10-05', 'Income', 64.5, 'Online order #1043', 'Sales', '', 'ORD-1043'],
    ],
    exampleNote:
      'Green: money in. Red: money out. The colours here only explain; your sheet needs no colours.',
    mistakesTitle: '4  ·  Avoid these',
    wrong: 'Not like this',
    right: 'Like this',
    mistakes: [
      ['Renaming, translating or deleting a heading in row 1', 'Keep row 1 as it is, in English'],
      ['Type written as “paid” or “sold”', 'Income or Expense'],
      ['An amount in another currency, such as $120', 'The amount in your business’s currency'],
      ['A date such as 03/04/2026, which could be March or April', '2026-04-03'],
      ['An empty Description or Category', 'Every dark column filled on every row'],
    ],
    limits: `Up to ${rows} rows and 4 MB per file. Possible duplicates of transactions you already have are shown in the preview before anything is saved.`,
    listTitle: 'Type',
    listMessage: 'Income for money in, Expense for money out.',
  },
  bg: {
    sheet: 'Транзакции',
    guide: 'Как да попълните',
    title: 'Как да попълните шаблона на Montra',
    intro:
      'Въведете транзакциите си в листа „Транзакции“, по една на ред, и импортирайте файла в Montra. Този лист никога не се импортира.',
    stepsTitle: '1  ·  Стъпки',
    steps: [
      'Отворете листа „Транзакции“. Оставете ред 1 точно както е: по тези заглавия Montra намира колоните ви. Те остават на английски.',
      'От ред 2 надолу въведете по една транзакция на ред. Попълнете всички тъмни колони; сивите може да останат празни.',
      'Запазете файла като Excel (.xlsx). CSV файл със същите заглавия също става.',
      'В Montra отворете Транзакции → Импорт, изберете „Шаблонът на Montra“ и файла, после „Качи и прегледай“.',
      'Проверете прегледа и потвърдете. Нищо не се записва, докато не потвърдите.',
    ],
    columnsTitle: '2  ·  Какво се пише във всяка колона',
    head: ['Колона', 'Задължителна', 'Какво да напишете', 'Пример'],
    yes: 'Да',
    no: 'Не',
    columns: {
      date: [
        'Денят на транзакцията. 2026-10-01 е най-ясно; 01.10.2026 и дати от Excel също стават.',
        '2026-10-01',
      ],
      type: [
        'Приход за постъпили пари, Разход за платени. Изберете от списъка в клетката.',
        'Разход',
      ],
      amount: [
        'Сумата без знак минус; видът казва накъде са парите. До два знака след десетичния знак, с точка или запетая.',
        '89.99',
      ],
      description: ['С кого е или за какво е.', 'Хостинг на сайта'],
      category: ['Ваша категория, написана всеки път еднакво, за да се събират сумите.', 'Софтуер'],
      currency: [
        'Оставете празно за валутата на бизнеса. Суми в друга валута не се импортират.',
        'EUR',
      ],
      externalId: [
        'Ваш номер, например на фактура или поръчка. Ред с номер, импортиран преди, се пропуска, така че файлът може спокойно да се импортира отново.',
        'INV-1042',
      ],
    },
    exampleTitle: '3  ·  Как изглежда попълнен лист',
    legendRequired: 'Тъмно заглавие: задължителна, попълва се на всеки ред',
    legendOptional: 'Сиво заглавие: по избор, може да остане празна',
    example: [
      ['2026-10-01', 'Приход', 1500, 'Поръчка на едро', 'Продажби', 'EUR', 'INV-1042'],
      ['2026-10-02', 'Разход', 89.99, 'Хостинг на сайта', 'Софтуер', '', ''],
      ['2026-10-03', 'Разход', 1200, 'Наем на склад', 'Наем', '', ''],
      ['2026-10-05', 'Приход', 64.5, 'Онлайн поръчка №1043', 'Продажби', '', 'ORD-1043'],
    ],
    exampleNote:
      'Зелено: постъпили пари. Червено: платени. Цветовете тук само обясняват; във вашия лист не са нужни.',
    mistakesTitle: '4  ·  Избягвайте',
    wrong: 'Не така',
    right: 'А така',
    mistakes: [
      [
        'Преименуване, превод или изтриване на заглавие в ред 1',
        'Ред 1 остава както е, на английски',
      ],
      ['Вид, написан като „платено“ или „продадено“', 'Приход или Разход'],
      ['Сума в друга валута, например $120', 'Сумата във валутата на бизнеса'],
      ['Дата като 03/04/2026, която може да е март или април', '2026-04-03'],
      ['Празно описание или категория', 'Всички тъмни колони попълнени на всеки ред'],
    ],
    limits: `До ${IMPORT_MAX_ROWS.toLocaleString('bg-BG')} реда и 4 MB на файл. Възможните дубликати на транзакции, които вече имате, се показват в прегледа, преди нещо да се запише.`,
    listTitle: 'Вид',
    listMessage: 'Приход за постъпили пари, Разход за платени.',
  },
} as const;

const c = (value: string | number | null, style: number): StyledCell => ({ value, style });
/** A row spanning columns B to H (A is a margin), with its text in B. */
const span = (value: string, style: number): (StyledCell | null)[] => [
  null,
  c(value, style),
  ...Array.from({ length: 6 }, () => c(null, style)),
];

/** The Montra template workbook, its guide in `language`. */
export function templateWorkbook(language: TemplateLanguage): Buffer {
  const t = COPY[language];
  const headingStyle = (required: boolean) => (required ? S.required : S.optional);

  const transactions: StyledSheet = {
    name: t.sheet,
    rows: [MONTRA_TEMPLATE_COLUMNS.map((col) => c(col.header, headingStyle(col.required)))],
    widths: [14, 12, 12, 34, 18, 11, 16],
    heights: { 0: 24 },
    freezeFirstRow: true,
    lists: [
      {
        range: `B2:B${IMPORT_MAX_ROWS + 1}`,
        values: [t.example[0][1], t.example[1][1]],
        title: t.listTitle,
        message: t.listMessage,
      },
    ],
  };

  const guide: (StyledCell | null)[][] = [];
  const heights: Record<number, number> = {};
  const merges: string[] = [];
  const push = (row: (StyledCell | null)[], height?: number, merge?: string[]) => {
    const r = guide.push(row);
    if (height) heights[r - 1] = height;
    for (const range of merge ?? []) merges.push(range.replaceAll('#', String(r)));
  };
  const gap = (height = 10) => push([], height);

  gap(14);
  push(span(t.title, S.title), 32, ['B#:H#']);
  push(span(t.intro, S.intro), 34, ['B#:H#']);
  gap(14);

  push(span(t.stepsTitle, S.section), 24, ['B#:H#']);
  t.steps.forEach((step, i) => {
    push(
      [
        null,
        c(i + 1, S.stepNumber),
        ...Array.from({ length: 6 }, (_, j) => c(j === 0 ? step : null, S.stepText)),
      ],
      34,
      ['C#:H#'],
    );
  });
  gap(14);

  push(span(t.columnsTitle, S.section), 24, ['B#:H#']);
  push(
    [
      null,
      c(t.head[0], S.tableHead),
      c(t.head[1], S.tableHead),
      c(t.head[2], S.tableHead),
      c(null, S.tableHead),
      c(null, S.tableHead),
      c(t.head[3], S.tableHead),
      c(null, S.tableHead),
    ],
    22,
    ['D#:F#', 'G#:H#'],
  );
  for (const col of MONTRA_TEMPLATE_COLUMNS) {
    const [what, example] = t.columns[col.field];
    push(
      [
        null,
        // The heading as it looks on the Transactions sheet.
        c(col.header, headingStyle(col.required)),
        c(col.required ? t.yes : t.no, col.required ? S.cellBold : S.cellMuted),
        c(what, S.cell),
        c(null, S.cell),
        c(null, S.cell),
        c(example, S.cellMuted),
        c(null, S.cellMuted),
      ],
      what.length > 90 ? 48 : 34,
      ['D#:F#', 'G#:H#'],
    );
  }
  gap(14);

  push(span(t.exampleTitle, S.section), 24, ['B#:H#']);
  push([null, c(null, S.swatchRequired), c(t.legendRequired, S.plain)], 18, ['C#:H#']);
  push([null, c(null, S.swatchOptional), c(t.legendOptional, S.plain)], 18, ['C#:H#']);
  gap(8);
  push(
    [null, ...MONTRA_TEMPLATE_COLUMNS.map((col) => c(col.header, headingStyle(col.required)))],
    22,
  );
  t.example.forEach(([date, type, amount, description, category, currency, id], i) => {
    const income = i === 0 || i === 3;
    push(
      [
        null,
        c(date, S.exampleText),
        c(type, income ? S.income : S.expense),
        c(amount, S.exampleAmount),
        c(description, S.exampleText),
        c(category, S.exampleText),
        c(currency, S.exampleMuted),
        c(id, S.exampleMuted),
      ],
      20,
    );
  });
  push(span(t.exampleNote, S.note), 30, ['B#:H#']);
  gap(14);

  push(span(t.mistakesTitle, S.section), 24, ['B#:H#']);
  push(
    [
      null,
      c(`✗  ${t.wrong}`, S.tableHead),
      ...Array.from({ length: 3 }, () => c(null, S.tableHead)),
      c(`✓  ${t.right}`, S.tableHead),
      c(null, S.tableHead),
      c(null, S.tableHead),
    ],
    22,
    ['B#:E#', 'F#:H#'],
  );
  for (const [wrong, right] of t.mistakes) {
    push(
      [
        null,
        c(`✗  ${wrong}`, S.wrong),
        ...Array.from({ length: 3 }, () => c(null, S.wrong)),
        c(`✓  ${right}`, S.right),
        c(null, S.right),
        c(null, S.right),
      ],
      34,
      ['B#:E#', 'F#:H#'],
    );
  }
  gap(14);
  push(span(t.limits, S.intro), 34, ['B#:H#']);

  const howTo: StyledSheet = {
    name: t.guide,
    rows: guide,
    widths: [3, 14, 12, 12, 34, 18, 11, 16],
    heights,
    merges,
    showGridLines: false,
  };
  // Opens on the guide; the Transactions sheet stays first, the one the importer reads.
  return writeWorkbook([transactions, howTo], styles, { activeSheet: 1 });
}
