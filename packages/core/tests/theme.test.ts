import { describe, it, expect, vi } from 'vitest';
import { detectInheritedTheme, parseColor, calculateLuminance } from '../src/theme';

describe('detectInheritedTheme', () => {
  it('parses rgb and rgba colors properly', () => {
    expect(parseColor('rgb(255, 255, 255)')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor('rgba(10, 20, 30, 0.5)')).toEqual({ r: 10, g: 20, b: 30, a: 0.5 });
    expect(parseColor('rgba(0, 0, 0, 0)')).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(parseColor('transparent')).toBeNull();
    expect(parseColor('inherit')).toBeNull();
    expect(parseColor('#ffffff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
  });

  it('calculates standard relative luminance correctly', () => {
    const whiteLum = calculateLuminance(255, 255, 255);
    const blackLum = calculateLuminance(0, 0, 0);
    expect(whiteLum).toBeCloseTo(255);
    expect(blackLum).toBe(0);
  });

  it('detects theme from explicit dark/light classes', () => {
    const mockDoc = {
      documentElement: {
        classList: { contains: (c: string) => c === 'dark' },
        getAttribute: () => null,
      },
      body: {
        classList: { contains: () => false },
        getAttribute: () => null,
      },
    } as unknown as Document;

    expect(detectInheritedTheme(mockDoc)).toBe('dark');
  });

  it('detects theme from data-theme attributes', () => {
    const mockDoc = {
      documentElement: {
        classList: { contains: () => false },
        getAttribute: (attr: string) => (attr === 'data-theme' ? 'light' : null),
      },
      body: {
        classList: { contains: () => false },
        getAttribute: () => null,
      },
    } as unknown as Document;

    expect(detectInheritedTheme(mockDoc)).toBe('light');
  });

  it('transparent background safeguard: avoids false dark when background is rgba(0,0,0,0)', () => {
    const mockDoc = {
      documentElement: {
        classList: { contains: () => false },
        getAttribute: () => null,
      },
      body: {
        classList: { contains: () => false },
        getAttribute: () => null,
      },
      defaultView: {
        getComputedStyle: () => ({
          backgroundColor: 'rgba(0, 0, 0, 0)',
        }),
        matchMedia: vi.fn().mockReturnValue({ matches: false }), // OS is light mode
      },
    } as unknown as Document;

    // Must NOT return 'dark' just because rgba(0,0,0,0) has R=0,G=0,B=0!
    expect(detectInheritedTheme(mockDoc)).toBe('light');
  });

  it('detects dark theme when computed background is dark', () => {
    const mockDoc = {
      documentElement: {
        classList: { contains: () => false },
        getAttribute: () => null,
      },
      body: {
        classList: { contains: () => false },
        getAttribute: () => null,
      },
      defaultView: {
        getComputedStyle: () => ({
          backgroundColor: 'rgb(24, 24, 27)', // zinc-900
        }),
        matchMedia: vi.fn().mockReturnValue({ matches: false }),
      },
    } as unknown as Document;

    expect(detectInheritedTheme(mockDoc)).toBe('dark');
  });

  it('detects light theme when computed background is light', () => {
    const mockDoc = {
      documentElement: {
        classList: { contains: () => false },
        getAttribute: () => null,
      },
      body: {
        classList: { contains: () => false },
        getAttribute: () => null,
      },
      defaultView: {
        getComputedStyle: () => ({
          backgroundColor: 'rgb(255, 255, 255)',
        }),
        matchMedia: vi.fn().mockReturnValue({ matches: true }),
      },
    } as unknown as Document;

    expect(detectInheritedTheme(mockDoc)).toBe('light');
  });

  it('a visible background wins over a stale .dark class (spec: background first)', () => {
    const mockDoc = {
      documentElement: {
        classList: { contains: (c: string) => c === 'dark' },
        getAttribute: () => null,
      },
      body: {
        classList: { contains: () => false },
        getAttribute: () => null,
      },
      defaultView: {
        getComputedStyle: () => ({ backgroundColor: 'rgb(255, 255, 255)' }),
        matchMedia: vi.fn().mockReturnValue({ matches: true }),
      },
    } as unknown as Document;

    expect(detectInheritedTheme(mockDoc)).toBe('light');
  });
});
