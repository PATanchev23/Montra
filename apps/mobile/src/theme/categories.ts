/*
 * Every category gets a face: its own icon on the website's quiet tile, so a
 * list reads at a glance before any figure does. Categories are the owner's
 * own words (English, Bulgarian, anything), so they are matched by the words
 * they contain; an unknown one gets a plain tag. Colour stays with the money.
 */

export type CategoryGlyph = { sf: string; md: string };

type Kind = { words: string[]; glyph: CategoryGlyph };

/** First match wins, so the narrower kinds come before the broad ones. */
const kinds: Kind[] = [
  {
    words: ['marketplace', 'amazon', 'emag', 'пазар'],
    glyph: { sf: 'storefront', md: 'storefront' },
  },
  {
    words: ['b2b', 'wholesale', 'invoice', 'едро', 'фирм'],
    glyph: { sf: 'briefcase', md: 'work' },
  },
  {
    words: [
      'sale',
      'store',
      'shop',
      'order',
      'revenue',
      'income',
      'продаж',
      'магазин',
      'поръч',
      'приход',
    ],
    glyph: { sf: 'bag', md: 'shopping-bag' },
  },
  {
    words: ['refund', 'return', 'възстан', 'връщ'],
    glyph: { sf: 'arrow.uturn.left', md: 'undo' },
  },
  {
    words: ['inventor', 'stock', 'supplier', 'goods', 'стока', 'стоки', 'налич', 'доставчик'],
    glyph: { sf: 'shippingbox', md: 'inventory-2' },
  },
  {
    words: ['advert', 'ads', 'marketing', 'campaign', 'реклам', 'маркетинг', 'кампан'],
    glyph: { sf: 'megaphone', md: 'campaign' },
  },
  {
    words: ['ship', 'deliver', 'courier', 'postage', 'logistic', 'доставк', 'куриер', 'транспорт'],
    glyph: { sf: 'truck.box', md: 'local-shipping' },
  },
  {
    words: ['payroll', 'salar', 'wage', 'staff', 'team', 'заплат', 'персонал', 'възнагр'],
    glyph: { sf: 'person.2', md: 'groups' },
  },
  {
    words: ['rent', 'office', 'lease', 'наем', 'офис'],
    glyph: { sf: 'house', md: 'home-work' },
  },
  {
    words: ['software', 'subscription', 'saas', 'tool', 'hosting', 'софтуер', 'абонамент'],
    glyph: { sf: 'laptopcomputer', md: 'computer' },
  },
  {
    words: ['fee', 'bank', 'commission', 'card', 'такс', 'комисион', 'банк'],
    glyph: { sf: 'creditcard', md: 'credit-card' },
  },
  {
    words: ['utilit', 'electric', 'power', 'water', 'internet', 'phone', 'ток', 'комунал', 'вода'],
    glyph: { sf: 'bolt', md: 'bolt' },
  },
  {
    words: ['tax', 'vat', 'данък', 'данъц', 'ддс', 'нап'],
    glyph: { sf: 'building.columns', md: 'account-balance' },
  },
  {
    words: ['insur', 'застрах'],
    glyph: { sf: 'shield', md: 'shield' },
  },
];

const fallbackGlyph: CategoryGlyph = { sf: 'tag', md: 'sell' };
const cache = new Map<string, { glyph: CategoryGlyph }>();

/** The icon for a category name; the same name always gets the same face. */
export function categoryLook(category: string) {
  const key = category.trim().toLocaleLowerCase();
  const known = cache.get(key);
  if (known) return known;
  const words = key.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  // Whole-word starts, so "Rent" matches but "Current account" does not.
  const kind = kinds.find((k) => k.words.some((w) => words.some((word) => word.startsWith(w))));
  const look = { glyph: kind ? kind.glyph : fallbackGlyph };
  cache.set(key, look);
  return look;
}
