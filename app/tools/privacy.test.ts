import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** These back the claims on the "Where your data is" screen. If one fails, fix the code or the screen. */
describe('privacy promises', () => {
  const app = join(__dirname, '..');
  const files = readdirSync(join(app, 'src'), { recursive: true, encoding: 'utf8' }).filter(f => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));

  it('makes network requests only through net.ts, so none can go unlisted', () => {
    const direct = /\bfetch\(|XMLHttpRequest|sendBeacon|new (WebSocket|EventSource)\b/;
    expect(files.length).toBeGreaterThan(50);
    expect(files.filter(f => direct.test(readFileSync(join(app, 'src', f), 'utf8')))).toEqual([join('platform', 'net.ts')]);
  });

  it('lets the browser connect only to the services the screen names', () => {
    const html = readFileSync(join(app, 'index.html'), 'utf8');
    const allowed = html.match(/connect-src ([^;]+)/)![1].trim().split(/\s+/);
    expect(allowed).toEqual(["'self'", 'https://www.googleapis.com', 'https://api.dropboxapi.com', 'https://content.dropboxapi.com']);
  });
});
