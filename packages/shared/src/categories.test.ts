import { describe, expect, it } from 'vitest';
import { similarCategories } from './categories';

describe('similarCategories', () => {
  it('groups names that are the same category written another way', () => {
    expect(
      similarCategories(['Shipping', 'shipping costs', 'Shiping', 'Sales', 'Ads', 'Ad']),
    ).toEqual([
      ['Ads', 'Ad'],
      ['Shipping', 'shipping costs', 'Shiping'],
    ]);
  });

  it('keeps different categories apart, however alike they start', () => {
    expect(
      similarCategories(['Bank fees', 'Banking', 'Rent', 'Rental income', 'Tax', 'Taxi']),
    ).toEqual([]);
  });

  it('reads Bulgarian names too', () => {
    expect(similarCategories(['Доставка', 'доставки', 'Реклама'])).toEqual([
      ['Доставка', 'доставки'],
    ]);
  });
});
