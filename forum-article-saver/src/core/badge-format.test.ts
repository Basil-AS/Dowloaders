import { describe, expect, it } from 'vitest';
import { badgeCount, badgeProgress, iconForBadgeColor, isOzonPage } from './badge-format';

describe('browser action badge', () => {
  it('counts unique captured products without overflow or invalid numbers', () => {
    expect(badgeCount(0)).toBe('0');
    expect(badgeCount(12)).toBe('12');
    expect(badgeCount(10000)).toBe('9999+');
    expect(badgeCount(-4)).toBe('0');
    expect(badgeCount(Number.NaN)).toBe('0');
  });
  it('shows completion percent, bounded to 0..100', () => {
    expect(badgeProgress(1, 4)).toBe('25%');
    expect(badgeProgress(49, 100)).toBe('49%');
    expect(badgeProgress(100, 100)).toBe('100%');
    expect(badgeProgress(110, 100)).toBe('100%');
    expect(badgeProgress(-1, 100)).toBe('0%');
    expect(badgeProgress(0, 0)).toBe('…');
  });
  it('isolates Ozon pages from unrelated export progress', () => {
    expect(isOzonPage('https://www.ozon.ru/product/a-123/')).toBe(true);
    expect(isOzonPage('https://ozon.ru/product/a-123/')).toBe(true);
    expect(isOzonPage('https://4pda.to/forum/index.php')).toBe(false);
    expect(isOzonPage('https://ozon.ru.evil.test/')).toBe(false);
    expect(isOzonPage('about:blank')).toBe(false);
  });
  it('maps badge colors and symbols to live toolbar icon states', () => {
    expect(iconForBadgeColor('#0b7a6f', '50%')).toBe('active');
    expect(iconForBadgeColor('#c47c15', '||')).toBe('paused');
    expect(iconForBadgeColor('#b3261e', '!')).toBe('error');
    expect(iconForBadgeColor('#737373', '■')).toBe('default');
    expect(iconForBadgeColor('#0f8a5f', '✓')).toBe('default');
  });
});
