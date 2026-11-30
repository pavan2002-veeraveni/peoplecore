import { describe, expect, it } from 'vitest';
import { formatCurrency, formatDate } from '@/lib/utils';

describe('Frontend formatters', () => {
  it('formats currency strings accurately', () => {
    expect(formatCurrency('8400.50', 'USD')).toBe('$8,400.50');
    expect(formatCurrency(0, 'USD')).toBe('$0.00');
  });

  it('formats ISO date strings safely', () => {
    expect(formatDate('2026-11-30T10:00:00.000Z')).toBe('2026-11-30');
    expect(formatDate(null)).toBe('—');
  });
});
