type ThemeSetting = 'system' | 'light' | 'dark';

function systemDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}

/** Apply the theme to <html>; Tailwind's `dark:` variants key off the class. */
export function applyTheme(setting: ThemeSetting): void {
  const dark = setting === 'dark' || (setting === 'system' && systemDark());
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0b0b12' : '#f6f6fa');
}
