import { MailMessage } from '../types/mail';

const STORAGE_PREFIX = 'interact-mail-privkey-';

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function sha256Hex(input: string | ArrayBuffer): Promise<string> {
  const data = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function formatFingerprint(hex: string): string {
  return (hex.slice(0, 32).toUpperCase().match(/.{1,4}/g) || []).join(':');
}

export interface GeneratedIdentityKeys {
  publicKeySpki: string;
  privateKeyPkcs8: string;
  keyFingerprint: string;
}

export async function generateIdentityKeyPair(): Promise<GeneratedIdentityKeys> {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'RSA-OAEP',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['encrypt', 'decrypt']
  );

  const spki = await crypto.subtle.exportKey('spki', keyPair.publicKey);
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', keyPair.privateKey);
  const fingerprintHex = await sha256Hex(spki);

  return {
    publicKeySpki: arrayBufferToBase64(spki),
    privateKeyPkcs8: arrayBufferToBase64(pkcs8),
    keyFingerprint: formatFingerprint(fingerprintHex),
  };
}

export function savePrivateKeyLocally(uid: string, privateKeyPkcs8: string): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${uid}`, privateKeyPkcs8);
  } catch {
    // Ignore storage quota exceptions gracefully
  }
}

export function loadPrivateKeyLocally(uid: string): string | null {
  try {
    return localStorage.getItem(`${STORAGE_PREFIX}${uid}`);
  } catch {
    return null;
  }
}

export interface HybridEncryptedPayload {
  ciphertext: string;
  encryptedKey: string;
  iv: string;
}

/**
 * Encrypts plaintext using a fresh AES-GCM 256-bit key, then wraps that key
 * with the recipient's RSA-OAEP 2048-bit public key (SPKI base64).
 */
export async function encryptHybridMessage(
  plaintext: string,
  recipientPublicKeySpki: string
): Promise<HybridEncryptedPayload> {
  const publicKey = await crypto.subtle.importKey(
    'spki',
    base64ToArrayBuffer(recipientPublicKeySpki),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt']
  );

  const aesKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encodedText = new TextEncoder().encode(plaintext);

  const ciphertextBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, encodedText);
  const rawAesKey = await crypto.subtle.exportKey('raw', aesKey);
  const wrappedKeyBuffer = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, publicKey, rawAesKey);

  return {
    ciphertext: arrayBufferToBase64(ciphertextBuffer),
    encryptedKey: arrayBufferToBase64(wrappedKeyBuffer),
    iv: arrayBufferToBase64(iv.buffer),
  };
}

export async function decryptHybridMessage(
  ciphertext: string,
  encryptedKey: string,
  ivBase64: string,
  uid: string
): Promise<string | null> {
  const privateKeyPkcs8 = loadPrivateKeyLocally(uid);
  if (!privateKeyPkcs8) return null;

  try {
    const privateKey = await crypto.subtle.importKey(
      'pkcs8',
      base64ToArrayBuffer(privateKeyPkcs8),
      { name: 'RSA-OAEP', hash: 'SHA-256' },
      false,
      ['decrypt']
    );

    const rawAesKey = await crypto.subtle.decrypt(
      { name: 'RSA-OAEP' },
      privateKey,
      base64ToArrayBuffer(encryptedKey)
    );

    const aesKey = await crypto.subtle.importKey('raw', rawAesKey, { name: 'AES-GCM' }, false, ['decrypt']);
    const decryptedBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(base64ToArrayBuffer(ivBase64)) },
      aesKey,
      base64ToArrayBuffer(ciphertext)
    );

    return new TextDecoder().decode(decryptedBuffer);
  } catch {
    return null;
  }
}

export async function encryptVaultBackup(jsonContent: string, passphrase: string): Promise<{ payload: string; checksum: string }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  const derivedKey = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );

  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    derivedKey,
    new TextEncoder().encode(jsonContent)
  );

  const envelope = JSON.stringify(
    {
      format: 'interact-mail-vault-v1',
      kdf: 'PBKDF2-SHA256-100000',
      cipher: 'AES-GCM-256',
      exportedAt: new Date().toISOString(),
      salt: arrayBufferToBase64(salt.buffer),
      iv: arrayBufferToBase64(iv.buffer),
      data: arrayBufferToBase64(cipherBuffer),
    },
    null,
    2
  );

  const checksum = (await sha256Hex(envelope)).slice(0, 32);
  return { payload: envelope, checksum };
}

export function generateApiSecret(): { rawKey: string; prefix: string } {
  const randomBytes = crypto.getRandomValues(new Uint8Array(24));
  const body = Array.from(randomBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const rawKey = `im_live_${body}`;
  return { rawKey, prefix: rawKey.slice(0, 14) };
}

export function buildEmlExport(message: MailMessage, bodyText: string): string {
  const dateStr = message.createdAt ? message.createdAt.toDate().toUTCString() : new Date().toUTCString();
  const headers = [
    `From: ${message.senderName} <${message.senderAddress}>`,
    `To: ${message.recipientAddress}`,
    message.ccAddress ? `Cc: ${message.ccAddress}` : '',
    `Subject: ${message.subject}`,
    `Date: ${dateStr}`,
    `Message-ID: <${message.id}@interact.mail>`,
    `X-Interact-Encryption: ${message.encryptionAlgo}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
  ]
    .filter(Boolean)
    .join('\r\n');

  return `${headers}\r\n\r\n${bodyText}\r\n`;
}

export function triggerFileDownload(filename: string, content: string, mimeType = 'application/octet-stream'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
