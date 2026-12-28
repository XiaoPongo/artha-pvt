/**
 * Local WebAuthn assertion verification tests. Real ECDSA P-256 keys, real
 * signatures, hand-built authenticator data — every failure mode named in
 * the security report is exercised.
 */
import { describe, expect, it } from "vitest";
import { parseAuthenticatorData, parseClientDataJSON, toBase64Url, verifyAssertion, credentialIdMatches, type WebAuthnCredentialRecord } from "./webauthn-verify";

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

async function makeCredential(): Promise<{ record: WebAuthnCredentialRecord; privateKey: CryptoKey }> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
  return {
    record: { credentialId: toBase64Url(crypto.getRandomValues(new Uint8Array(16))), publicKey: b64(spki), alg: -7, rpId: RP_ID, signCount: 3, createdAt: 0 },
    privateKey: pair.privateKey
  };
}

interface BuiltAssertion {
  clientDataJSON: ArrayBuffer;
  authenticatorData: ArrayBuffer;
  signature: ArrayBuffer;
}

async function buildAssertion(opts: {
  privateKey: CryptoKey;
  challenge: Uint8Array;
  origin?: string;
  rpId?: string;
  up?: boolean;
  uv?: boolean;
  signCount?: number;
  type?: string;
}): Promise<BuiltAssertion> {
  const clientData = {
    type: opts.type ?? "webauthn.get",
    challenge: toBase64Url(opts.challenge),
    origin: opts.origin ?? ORIGIN,
    crossOrigin: false
  };
  const clientDataJSON = new TextEncoder().encode(JSON.stringify(clientData));
  const rpIdHash = await sha256(new TextEncoder().encode(opts.rpId ?? RP_ID));
  const flags = (opts.up === false ? 0 : 0x01) | (opts.uv === false ? 0 : 0x04);
  const authData = new Uint8Array(37);
  authData.set(rpIdHash, 0);
  authData[32] = flags;
  new DataView(authData.buffer).setUint32(33, opts.signCount ?? 4, false);
  const clientHash = await sha256(clientDataJSON);
  const message = new Uint8Array(37 + clientHash.length);
  message.set(authData, 0);
  message.set(clientHash, 37);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" } as Algorithm, opts.privateKey, message as unknown as BufferSource));
  return { clientDataJSON: clientDataJSON.buffer, authenticatorData: authData.buffer, signature: signature.buffer };
}

describe("webauthn local verification", () => {
  it("accepts a correctly signed assertion and returns the new counter", async () => {
    const { record, privateKey } = await makeCredential();
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const assertion = await buildAssertion({ privateKey, challenge, signCount: 9 });
    const result = await verifyAssertion({ record, ...assertion, expectedChallenge: challenge, expectedOrigin: ORIGIN });
    expect(result.ok).toBe(true);
    expect(result.signCount).toBe(9);
  });

  it("rejects a wrong challenge (replay of an old assertion)", async () => {
    const { record, privateKey } = await makeCredential();
    const expected = crypto.getRandomValues(new Uint8Array(32));
    const used = crypto.getRandomValues(new Uint8Array(32));
    const assertion = await buildAssertion({ privateKey, challenge: used });
    const result = await verifyAssertion({ record, ...assertion, expectedChallenge: expected, expectedOrigin: ORIGIN });
    expect(result).toMatchObject({ ok: false, failure: "challenge_mismatch" });
  });

  it("rejects a different origin", async () => {
    const { record, privateKey } = await makeCredential();
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const assertion = await buildAssertion({ privateKey, challenge, origin: "https://evil.example" });
    const result = await verifyAssertion({ record, ...assertion, expectedChallenge: challenge, expectedOrigin: ORIGIN });
    expect(result).toMatchObject({ ok: false, failure: "origin_mismatch" });
  });

  it("rejects a wrong RP ID hash", async () => {
    const { record, privateKey } = await makeCredential();
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const assertion = await buildAssertion({ privateKey, challenge, rpId: "evil.example" });
    const result = await verifyAssertion({ record, ...assertion, expectedChallenge: challenge, expectedOrigin: ORIGIN });
    expect(result).toMatchObject({ ok: false, failure: "wrong_rpid" });
  });

  it("rejects an assertion without user presence", async () => {
    const { record, privateKey } = await makeCredential();
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const assertion = await buildAssertion({ privateKey, challenge, up: false });
    const result = await verifyAssertion({ record, ...assertion, expectedChallenge: challenge, expectedOrigin: ORIGIN });
    expect(result).toMatchObject({ ok: false, failure: "user_absent" });
  });

  it("rejects an assertion that was not user-verifying", async () => {
    const { record, privateKey } = await makeCredential();
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const assertion = await buildAssertion({ privateKey, challenge, uv: false });
    const result = await verifyAssertion({ record, ...assertion, expectedChallenge: challenge, expectedOrigin: ORIGIN });
    expect(result).toMatchObject({ ok: false, failure: "not_user_verified" });
  });

  it("rejects a tampered signature", async () => {
    const { record, privateKey } = await makeCredential();
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const assertion = await buildAssertion({ privateKey, challenge });
    const bytes = new Uint8Array(assertion.signature);
    bytes[0]! ^= 0xff;
    const result = await verifyAssertion({ record, ...assertion, signature: bytes.buffer, expectedChallenge: challenge, expectedOrigin: ORIGIN });
    expect(result).toMatchObject({ ok: false, failure: "bad_signature" });
  });

  it("rejects a signature made by a different key", async () => {
    const { record } = await makeCredential();
    const { privateKey } = await makeCredential();
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const assertion = await buildAssertion({ privateKey, challenge });
    const result = await verifyAssertion({ record, ...assertion, expectedChallenge: challenge, expectedOrigin: ORIGIN });
    expect(result).toMatchObject({ ok: false, failure: "bad_signature" });
  });

  it("rejects a reused signature counter (clone detection)", async () => {
    const { record, privateKey } = await makeCredential();
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const assertion = await buildAssertion({ privateKey, challenge, signCount: 2 });
    const result = await verifyAssertion({ record, ...assertion, expectedChallenge: challenge, expectedOrigin: ORIGIN });
    expect(result).toMatchObject({ ok: false, failure: "counter_regression" });
  });

  it("rejects the wrong ceremony type", async () => {
    const { record, privateKey } = await makeCredential();
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const assertion = await buildAssertion({ privateKey, challenge, type: "webauthn.create" });
    const result = await verifyAssertion({ record, ...assertion, expectedChallenge: challenge, expectedOrigin: ORIGIN });
    expect(result).toMatchObject({ ok: false, failure: "wrong_type" });
  });

  it("rejects malformed blobs", async () => {
    const { record } = await makeCredential();
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const garbage = new Uint8Array([1, 2, 3]).buffer;
    const result = await verifyAssertion({ record, clientDataJSON: garbage, authenticatorData: garbage, signature: garbage, expectedChallenge: challenge, expectedOrigin: ORIGIN });
    expect(result).toMatchObject({ ok: false, failure: "malformed_data" });
  });

  it("compares assertion credential ids to the stored one", () => {
    const id = toBase64Url(new Uint8Array([1, 2, 3, 4]));
    expect(credentialIdMatches({ credentialId: id }, id)).toBe(true);
    expect(credentialIdMatches({ credentialId: id }, toBase64Url(new Uint8Array([9, 9])))).toBe(false);
    expect(credentialIdMatches({ credentialId: id }, null)).toBe(false);
    // b64 vs b64url spellings of the same id must match.
    const padded = b64(new Uint8Array([1, 2, 3, 4]));
    expect(credentialIdMatches({ credentialId: id }, padded)).toBe(true);
  });

  it("parses authenticator flags and counters", async () => {
    const rpIdHash = await sha256(new TextEncoder().encode(RP_ID));
    const data = new Uint8Array(37);
    data.set(rpIdHash, 0);
    data[32] = 0x05;
    new DataView(data.buffer).setUint32(33, 42, false);
    const parsed = parseAuthenticatorData(data.buffer)!;
    expect(parsed.flags).toEqual({ up: true, uv: true });
    expect(parsed.signCount).toBe(42);
    expect(parseClientDataJSON(new TextEncoder().encode('{"type":"webauthn.get","challenge":"abc","origin":"https://x"}').buffer)).toMatchObject({ type: "webauthn.get", challenge: "abc" });
    expect(parseClientDataJSON(new Uint8Array([1, 2, 3]).buffer)).toBeNull();
  });
});
