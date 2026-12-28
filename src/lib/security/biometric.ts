/**
 * Device biometrics through the WebAuthn platform authenticator (Face ID,
 * fingerprint or Windows Hello), used as a LOCAL app-lock unlock.
 *
 * What this does: at registration ARTHA stores the credential id and public
 * key of the platform credential. At unlock it asks the authenticator for an
 * assertion and VERIFIES it locally: challenge, origin, cross-origin flag,
 * RP ID, credential id, user-presence and user-verification flags, signature
 * against the stored public key, and the signature counter. Challenges are
 * random, single-use, expire, and unlock attempts are serialised so no
 * challenge can be consumed twice.
 *
 * What this does not do: this is not server-side authentication. The
 * verification code runs in the same page as the app, so it is a convenience
 * lock, not a cryptographic trust boundary. Data at rest is not encrypted
 * (see the security report).
 */

import { getMeta, setMeta } from "@/lib/db/schema";
import { credentialIdMatches, toBase64Url, verifyAssertion, type WebAuthnCredentialRecord } from "./webauthn-verify";

const CREDENTIAL_KEY = "lock.biometric";
const CHALLENGE_KEY = "lock.webauthnChallenges";
const CHALLENGE_TTL_MS = 2 * 60_000;
const MAX_CHALLENGES = 8;

interface StoredChallenge {
  challenge: string;
  expiresAt: number;
}

function supportsWebAuthn(): boolean {
  return typeof window !== "undefined" && typeof PublicKeyCredential !== "undefined" && !!navigator.credentials;
}

export async function biometricAvailable(): Promise<boolean> {
  if (!supportsWebAuthn()) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

/** True when a platform credential for the app lock has been registered here. */
export async function biometricRegistered(): Promise<boolean> {
  const record = await getMeta<WebAuthnCredentialRecord | null>(CREDENTIAL_KEY, null);
  return record !== null && typeof record.credentialId === "string" && typeof record.publicKey === "string";
}

function defaultRpId(): string {
  return typeof window !== "undefined" ? window.location.hostname : "";
}

function responsePublicKeySupported(): boolean {
  // getPublicKey() (Chrome 101+, Safari 16+) is required to store the key we
  // verify against. Without it we refuse to claim biometric support.
  return typeof window !== "undefined" && "PublicKeyCredential" in window && typeof (PublicKeyCredential.prototype as { getPublicKey?: unknown }).getPublicKey === "function";
}

async function purgeChallenges(): Promise<void> {
  const now = Date.now();
  const stored = (await getMeta<StoredChallenge[]>(CHALLENGE_KEY, [])).filter((entry) => entry.expiresAt > now);
  await setMeta(CHALLENGE_KEY, stored.slice(-MAX_CHALLENGES));
}

async function issueChallenge(): Promise<Uint8Array> {
  await purgeChallenges();
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const stored = (await getMeta<StoredChallenge[]>(CHALLENGE_KEY, [])).slice(-MAX_CHALLENGES + 1);
  stored.push({ challenge: toBase64Url(challenge), expiresAt: Date.now() + CHALLENGE_TTL_MS });
  await setMeta(CHALLENGE_KEY, stored);
  return challenge;
}

/** Marks a challenge as used. Returns false when it is unknown or expired. */
async function consumeChallenge(challenge: Uint8Array): Promise<boolean> {
  const text = toBase64Url(challenge);
  const now = Date.now();
  const stored = (await getMeta<StoredChallenge[]>(CHALLENGE_KEY, [])).filter((entry) => entry.expiresAt > now);
  const index = stored.findIndex((entry) => entry.challenge === text);
  if (index === -1) {
    await setMeta(CHALLENGE_KEY, stored);
    return false;
  }
  stored.splice(index, 1);
  await setMeta(CHALLENGE_KEY, stored);
  return true;
}

/** Creates the device credential used later to unlock and persists its public parts. */
export async function registerBiometric(): Promise<boolean> {
  if (!(await biometricAvailable()) || !responsePublicKeySupported()) return false;
  // Replace any previous credential atomically at the end of registration.
  try {
    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { name: "ARTHA", id: defaultRpId() },
        user: { id: new TextEncoder().encode("artha-local-lock"), name: "ARTHA app lock", displayName: "ARTHA app lock" },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 }
        ],
        authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "required", userVerification: "required" },
        timeout: 60_000
      }
    })) as PublicKeyCredential | null;
    if (!credential) return false;
    const rawId = new Uint8Array(credential.rawId);
    // Fail closed: an empty credential id or key would register a lock that
    // can never be verified, so it is not stored at all.
    if (rawId.length === 0) return false;
    const response = credential.response as AuthenticatorAttestationResponse & { getPublicKey?: () => ArrayBuffer | null; getPublicKeyAlgorithm?: () => number };
    if (typeof response.getPublicKey !== "function") return false;
    const publicKey = response.getPublicKey();
    if (!publicKey || new Uint8Array(publicKey).length === 0) return false;
    // The stored algorithm must match the actual key, or every later unlock
    // would fail with a bad signature. Prefer the browser's answer; when it
    // is unavailable, derive it from the SPKI's algorithm OID.
    const alg = typeof response.getPublicKeyAlgorithm === "function" ? response.getPublicKeyAlgorithm() : algOfSpki(new Uint8Array(publicKey));
    if (alg !== -7 && alg !== -257) return false;
    const record: WebAuthnCredentialRecord = {
      credentialId: toBase64Url(rawId),
      publicKey: b64EncodeBytes(new Uint8Array(publicKey)),
      alg,
      rpId: defaultRpId(),
      signCount: 0,
      createdAt: Date.now()
    };
    await setMeta(CREDENTIAL_KEY, record);
    await setMeta(CHALLENGE_KEY, []);
    return true;
  } catch {
    return false;
  }
}

/** Reads the key algorithm out of a SubjectPublicKeyInfo: EC P-256 (-7) or RSA (-257); null when unrecognised. */
function algOfSpki(spki: Uint8Array): number | null {
  const ecOid = [0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01];
  const rsaOid = [0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01];
  const head = spki.slice(0, 32);
  const contains = (oid: number[]): boolean => {
    for (let i = 0; i + oid.length <= head.length; i += 1) {
      let match = true;
      for (let j = 0; j < oid.length; j += 1) if (head[i + j] !== oid[j]) { match = false; break; }
      if (match) return true;
    }
    return false;
  };
  if (contains(ecOid)) return -7;
  if (contains(rsaOid)) return -257;
  return null;
}

function b64EncodeBytes(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Removes the stored credential (used when biometrics are turned off). */
export async function removeBiometric(): Promise<void> {
  await setMeta(CREDENTIAL_KEY, null);
  await setMeta(CHALLENGE_KEY, []);
}

export type UnlockFailure =
  | "unavailable"
  | "not_registered"
  | "cancelled"
  | "verification_failed";

/**
 * Asks the device to verify the user and cryptographically checks the
 * assertion against the stored credential. Resolves false when cancelled,
 * unsupported or when any verification step fails.
 *
 * Attempts are serialised: two overlapping unlock calls would otherwise
 * interleave their challenge issue / consume steps (both are read-modify-write
 * on the same meta row), which could let one challenge be consumed twice. The
 * in-page queue guarantees at most one ceremony is in flight, so a challenge
 * is always burned by exactly one attempt.
 */
let unlockQueue: Promise<unknown> = Promise.resolve();

export async function unlockWithBiometric(): Promise<boolean> {
  const attempt = unlockQueue.then(performUnlockAttempt, performUnlockAttempt);
  // Later attempts wait for this one; a failure must never block the queue.
  unlockQueue = attempt.catch(() => undefined);
  return attempt;
}

async function performUnlockAttempt(): Promise<boolean> {
  const record = await getMeta<WebAuthnCredentialRecord | null>(CREDENTIAL_KEY, null);
  if (!record) return false;
  if (!(await biometricAvailable())) return false;
  const challenge = await issueChallenge();
  try {
    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: challenge as unknown as BufferSource,
        rpId: record.rpId || defaultRpId(),
        allowCredentials: [{ type: "public-key", id: b64UrlToBufferSource(record.credentialId) }],
        userVerification: "required",
        timeout: 60_000
      }
    })) as PublicKeyCredential | null;
    if (!assertion) return false;
    if (!credentialIdMatches(record, typeof assertion.id === "string" ? assertion.id : null)) return false;
    const response = assertion.response as AuthenticatorAssertionResponse;
    // Single-use: the challenge is burned whether verification passes or not.
    const fresh = await consumeChallenge(challenge);
    const result = await verifyAssertion({
      record,
      clientDataJSON: response.clientDataJSON,
      authenticatorData: response.authenticatorData,
      signature: response.signature,
      expectedChallenge: challenge,
      expectedOrigin: typeof window !== "undefined" ? window.location.origin : ""
    });
    if (!fresh || !result.ok) return false;
    await setMeta(CREDENTIAL_KEY, { ...record, signCount: result.signCount });
    return true;
  } catch {
    // Cancelled, timed out or the browser refused the request.
    await consumeChallenge(challenge);
    return false;
  }
}

function b64UrlToBufferSource(text: string): BufferSource {
  const normalized = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes as unknown as BufferSource;
}

export { purgeChallenges, consumeChallenge, issueChallenge };
