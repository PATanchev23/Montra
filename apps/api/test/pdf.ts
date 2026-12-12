/*
 * A minimal PDF writer for tests: text placed at given positions in
 * Helvetica, one array of texts per page. Enough to stand in for a bank's
 * statement without committing anyone's real one.
 */

export interface PdfText {
  x: number;
  y: number;
  size: number;
  text: string;
}

/** PDF string escaping, with € as WinAnsi's 0x80. */
const pdfString = (text: string) =>
  `(${text.replace(/[\\()]/g, (c) => `\\${c}`).replace(/€/g, '\x80')})`;

export function makePdf(pages: PdfText[][]): Buffer {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body);

  const pageIds = pages.map((_, i) => 4 + i * 2);
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`,
  );
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  for (const [i, texts] of pages.entries()) {
    const content = texts
      .map(
        ({ x, y, size, text }) => `BT /F1 ${size} Tf 1 0 0 1 ${x} ${y} Tm ${pdfString(text)} Tj ET`,
      )
      .join('\n');
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageIds[i]! + 1} 0 R >>`,
    );
    add(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`);
  }

  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

const BODY = 8.3;
const DETAIL = 4.5;
const COLUMNS = { date: 42.7, description: 124.8, out: 335.1, in: 417.1, balance: 526.3 };

export interface StatementRow {
  date: string;
  description: string;
  out?: string;
  in?: string;
  balance: string;
  details?: string[];
}

/**
 * A statement laid out like Revolut's personal PDF (as of December 2026):
 * a pending table without a balance column, then the account's
 * transactions, `perPage` to a page with the header repeated.
 */
export function revolutStatementPdf({
  currency = 'EUR',
  pending = [],
  rows,
  perPage = 5,
  footer = true,
}: {
  currency?: string;
  pending?: Omit<StatementRow, 'balance'>[];
  rows: StatementRow[];
  perPage?: number;
  footer?: boolean;
}): Buffer {
  const pageTop = (): PdfText[] => [
    { x: 417.9, y: 756.8, size: 20.6, text: `${currency} Statement` },
    { x: 459.4, y: 743.7, size: BODY, text: 'Generated on Dec 5, 2026' },
    { x: 489.9, y: 731.3, size: BODY, text: 'Revolut Bank UAB' },
  ];
  const header = (y: number, balance = true): PdfText[] => [
    { x: COLUMNS.date, y, size: BODY, text: balance ? 'Date' : 'Start date' },
    { x: COLUMNS.description, y, size: BODY, text: 'Description' },
    { x: COLUMNS.out, y, size: BODY, text: 'Money out' },
    { x: COLUMNS.in, y, size: BODY, text: 'Money in' },
    ...(balance ? [{ x: COLUMNS.balance, y, size: BODY, text: 'Balance' }] : []),
  ];
  const row = (y: number, r: Omit<StatementRow, 'balance'> & { balance?: string }) => {
    const texts: PdfText[] = [
      { x: COLUMNS.date, y, size: BODY, text: r.date },
      { x: COLUMNS.description, y, size: BODY, text: r.description },
    ];
    if (r.out) texts.push({ x: COLUMNS.out, y, size: BODY, text: r.out });
    if (r.in) texts.push({ x: COLUMNS.in, y, size: BODY, text: r.in });
    // Right-aligned under "Balance", as Revolut prints it.
    if (r.balance) {
      const right = COLUMNS.balance + 29.5;
      texts.push({ x: right - r.balance.length * 4.3, y, size: BODY, text: r.balance });
    }
    (r.details ?? []).forEach((detail, i) =>
      texts.push({ x: COLUMNS.description, y: y - 7.3 - i * 5.2, size: DETAIL, text: detail }),
    );
    return texts;
  };
  const footerOf = (page: number, of: number): PdfText[] =>
    footer
      ? [
          { x: 85.4, y: 92.3, size: BODY, text: 'Report lost or stolen card' },
          { x: 39.7, y: 47.8, size: BODY, text: '© 2026 Revolut Bank UAB' },
          { x: 513.9, y: 47.8, size: BODY, text: 'Page' },
          { x: 534.6, y: 47.8, size: BODY, text: String(page) },
          { x: 541.3, y: 47.8, size: BODY, text: 'of' },
          { x: 551, y: 47.8, size: BODY, text: String(of) },
        ]
      : [];

  const chunks: StatementRow[][] = [];
  for (let i = 0; i < rows.length; i += perPage) chunks.push(rows.slice(i, i + perPage));
  if (chunks.length === 0) chunks.push([]);

  return makePdf(
    chunks.map((chunk, index) => {
      const texts = pageTop();
      let y = 690;
      if (index === 0) {
        texts.push({ x: 39.7, y: 586.6, size: 12.4, text: 'Balance summary' });
        y = 450;
        if (pending.length > 0) {
          texts.push({
            x: 39.7,
            y,
            size: 12.4,
            text: 'Pending from December 1, 2026 to December 5, 2026',
          });
          y -= 26;
          texts.push(...header(y, false));
          for (const p of pending) {
            y -= 19;
            texts.push(...row(y, p));
            y -= 10;
          }
          y -= 30;
        }
        texts.push({
          x: 39.7,
          y,
          size: 12.4,
          text: 'Account transactions from December 1, 2026 to December 5, 2026',
        });
        y -= 26;
      }
      texts.push(...header(y));
      for (const r of chunk) {
        y -= 19;
        texts.push(...row(y, r));
        y -= 10;
      }
      texts.push(...footerOf(index + 1, chunks.length));
      return texts;
    }),
  );
}
