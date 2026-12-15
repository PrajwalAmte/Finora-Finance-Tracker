import { isNative } from './device';
import { fromB64, randomBytes, toB64 } from '../vault/crypto';

type Bytes = Uint8Array<ArrayBuffer>;

/**
 * Face ID / fingerprint unlock for the web app, built on a passkey with the WebAuthn PRF extension.
 *
 * The passkey never leaves iCloud Keychain / Google Password Manager. Asked with a fixed salt, it
 * returns the same 32 secret bytes after every successful Face ID or fingerprint check, and Finora
 * uses those bytes to unwrap a copy of the vault's data key. Nothing is sent to any server: the
 * "challenge" is random because no one verifies the signature; only the PRF output matters.
 *
 * Supported: iOS/iPadOS 18+ Safari (iCloud Keychain), Android Chrome with Google Password Manager,
 * current desktop Chrome and Safari. Elsewhere `passkeySupport()` says no and the passphrase is used.
 */

interface PrfResults { enabled?: boolean; results?: { first?: BufferSource } }
interface PrfCapabilities { getClientCapabilities?: () => Promise<Record<string, boolean>> }

export class PasskeyCancelled extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'PasskeyCancelled';
  }
}

export class PasskeyUnsupported extends Error {
  constructor() {
    super('This device or browser cannot use a passkey to unlock Finora. Use your passphrase.');
    this.name = 'PasskeyUnsupported';
  }
}

/** True when this browser can probably do it. The real test is registering a passkey. */
export async function passkeySupport(): Promise<boolean> {
  if (isNative() || typeof window === 'undefined' || !window.PublicKeyCredential || !window.isSecureContext) return false;
  try {
    if (!(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())) return false;
    const caps = await (PublicKeyCredential as unknown as PrfCapabilities).getClientCapabilities?.();
    // Browsers that report capabilities say exactly whether PRF works; older ones get the benefit of the doubt.
    return caps ? caps['extension:prf'] !== false : true;
  } catch {
    return false;
  }
}

function toBytes(v: BufferSource | undefined): Bytes | null {
  if (!v) return null;
  const view = v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  return new Uint8Array(view);
}

function cancelled(e: unknown): boolean {
  return e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'AbortError');
}

/** Ask the passkey for its PRF output for `salt`. Shows the Face ID / fingerprint prompt. */
export async function evaluatePasskey(credentialId: string, salt: string): Promise<Bytes> {
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.get({
      publicKey: {
        challenge: randomBytes(32),
        allowCredentials: [{ type: 'public-key', id: fromB64(credentialId) }],
        userVerification: 'required',
        timeout: 60_000,
        extensions: { prf: { eval: { first: fromB64(salt) } } } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    if (cancelled(e)) throw new PasskeyCancelled();
    throw e;
  }
  if (!cred) throw new PasskeyCancelled();
  const out = toBytes((cred.getClientExtensionResults() as { prf?: PrfResults }).prf?.results?.first);
  if (!out) throw new PasskeyUnsupported();
  return out;
}

/**
 * Create a passkey for this vault and return its id, the salt it is evaluated with, and the secret.
 * Some browsers only report PRF support at creation and give the output on the first sign-in, so
 * this may show the prompt twice.
 */
export async function registerPasskey(): Promise<{ credentialId: string; salt: string; secret: Bytes }> {
  const salt = toB64(randomBytes(32));
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.create({
      publicKey: {
        rp: { name: 'Finora' },
        user: { id: randomBytes(16), name: 'Finora vault', displayName: 'Finora vault' },
        challenge: randomBytes(32),
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', userVerification: 'required' },
        timeout: 60_000,
        extensions: { prf: { eval: { first: fromB64(salt) } } } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    if (cancelled(e)) throw new PasskeyCancelled();
    throw e;
  }
  if (!cred) throw new PasskeyCancelled();
  const credentialId = toB64(new Uint8Array(cred.rawId));
  const prf = (cred.getClientExtensionResults() as { prf?: PrfResults }).prf;
  if (prf?.enabled === false) throw new PasskeyUnsupported();
  const secret = toBytes(prf?.results?.first) ?? (await evaluatePasskey(credentialId, salt));
  return { credentialId, salt, secret };
}
