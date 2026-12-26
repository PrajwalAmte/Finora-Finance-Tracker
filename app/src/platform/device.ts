/** Running from its own icon rather than in a browser tab. */
export function isStandalone(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
}

/** iPadOS calls itself a Mac, but a Mac has no touch screen. */
const isIpad = () => /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export function isIos(): boolean {
  return isIpad() || /iPhone|iPod/.test(navigator.userAgent);
}

/** What to call the thing Finora runs on in "stored on this …". Says "device" on a computer. */
export function deviceWord(): 'phone' | 'tablet' | 'device' {
  const ua = navigator.userAgent;
  if (isIpad() || (/Android/.test(ua) && !/Mobile/.test(ua))) return 'tablet';
  return /iPhone|iPod|Android/.test(ua) ? 'phone' : 'device';
}

/** Calls the handler with false when the app is hidden and true when it is shown again. */
export function onAppState(handler: (active: boolean) => void): () => void {
  const listener = () => handler(document.visibilityState === 'visible');
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
}

// ── Storage ──────────────────────────────────────────────────────────────────

/** Ask the browser not to clear the vault when the device runs low on space. */
export async function requestPersistentStorage(): Promise<void> {
  try {
    if (!(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // Not supported here. Settings shows whether storage is protected.
  }
}

export async function storageStatus(): Promise<{ persisted: boolean; usage?: number }> {
  const [persisted, estimate] = await Promise.all([
    navigator.storage?.persisted?.().catch(() => false) ?? false,
    navigator.storage?.estimate?.().catch(() => undefined),
  ]);
  return { persisted, usage: estimate?.usage };
}

// ── Files in and out ─────────────────────────────────────────────────────────

interface PickedFile {
  name: string;
  mimeType: string;
  bytes: Uint8Array<ArrayBuffer>;
}

const EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-excel': '.xls',
  'text/csv': '.csv',
  'text/comma-separated-values': '.csv',
};

let openPicker: HTMLInputElement | null = null;

/**
 * Let the person choose a file. The dialog opens in the same tick as the tap, because Safari refuses
 * it otherwise. It ends only when a file is chosen or the browser reports a cancel, so a PDF that is
 * still downloading from iCloud is not dropped.
 */
export function pickFile(types: string[]): Promise<PickedFile | null> {
  openPicker?.remove();
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = false;
    // MIME types and extensions together: some phones' pickers only honour one of them.
    input.accept = types.includes('*/*') ? '' : [...new Set([...types, ...types.map(t => EXTENSIONS[t]).filter(Boolean)])].join(',');
    input.style.display = 'none';
    document.body.appendChild(input);
    openPicker = input;
    const finish = () => {
      input.remove();
      if (openPicker === input) openPicker = null;
    };
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      finish();
      if (!file) return resolve(null);
      try {
        resolve({ name: file.name, mimeType: file.type, bytes: new Uint8Array(await file.arrayBuffer()) });
      } catch (e) {
        reject(e);
      }
    }, { once: true });
    input.addEventListener('cancel', () => { finish(); resolve(null); }, { once: true });
    input.click();
  });
}

/** Phones get the share sheet (save to Files or Drive, send to another phone); computers get a download. */
export async function shareFile(fileName: string, data: Uint8Array | string, mimeType: string, title: string): Promise<void> {
  const blob = new Blob([typeof data === 'string' ? data : new Uint8Array(data)], { type: mimeType });
  const file = new File([blob], fileName, { type: mimeType });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      // Refused, usually because preparing the file took too long after the tap. Download it instead.
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
