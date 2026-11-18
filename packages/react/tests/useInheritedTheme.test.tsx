import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { useInheritedTheme } from '../src/useInheritedTheme';

describe('useInheritedTheme', () => {
  it('returns dark by default when doc has dark class', () => {
    document.documentElement.className = 'dark';
    const { result } = renderHook(() => useInheritedTheme());
    expect(result.current).toBe('dark');
  });

  it('updates when documentElement class changes to light', async () => {
    document.documentElement.className = 'dark';
    const { result } = renderHook(() => useInheritedTheme());
    expect(result.current).toBe('dark');

    act(() => {
      document.documentElement.className = 'light';
    });

    // Wait for MutationObserver to fire
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(result.current).toBe('light');
  });

  it('renders a fixed theme on the server (no hydration mismatch from reading document)', () => {
    document.documentElement.className = 'light';
    const Probe = () => <span>{useInheritedTheme()}</span>;
    expect(renderToString(<Probe />)).toContain('dark');
    document.documentElement.className = '';
  });
});
