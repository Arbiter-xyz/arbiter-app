import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import en from './i18n/en.js';
import ar from './i18n/ar.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

describe('stake amount input label (#745)', () => {
  it('gives every #stake-input an accessible name mentioning stake and USDC', () => {
    const inputs = [...html.matchAll(/<input\b[^>]*\bid=["']stake-input["'][^>]*>/g)].map((m) => m[0]);
    expect(inputs.length).toBeGreaterThan(0);

    const label = /<label\b[^>]*\bfor=["']stake-input["'][^>]*>([\s\S]*?)<\/label>/i.exec(html)?.[1] ?? '';
    for (const input of inputs) {
      const ariaLabel = /\baria-label=["']([^"']*)["']/i.exec(input)?.[1] ?? '';
      const name = ariaLabel || label.replace(/<[^>]+>/g, '').trim();
      expect(name).toMatch(/stake/i);
      expect(name).toContain('USDC');
    }
  });

  it('translates the stake amount label in Arabic', () => {
    expect(en['earnings.amount']).toMatch(/stake/i);
    expect(en['earnings.amount']).toContain('USDC');
    expect(ar['earnings.amount']).toContain('USDC');
    expect(ar['earnings.amount']).not.toBe(en['earnings.amount']);
    expect(ar['earnings.amount']).toMatch(/[\u0600-\u06FF]/);
  });
});
