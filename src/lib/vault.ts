import { isValidPin4 } from '../domain/domain';

export const MAX_VAULT_PIN_ATTEMPTS = 5;

const VAULT_STORAGE_PREFIX = 'appforge_cf_vault_v1_';
const IDB_NAME = 'appforge_secure_vault';
const IDB_VERSION = 1;
const IDB_STORE = 'bio_keys';

export interface VaultSecretPayload {
  mode: 'bearer' | 'owner_master';
  bearerToken: string;
  ownerToken: string;
  installationId: string;
  workerUrl: string;
}

interface StoredBiometricEnvelope {
  credIdB64: string;
  ivB64: string;
  cipherB64: string;
  createdAt: string;
}

interface StoredVaultRecord {
  version: 1;
  mode: 'bearer' | 'owner_master';
  updatedAt: string;
  failedAttempts: number;
  maxAttempts: number;
  pinSaltB64: string;
  pinIvB64: string;
  pinCipherB64: string;
  biometric?: StoredBiometricEnvelope;
}

export interface VaultMeta {
  hasVault: boolean;
  mode?: 'bearer' | 'owner_master';
  hasBiometric: boolean;
  failedAttempts: number;
  maxAttempts: number;
  updatedAt?: string;
  biometricCreatedAt?: string;
}

export interface BiometricCapabilities {
  webAuthnSupported: boolean;
  platformAvailable: boolean;
  cryptoSupported: boolean;
  indexedDbSupported: boolean;
  ready: boolean;
  reason?: string;
}

export class VaultError extends Error {
  wiped?: boolean;
  remainingAttempts?: number;
  constructor(message: string, opts?: { wiped?: boolean; remainingAttempts?: number }) {
    super(message);
    this.name = 'VaultError';
    this.wiped = opts?.wiped;
    this.remainingAttempts = opts?.remainingAttempts;
  }
}

function vaultKey(uid: string): string {
  return `${VAULT_STORAGE_PREFIX}${uid}`;
}

function toB64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromB64(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function assertCryptoReady() {
  if (typeof window === 'undefined' || !window.crypto?.subtle || !window.crypto?.getRandomValues) {
    throw new VaultError('WebCrypto est requis pour chiffrer les jetons (HTTPS ou localhost).');
  }
}

function readStoredVault(uid: string): StoredVaultRecord | null {
  if (!uid || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(vaultKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredVaultRecord>;
    if (
      parsed.version !== 1 ||
      !parsed.pinSaltB64 ||
      !parsed.pinIvB64 ||
      !parsed.pinCipherB64 ||
      (parsed.mode !== 'bearer' && parsed.mode !== 'owner_master')
    ) {
      return null;
    }
    return {
      version: 1,
      mode: parsed.mode,
      updatedAt: String(parsed.updatedAt || ''),
      failedAttempts: Number(parsed.failedAttempts) || 0,
      maxAttempts: Number(parsed.maxAttempts) || MAX_VAULT_PIN_ATTEMPTS,
      pinSaltB64: parsed.pinSaltB64,
      pinIvB64: parsed.pinIvB64,
      pinCipherB64: parsed.pinCipherB64,
      biometric: parsed.biometric,
    };
  } catch {
    return null;
  }
}

function writeStoredVault(uid: string, record: StoredVaultRecord) {
  localStorage.setItem(vaultKey(uid), JSON.stringify(record));
}

async function derivePinAesKey(pin: string, salt: Uint8Array): Promise<CryptoKey> {
  assertCryptoReady();
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(pin),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 210000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptPayload(key: CryptoKey, payload: VaultSecretPayload): Promise<{ ivB64: string; cipherB64: string }> {
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuf = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    encoded as BufferSource
  );
  return {
    ivB64: toB64(iv),
    cipherB64: toB64(new Uint8Array(cipherBuf)),
  };
}

async function decryptPayload(key: CryptoKey, ivB64: string, cipherB64: string): Promise<VaultSecretPayload> {
  const iv = fromB64(ivB64);
  const cipher = fromB64(cipherB64);
  const plainBuf = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    cipher as BufferSource
  );
  const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as VaultSecretPayload;
  if (!parsed || (parsed.mode !== 'bearer' && parsed.mode !== 'owner_master')) {
    throw new VaultError('Contenu du coffre chiffré invalide.');
  }
  return parsed;
}

// ---------- IndexedDB non-extractable CryptoKey storage ----------
function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new VaultError('IndexedDB indisponible dans ce navigateur.'));
      return;
    }
    const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(new VaultError('Impossible d’ouvrir le stockage sécurisé IndexedDB.'));
  });
}

async function idbPutKey(uid: string, key: CryptoKey): Promise<void> {
  const db = await openVaultDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(key, uid);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(new VaultError('Échec d’enregistrement de la clé biométrique.'));
    });
  } finally {
    db.close();
  }
}

async function idbGetKey(uid: string): Promise<CryptoKey | null> {
  const db = await openVaultDb();
  try {
    return await new Promise<CryptoKey | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(uid);
      req.onsuccess = () => resolve((req.result as CryptoKey | undefined) || null);
      req.onerror = () => reject(new VaultError('Impossible de lire la clé biométrique.'));
    });
  } finally {
    db.close();
  }
}

async function idbDeleteKey(uid: string): Promise<void> {
  if (typeof window === 'undefined' || !window.indexedDB) return;
  try {
    const db = await openVaultDb();
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(uid);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore cleanup failures
  }
}

// ---------- Public Vault API ----------
export function getVaultMeta(uid: string): VaultMeta {
  const rec = readStoredVault(uid);
  if (!rec) {
    return {
      hasVault: false,
      hasBiometric: false,
      failedAttempts: 0,
      maxAttempts: MAX_VAULT_PIN_ATTEMPTS,
    };
  }
  return {
    hasVault: true,
    mode: rec.mode,
    hasBiometric: Boolean(rec.biometric?.credIdB64 && rec.biometric?.cipherB64),
    failedAttempts: rec.failedAttempts,
    maxAttempts: rec.maxAttempts,
    updatedAt: rec.updatedAt,
    biometricCreatedAt: rec.biometric?.createdAt,
  };
}

export async function getBiometricCapabilities(): Promise<BiometricCapabilities> {
  const cryptoSupported = typeof window !== 'undefined' && Boolean(window.crypto?.subtle);
  const indexedDbSupported = typeof window !== 'undefined' && Boolean(window.indexedDB);
  const webAuthnSupported =
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    Boolean(navigator.credentials?.create) &&
    Boolean(navigator.credentials?.get);

  if (!cryptoSupported || !indexedDbSupported) {
    return {
      webAuthnSupported,
      platformAvailable: false,
      cryptoSupported,
      indexedDbSupported,
      ready: false,
      reason: 'Le chiffrement navigateur (WebCrypto / IndexedDB) n’est pas disponible.',
    };
  }
  if (!webAuthnSupported) {
    return {
      webAuthnSupported: false,
      platformAvailable: false,
      cryptoSupported,
      indexedDbSupported,
      ready: false,
      reason: 'WebAuthn n’est pas pris en charge par ce navigateur.',
    };
  }
  let platformAvailable = false;
  try {
    platformAvailable = await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    platformAvailable = false;
  }
  return {
    webAuthnSupported: true,
    platformAvailable,
    cryptoSupported,
    indexedDbSupported,
    ready: platformAvailable,
    reason: platformAvailable
      ? undefined
      : 'Aucun capteur biométrique plateforme (Touch ID, Face ID, Windows Hello ou empreinte) détecté dans ce contexte.',
  };
}

export async function saveVaultWithPin(uid: string, payload: VaultSecretPayload, pin: string): Promise<VaultMeta> {
  assertCryptoReady();
  if (!uid) throw new VaultError('Session utilisateur requise.');
  if (!isValidPin4(pin)) {
    throw new VaultError('Le code PIN doit comporter exactement 4 chiffres.');
  }
  if (payload.mode === 'bearer' && !payload.bearerToken.trim()) {
    throw new VaultError('Renseignez le jeton ADMIN_API_TOKEN avant d’enregistrer.');
  }
  if (payload.mode === 'owner_master' && (!payload.ownerToken.trim() || !payload.installationId.trim())) {
    throw new VaultError('Renseignez la licence OWNER MASTER et l’ID d’installation avant d’enregistrer.');
  }

  const existing = readStoredVault(uid);
  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const pinKey = await derivePinAesKey(pin, salt);
  const encrypted = await encryptPayload(pinKey, payload);

  // If biometric was previously enrolled, re-encrypt its envelope with existing non-extractable key if available
  let biometric = existing?.biometric;
  if (biometric) {
    const bioKey = await idbGetKey(uid).catch(() => null);
    if (bioKey) {
      const bioEnc = await encryptPayload(bioKey, payload);
      biometric = { ...biometric, ivB64: bioEnc.ivB64, cipherB64: bioEnc.cipherB64 };
    } else {
      biometric = undefined;
    }
  }

  const record: StoredVaultRecord = {
    version: 1,
    mode: payload.mode,
    updatedAt: new Date().toISOString(),
    failedAttempts: 0,
    maxAttempts: MAX_VAULT_PIN_ATTEMPTS,
    pinSaltB64: toB64(salt),
    pinIvB64: encrypted.ivB64,
    pinCipherB64: encrypted.cipherB64,
    ...(biometric ? { biometric } : {}),
  };
  writeStoredVault(uid, record);
  return getVaultMeta(uid);
}

export async function unlockVaultWithPin(uid: string, pin: string): Promise<VaultSecretPayload> {
  assertCryptoReady();
  if (!isValidPin4(pin)) {
    throw new VaultError('Saisissez un code PIN à 4 chiffres.');
  }
  const rec = readStoredVault(uid);
  if (!rec) {
    throw new VaultError('Aucun jeton enregistré sur cet appareil.');
  }

  try {
    const salt = fromB64(rec.pinSaltB64);
    const pinKey = await derivePinAesKey(pin, salt);
    const payload = await decryptPayload(pinKey, rec.pinIvB64, rec.pinCipherB64);
    if (rec.failedAttempts !== 0) {
      writeStoredVault(uid, { ...rec, failedAttempts: 0 });
    }
    return payload;
  } catch {
    const nextAttempts = rec.failedAttempts + 1;
    if (nextAttempts >= rec.maxAttempts) {
      await forgetVault(uid);
      throw new VaultError(
        `Code PIN incorrect (${nextAttempts}/${rec.maxAttempts}). Par sécurité, le jeton enregistré a été oublié.`,
        { wiped: true, remainingAttempts: 0 }
      );
    }
    writeStoredVault(uid, { ...rec, failedAttempts: nextAttempts });
    const left = rec.maxAttempts - nextAttempts;
    throw new VaultError(
      `Code PIN incorrect. Il reste ${left} tentative${left > 1 ? 's' : ''} avant effacement automatique du jeton.`,
      { wiped: false, remainingAttempts: left }
    );
  }
}

function friendlyWebAuthnError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || msg.toLowerCase().includes('notallowed')) {
    return 'Vérification biométrique annulée ou bloquée dans cet aperçu intégré. Utilisez votre code PIN à 4 chiffres (ou ouvrez l’application dans un onglet dédié).';
  }
  if (name === 'SecurityError' || msg.toLowerCase().includes('publickey-credentials')) {
    return 'La biométrie est restreinte dans ce cadre sécurisé. Utilisez votre code PIN à 4 chiffres.';
  }
  return `Biométrie indisponible : ${msg}`;
}

export async function enableBiometricForVault(
  uid: string,
  payload: VaultSecretPayload,
  userInfo: { email?: string; name?: string }
): Promise<VaultMeta> {
  assertCryptoReady();
  const rec = readStoredVault(uid);
  if (!rec) {
    throw new VaultError('Enregistrez d’abord le jeton avec un code PIN à 4 chiffres.');
  }
  const caps = await getBiometricCapabilities();
  if (!caps.ready) {
    throw new VaultError(caps.reason || 'Authentification biométrique indisponible.');
  }

  const userBytes = new Uint8Array(
    await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(uid))
  );
  const challenge = window.crypto.getRandomValues(new Uint8Array(32));

  let cred: Credential | null = null;
  try {
    cred = await navigator.credentials.create({
      publicKey: {
        challenge: challenge as BufferSource,
        rp: { name: 'AppForge Studio Business Ultimate' },
        user: {
          id: userBytes as BufferSource,
          name: userInfo.email || uid,
          displayName: userInfo.name || 'Administrateur AppForge',
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60000,
        attestation: 'none',
      },
    });
  } catch (err) {
    throw new VaultError(friendlyWebAuthnError(err));
  }

  const pkCred = cred as PublicKeyCredential | null;
  if (!pkCred || !pkCred.rawId) {
    throw new VaultError('Aucune empreinte ou clé biométrique créée.');
  }

  // Generate a non-extractable AES-GCM CryptoKey stored only in IndexedDB
  const bioKey = await window.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  const bioEncrypted = await encryptPayload(bioKey, payload);
  await idbPutKey(uid, bioKey);

  const credIdB64 = toB64(new Uint8Array(pkCred.rawId));
  writeStoredVault(uid, {
    ...rec,
    updatedAt: new Date().toISOString(),
    biometric: {
      credIdB64,
      ivB64: bioEncrypted.ivB64,
      cipherB64: bioEncrypted.cipherB64,
      createdAt: new Date().toISOString(),
    },
  });
  return getVaultMeta(uid);
}

export async function unlockVaultWithBiometric(uid: string): Promise<VaultSecretPayload> {
  assertCryptoReady();
  const rec = readStoredVault(uid);
  if (!rec || !rec.biometric) {
    throw new VaultError('Aucune biométrie configurée pour ce jeton. Utilisez votre code PIN à 4 chiffres.');
  }

  const challenge = window.crypto.getRandomValues(new Uint8Array(32));
  const credId = fromB64(rec.biometric.credIdB64);

  let assertion: Credential | null = null;
  try {
    assertion = await navigator.credentials.get({
      publicKey: {
        challenge: challenge as BufferSource,
        allowCredentials: [
          {
            type: 'public-key',
            id: credId as BufferSource,
            transports: ['internal'],
          },
        ],
        userVerification: 'required',
        timeout: 60000,
      },
    });
  } catch (err) {
    throw new VaultError(friendlyWebAuthnError(err));
  }

  if (!assertion) {
    throw new VaultError('Vérification biométrique refusée.');
  }

  const bioKey = await idbGetKey(uid);
  if (!bioKey) {
    throw new VaultError('Clé locale introuvable. Déverrouillez avec votre PIN 4 chiffres puis réactivez la biométrie.');
  }

  const payload = await decryptPayload(bioKey, rec.biometric.ivB64, rec.biometric.cipherB64);
  if (rec.failedAttempts !== 0) {
    writeStoredVault(uid, { ...rec, failedAttempts: 0 });
  }
  return payload;
}

export async function disableBiometricForVault(uid: string): Promise<VaultMeta> {
  const rec = readStoredVault(uid);
  await idbDeleteKey(uid);
  if (rec) {
    const next: StoredVaultRecord = { ...rec, updatedAt: new Date().toISOString() };
    delete next.biometric;
    writeStoredVault(uid, next);
  }
  return getVaultMeta(uid);
}

export async function forgetVault(uid: string): Promise<void> {
  if (uid && typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(vaultKey(uid));
    } catch {
      // ignore storage errors
    }
  }
  if (uid) {
    await idbDeleteKey(uid);
  }
}
