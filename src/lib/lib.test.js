import { describe, it, expect } from 'vitest';
import { classify } from './pagasa';
import { status } from './passability';
import { hav, sample } from './geo';

describe('classify (PAGASA tiers)', () => {
  it('uses mm/hr and 3-hour thresholds', () => {
    expect([classify(0, 0), classify(7.5, 0), classify(15, 0), classify(31, 0)]).toEqual([0, 1, 2, 3]);
    expect([classify(0, 15), classify(0, 30), classify(0, 66)]).toEqual([1, 2, 3]);
  });
});
describe('passability matrix', () => {
  it('matches the spec', () => {
    expect(status('gutter', 'ped')).toBe('caution');
    expect(status('gutter', 'sedan')).toBe('ok');
    expect(status('knee', 'suv')).toBe('caution');
    expect(status('knee', 'sedan')).toBe('blocked');
    for (const m of ['ped', 'moto', 'sedan', 'suv']) expect(status('chest', m)).toBe('blocked');
  });
});
describe('geo', () => {
  it('hav ≈ 111 km per degree of latitude', () => expect(hav([14, 121], [15, 121]) / 1000).toBeCloseTo(111.2, 0));
  it('sample returns n points incl. endpoints', () => {
    const s = sample(Array.from({ length: 100 }, (_, i) => [i, 0]), 20);
    expect(s).toHaveLength(20); expect(s[0][0]).toBe(0); expect(s[19][0]).toBe(99);
  });
});
