import { afterEach, describe, expect, it, vi } from 'vitest';
import { getText, networkLog, request } from './net';

const note = { to: 'AMFI', why: 'Prices', sent: 'Nothing about you' };

afterEach(() => vi.unstubAllGlobals());

describe('network log', () => {
  it('lists each request with its purpose and outcome, newest first', async () => {
    vi.stubGlobal('fetch', async () => new Response('ok'));
    expect(await getText('/api/amfi', note)).toBe('ok');
    expect(networkLog()[0]).toMatchObject({ ...note, relayed: true, ok: true });

    vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
    await expect(request('https://example.com/x', { ...note, to: 'Other' })).rejects.toThrow('offline');
    expect(networkLog()[0]).toMatchObject({ to: 'Other', relayed: false, ok: false });
    expect(networkLog()[1]).toMatchObject({ to: 'AMFI', ok: true });
  });

  it('says who refused when a request fails', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 502 }));
    await expect(getText('/api/amfi', note)).rejects.toThrow('AMFI answered 502');
    expect(networkLog()[0].ok).toBe(false);
  });
});
