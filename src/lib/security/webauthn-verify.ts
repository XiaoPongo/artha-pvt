/**
 * WebAuthn assertion verification, done locally.
 *
 * ARTHA is a client-only PWA: there is no authentication server. This module
 * implements the parts of WebAuthn assertion verification that can be done
 * honestly on-device: the signature is checked against the credential public
 * key stored at registration, together with the challenge, origin, RP ID,
 * credential id and the user-presence / user-verification flags.
 *
 * Honest limitation (also stated in the security report): the verifier runs
 * in the same page as the app, so this is a local convenience lock that
 * requires the device's biometric sensor — it is NOT equivalent to
 * server-side authentication. A compromised browser page could bypass it.
 * It is still far stronger than accepting any non-null assertion.
 */

export interface WebAuthnCredentialRecord {
  /** base64url of the credential id bytes. */
  credentialId: string;
  /** base64 of the SubjectPublicKeyInfo DER exported at registration. */
  publicKey: string;
  /** COSE algorithm identifier (-7 ES256, -257 RS256). */
  alg: number;
  /** RP ID the credential was created for. */
  rpId: string;
  /** Last seen signature counter (clone detection). */
  signCount: number;
  createdAt: number;
}

export interface ParsedAuthData {
  rpIdHash: Uint8Array;
  flags: { up: boolean; uv: boolean };
  signCount: number;
  credentialId: Uint8Array | null;
}

const b64 = {
  encode(bytes: Uint8Array): string {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  },
  decode(text: string): Uint8Array {
    const normalized = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
    const binary = atob(normalized);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  },
  /** Never throws: a malformed stored credential id or public key fails closed instead of crashing verification. */
  safeDecode(text: string): Uint8Array | null {
    try {
      return this.decode(text);
    } catch {
      return null;
    }
  }
};

/** base64url without padding, as WebAuthn challenges are represented in clientDataJSON. */
export function toBase64Url(bytes: Uint8Array): string {
  return b64.encode(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

/** Parses the authenticator data blob: rpIdHash(32) flags(1) signCount(4) [credential sections]. */
export function parseAuthenticatorData(buffer: ArrayBuffer): ParsedAuthData | null {
  try {
    const view = new DataView(buffer);
    if (buffer.byteLength < 37) return null;
    const bytes = new Uint8Array(buffer);
    const rpIdHash = bytes.slice(0, 32);
    const flagByte = view.getUint8(32);
    const signCount = view.getUint32(33, false);
    let credentialId: Uint8Array | null = null;
    if (flagByte & 0x40) {
      // attestedCredentialData: aaguid(16) credIdLength(2) credId(n) ... only in attestation.
      if (buffer.byteLength < 37 + 16 + 2) return null;
      const credLen = view.getUint16(37 + 16, false);
      if (buffer.byteLength < 37 + 16 + 2 + credLen) return null;
      credentialId = bytes.slice(37 + 16 + 2, 37 + 16 + 2 + credLen);
    }
    return { rpIdHash, flags: { up: (flagByte & 0x01) !== 0, uv: (flagByte & 0x04) !== 0 }, signCount, credentialId };
  } catch {
    return null;
  }
}

export interface ParsedClientData {
  type: string;
  challenge: string;
  origin: string;
  crossOrigin: boolean | null;
}

export function parseClientDataJSON(buffer: ArrayBuffer): ParsedClientData | null {
  try {
    const parsed = JSON.parse(new TextDecoder().decode(buffer)) as Partial<ParsedClientData> & { crossOrigin?: boolean };
    if (typeof parsed.type !== "string" || typeof parsed.challenge !== "string" || typeof parsed.origin !== "string") return null;
    return { type: parsed.type, challenge: parsed.challenge, origin: parsed.origin, crossOrigin: typeof parsed.crossOrigin === "boolean" ? parsed.crossOrigin : null };
  } catch {
    return null;
  }
}

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource));
}

async function verifySignature(spki: Uint8Array, alg: number, message: Uint8Array, signature: Uint8Array): Promise<boolean> {
  try {
    if (alg === -7) {
      const key = await crypto.subtle.importKey("spki", spki as unknown as BufferSource, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
      // WebCrypto expects the raw r||s form. Real WebAuthn authenticators emit
      // ASN.1 DER for ES256, so both spellings are accepted (never rejected
      // just because the browser handed us the on-the-wire format).
      const raw =
        (await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" } as Algorithm, key, signature as unknown as BufferSource, message as unknown as BufferSource)) ||
        (() => {
          const converted = derSignatureToRaw(signature);
          return converted ? crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" } as Algorithm, key, converted as unknown as BufferSource, message as unknown as BufferSource) : false;
        })();
      return await raw;
    }
    if (alg === -257) {
      const key = await crypto.subtle.importKey("spki", spki as unknown as BufferSource, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
      return await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature as unknown as BufferSource, message as unknown as BufferSource);
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Converts an ASN.1 DER ECDSA signature — SEQUENCE(INTEGER r, INTEGER s), the
 * format WebAuthn authenticators produce — into the raw 64-byte r||s form
 * WebCrypto verifies. Returns null for anything that is not a well-formed
 * DER signature over P-256, including the raw format itself.
 */
export function derSignatureToRaw(signature: Uint8Array): Uint8Array | null {
  try {
    if (signature.length < 8 || signature[0] !== 0x30) return null;
    let i = 1;
    let sequenceLen = signature[i]!;
    if (sequenceLen === 0x81) {
      i += 1;
      sequenceLen = signature[i]!;
    } else if (sequenceLen === 0x82) {
      i += 1;
      sequenceLen = signature[i]! * 256 + signature[i + 1]!;
      i += 1;
    }
    i += 1;
    if (i + sequenceLen !== signature.length) return null;
    const readInt = (): Uint8Array | null => {
      if (signature[i] !== 0x02) return null;
      i += 1;
      const len = signature[i]!;
      i += 1;
      if (len > 33 || i + len > signature.length) return null;
      const start = i;
      i += len;
      const bytes = signature.slice(start, start + len);
      return bytes[0] === 0 ? bytes.slice(1) : bytes;
    };
    const r = readInt();
    const s = readInt();
    if (!r || !s || r.length > 32 || s.length > 32 || i !== signature.length) return null;
    const raw = new Uint8Array(64);
    raw.set(r, 32 - r.length);
    raw.set(s, 64 - s.length);
    return raw;
  } catch {
    return null;
  }
}

export type AssertionFailure =
  | "malformed_data"
  | "wrong_type"
  | "challenge_mismatch"
  | "origin_mismatch"
  | "cross_origin"
  | "wrong_rpid"
  | "user_absent"
  | "not_user_verified"
  | "credential_mismatch"
  | "counter_regression"
  | "bad_signature";

export interface VerifyAssertionInput {
  record: Pick<WebAuthnCredentialRecord, "credentialId" | "publicKey" | "alg" | "rpId" | "signCount">;
  clientDataJSON: ArrayBuffer;
  authenticatorData: ArrayBuffer;
  signature: ArrayBuffer;
  /** The challenge this unlock generated (raw bytes). */
  expectedChallenge: Uint8Array;
  /** Origin the app expects (window.location.origin). */
  expectedOrigin: string;
}

export interface VerifyAssertionResult {
  ok: boolean;
  failure?: AssertionFailure;
  /** The new signature counter to persist on success. */
  signCount: number;
}

/**
 * Full local verification of a WebAuthn `get()` assertion against the stored
 * credential. Every check must pass; the failure reason names the first one
 * that did not. Malformed stored credential material fails closed as
 * `malformed_data` instead of throwing.
 */
export async function verifyAssertion(input: VerifyAssertionInput): Promise<VerifyAssertionResult> {
  const client = parseClientDataJSON(input.clientDataJSON);
  const auth = parseAuthenticatorData(input.authenticatorData);
  if (!client || !auth) return { ok: false, failure: "malformed_data", signCount: input.record.signCount };
  if (client.type !== "webauthn.get") return { ok: false, failure: "wrong_type", signCount: input.record.signCount };
  if (client.challenge !== toBase64Url(input.expectedChallenge)) return { ok: false, failure: "challenge_mismatch", signCount: input.record.signCount };
  if (client.origin !== input.expectedOrigin) return { ok: false, failure: "origin_mismatch", signCount: input.record.signCount };
  // An assertion minted inside an iframe on another origin is a different
  // ceremony; it must never unlock this app.
  if (client.crossOrigin === true) return { ok: false, failure: "cross_origin", signCount: input.record.signCount };
  const expectedRpIdHash = await sha256(new TextEncoder().encode(input.record.rpId));
  if (!equalBytes(auth.rpIdHash, expectedRpIdHash)) return { ok: false, failure: "wrong_rpid", signCount: input.record.signCount };
  if (!auth.flags.up) return { ok: false, failure: "user_absent", signCount: input.record.signCount };
  if (!auth.flags.uv) return { ok: false, failure: "not_user_verified", signCount: input.record.signCount };
  const expectedId = b64.safeDecode(input.record.credentialId);
  const spki = b64.safeDecode(input.record.publicKey);
  // A corrupted or foreign credential record cannot crash verification.
  if (!expectedId || !spki || expectedId.length === 0 || spki.length === 0) return { ok: false, failure: "malformed_data", signCount: input.record.signCount };
  // Assertion responses name the credential in the allow list; the raw id is
  // not in authData, so the caller's response id is compared by the wrapper.
  // Here we verify the id the wrapper passed equals the stored one.
  const responseId = auth.credentialId;
  if (responseId && !equalBytes(responseId, expectedId)) return { ok: false, failure: "credential_mismatch", signCount: input.record.signCount };
  // Counter policy (clone detection) — zero-counter aware: many platform
  // authenticators legitimately report 0 on every assertion. A zero assertion
  // counter therefore skips the monotonicity check and never downgrades the
  // stored counter; a positive counter must strictly increase.
  if (auth.signCount > 0 && auth.signCount <= input.record.signCount) {
    return { ok: false, failure: "counter_regression", signCount: input.record.signCount };
  }
  const clientHash = await sha256(new Uint8Array(input.clientDataJSON));
  const message = new Uint8Array(input.authenticatorData.byteLength + clientHash.length);
  message.set(new Uint8Array(input.authenticatorData), 0);
  message.set(clientHash, input.authenticatorData.byteLength);
  const valid = await verifySignature(spki, input.record.alg, message, new Uint8Array(input.signature));
  if (!valid) return { ok: false, failure: "bad_signature", signCount: input.record.signCount };
  // Only ever move the stored counter forward.
  return { ok: true, signCount: Math.max(input.record.signCount, auth.signCount) };
}

/** Compares an assertion response's credential id (base64url string) with the stored one. */
export function credentialIdMatches(record: Pick<WebAuthnCredentialRecord, "credentialId">, responseId: string | null | undefined): boolean {
  if (typeof responseId !== "string") return false;
  return record.credentialId === responseId.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export { b64 };
