/**
 * WebAuthn hardening regression tests: the second-pass security conditions.
 *
 * - assertions minted inside a cross-origin iframe are rejected
 * - DER-encoded ES256 signatures (what real authenticators emit) verify
 * - malformed stored credential material fails closed instead of throwing
 * - authenticators that legitimately report zero counters keep working and
 *   never downgrade the stored counter
 * - positive counters must still strictly increase
 */
import { describe, expect, it } from "vitest";
import { derSignatureToRaw, parseClientDataJSON, toBase64Url, verifyAssertion, type WebAuthnCredentialRecord } from "./webauthn-verify";

const RP_ID = "app.example";
const ORIGIN = "https://app.example";

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource));
}

function b64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function makeCredential(signCount = 0): Promise<{ record: WebAuthnCredentialRecord; privateKey: CryptoKey }> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
  return {
    record: { credentialId: toBase64Url(crypto.getRandomValues(new Uint8Array(16))), publicKey: b64(spki), alg: -7, rpId: RP_ID, signCount, createdAt: 0 },
    privateKey: pair.privateKey
  };
}

async function buildAssertion(opts: {
  privateKey: CryptoKey;
  challenge: Uint8Array;
  crossOrigin?: boolean;
  signCount?: number;
  derSignature?: boolean;
}): Promise<{ clientDataJSON: ArrayBuffer; authenticatorData: ArrayBuffer; signature: ArrayBuffer }> {
  const clientData = {
    type: "webauthn.get",
    challenge: toBase64Url(opts.challenge),
    origin: ORIGIN,
    crossOrigin: opts.crossOrigin ?? false
  };
  const clientDataJSON = new TextEncoder().encode(JSON.stringify(clientData));
  const rpIdHash = await sha256(new TextEncoder().encode(RP_ID));
  const authData = new Uint8Array(37);
  authData.set(rpIdHash, 0);
  authData[32] = 0x05;
  new DataView(authData.buffer).setUint32(33, opts.signCount ?? 1, false);
  const clientHash = await sha256(clientDataJSON);
  const message = new Uint8Array(37 + clientHash.length);
  message.set(authData, 0);
  message.set(clientHash, 37);
  let signature: Uint8Array = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" } as Algorithm, opts.privateKey, message as unknown as BufferSource));
  if (opts.derSignature) signature = rawToDer(signature);
  return { clientDataJSON: clientDataJSON.buffer as ArrayBuffer, authenticatorData: authData.buffer as ArrayBuffer, signature: signature.buffer as ArrayBuffer };
}

/** The inverse of derSignatureToRaw: wraps r||s into ASN.1 SEQUENCE(INTEGER, INTEGER). */
function rawToDer(raw: Uint8Array): Uint8Array {
  const trim = (bytes: Uint8Array): Uint8Array => {
    let start = 0;
    while (start < bytes.length - 1 && bytes[start] === 0) start += 1;
    const view = bytes.slice(start);
    return view[0]! > 0x7f ? new Uint8Array([0, ...view]) : view;
  };
  const r = trim(raw.slice(0, 32));
  const s = trim(raw.slice(32));
  const body = [0x02, r.length, ...r, 0x02, s.length, ...s];
  const length = body.length < 128 ? [body.length] : [0x81, body.length];
  return new Uint8Array([0x30, ...length, ...body]);
}

describe("webauthn hardening", () => {
  it("rejects an assertion minted inside a cross-origin iframe", async () => {
    const { record, privateKey } = await makeCredential();
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const assertion = await buildAssertion({ privateKey, challenge, crossOrigin: true, signCount: 1 });
    const result = await verifyAssertion({ record, ...assertion, expectedChallenge: challenge, expectedOrigin: ORIGIN });
    expect(result).toMatchObject({ ok: false, failure: "cross_origin" });
  });

  it("still accepts the same assertion when crossOrigin is false or absent", async () => {
    const { record, privateKey } = await makeCredential();
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const okAssertion = await buildAssertion({ privateKey, challenge, signCount: 1 });
    expect((await verifyAssertion({ record, ...okAssertion, expectedChallenge: challenge, expectedOrigin: ORIGIN })).ok).toBe(true);
    const clientData = { type: "webauthn.get", challenge: toBase64Url(challenge), origin: ORIGIN };
    const noFlag = await buildAssertion({ privateKey, challenge, signCount: 2 });
    const parsed = parseClientDataJSON(new TextEncoder().encode(JSON.stringify(clientData)).buffer);
    expect(parsed!.crossOrigin).toBe(null);
    expect((await verifyAssertion({ record, ...noFlag, expectedChallenge: challenge, expectedOrigin: ORIGIN })).ok).toBe(true);
  });

  it("verifies DER-encoded ES256 signatures, as real authenticators emit them", async () => {
    const { record, privateKey } = await makeCredential();
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const assertion = await buildAssertion({ privateKey, challenge, signCount: 1, derSignature: true });
    const result = await verifyAssertion({ record, ...assertion, expectedChallenge: challenge, expectedOrigin: ORIGIN });
    expect(result.ok).toBe(true);
    // A tampered DER signature still fails.
    const bytes = new Uint8Array(assertion.signature);
    bytes[bytes.length - 1]! ^= 0xff;
    const tampered = await verifyAssertion({ record, ...assertion, signature: bytes.buffer, expectedChallenge: challenge, expectedOrigin: ORIGIN });
    expect(tampered).toMatchObject({ ok: false, failure: "bad_signature" });
  });

  it("converts DER signatures to raw and refuses garbage DER", () => {
    const raw = crypto.getRandomValues(new Uint8Array(64));
    const der = rawToDer(raw);
    const back = derSignatureToRaw(der);
    expect(back).not.toBeNull();
    expect([...back!]).toEqual([...raw]);
    expect(derSignatureToRaw(new Uint8Array(64))).toBeNull();
    expect(derSignatureToRaw(new Uint8Array([0x30, 0x02, 0x02, 0x01]))).toBeNull();
  });

  it("fails closed (never throws) when the stored credential material is malformed", async () => {
    const { privateKey } = await makeCredential();
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const assertion = await buildAssertion({ privateKey, challenge, signCount: 1 });
    for (const malformed of ["", "!!!!not-base64!!!!", "a", "="]) {
      const brokenId = await verifyAssertion({
        record: { credentialId: malformed, publicKey: b64(new Uint8Array(await crypto.subtle.exportKey("spki", (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])).publicKey))), alg: -7, rpId: RP_ID, signCount: 0 },
        ...assertion,
        expectedChallenge: challenge,
        expectedOrigin: ORIGIN
      });
      expect(brokenId).toMatchObject({ ok: false, failure: "malformed_data" });
    }
    const brokenKey = await verifyAssertion({
      record: { credentialId: toBase64Url(new Uint8Array(16)), publicKey: "@@@@not-base64@@@@", alg: -7, rpId: RP_ID, signCount: 0 },
      ...assertion,
      expectedChallenge: challenge,
      expectedOrigin: ORIGIN
    });
    expect(brokenKey).toMatchObject({ ok: false, failure: "malformed_data" });
  });

  it("accepts authenticators that legitimately report zero counters and never downgrades the stored count", async () => {
    const { record, privateKey } = await makeCredential(0);
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    // Counterless authenticator: 0 on every assertion.
    const zero1 = await buildAssertion({ privateKey, challenge, signCount: 0 });
    const r1 = await verifyAssertion({ record, ...zero1, expectedChallenge: challenge, expectedOrigin: ORIGIN });
    expect(r1).toMatchObject({ ok: true, signCount: 0 });

    // Stored count is 5 (a mixed device); a zero report is accepted and the
    // stored counter stays at 5 instead of being reset.
    const mixed = { ...record, signCount: 5 };
    const zero2 = await buildAssertion({ privateKey, challenge, signCount: 0 });
    const r2 = await verifyAssertion({ record: mixed, ...zero2, expectedChallenge: challenge, expectedOrigin: ORIGIN });
    expect(r2).toMatchObject({ ok: true, signCount: 5 });

    // A positive counter must still strictly increase past the stored count.
    const stale = await buildAssertion({ privateKey, challenge, signCount: 4 });
    const r3 = await verifyAssertion({ record: mixed, ...stale, expectedChallenge: challenge, expectedOrigin: ORIGIN });
    expect(r3).toMatchObject({ ok: false, failure: "counter_regression" });
    const replayed = await buildAssertion({ privateKey, challenge, signCount: 5 });
    const r4 = await verifyAssertion({ record: mixed, ...replayed, expectedChallenge: challenge, expectedOrigin: ORIGIN });
    expect(r4).toMatchObject({ ok: false, failure: "counter_regression" });

    // Moving from 0 to a positive count is a first real report: accepted.
    const first = await buildAssertion({ privateKey, challenge, signCount: 7 });
    const r5 = await verifyAssertion({ record: { ...record, signCount: 0 }, ...first, expectedChallenge: challenge, expectedOrigin: ORIGIN });
    expect(r5).toMatchObject({ ok: true, signCount: 7 });
  });
});
