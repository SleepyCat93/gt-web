import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { startOutboxSync } from '../api/client';

describe('startOutboxSync cleanup', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(window, 'setInterval').mockReturnValue(42 as unknown as ReturnType<typeof window.setInterval>);
    vi.spyOn(window, 'clearInterval').mockImplementation(() => undefined);
    vi.spyOn(window, 'addEventListener').mockImplementation(() => undefined);
    vi.spyOn(window, 'removeEventListener').mockImplementation(() => undefined);
    vi.spyOn(document, 'addEventListener').mockImplementation(() => undefined);
    vi.spyOn(document, 'removeEventListener').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('registers online/visibility/poll listeners and the returned cleanup removes them', () => {
    const onSent = vi.fn();
    const cleanup = startOutboxSync(onSent);
    expect(typeof cleanup).toBe('function');
    expect(window.addEventListener).toHaveBeenCalledWith('online', expect.any(Function));
    expect(document.addEventListener).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    expect(window.setInterval).toHaveBeenCalledWith(expect.any(Function), 20_000);

    cleanup();

    expect(window.clearInterval).toHaveBeenCalledWith(42);
    const onlineHandler = vi.mocked(window.addEventListener).mock.calls.find(([t]) => t === 'online')?.[1];
    const visibleHandler = vi.mocked(document.addEventListener).mock.calls.find(([t]) => t === 'visibilitychange')?.[1];
    expect(window.removeEventListener).toHaveBeenCalledWith('online', onlineHandler);
    expect(document.removeEventListener).toHaveBeenCalledWith('visibilitychange', visibleHandler);
  });
});
