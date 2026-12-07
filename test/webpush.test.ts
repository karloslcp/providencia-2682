/// <reference types="node" />
import { createDecipheriv, createECDH, hkdfSync, randomBytes, type ECDH } from "node:crypto";
import { describe, expect, it } from "vitest";
import { b64urlDecode, b64urlEncode, encryptPayload, sendPush, vapidAuthorization, type Vapid } from "../src/push/webpush";

/** A phone's subscription keys, as the browser would make them. */
function phone() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    ecdh,
    auth,
    sub: { endpoint: "https://push.example.net/send/abc", p256dh: b64urlEncode(ecdh.getPublicKey()), auth: b64urlEncode(auth) },
  };
}

/**
 * What the phone does on receiving it (RFC 8291 / 8188), written separately
 * with Node's crypto rather than Web Crypto, so the two have to agree.
 */
function decrypt(body: Uint8Array, ecdh: ECDH, auth: Buffer): string {
  const buf = Buffer.from(body);
  const salt = buf.subarray(0, 16);
  const idLen = buf[20];
  const asPublic = buf.subarray(21, 21 + idLen);
  const sealed = buf.subarray(21 + idLen);
  const shared = ecdh.computeSecret(asPublic);
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), asPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", shared, auth, info, 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(sealed.subarray(sealed.length - 16));
  const plain = Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - 16)), decipher.final()]);
  expect(plain[plain.length - 1]).toBe(2); // last-record delimiter
  return plain.subarray(0, plain.length - 1).toString("utf8");
}

async function vapidKeys(): Promise<Vapid> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey;
  const raw = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  return { publicKey: b64urlEncode(raw), privateKey: jwk.d!, subject: "https://providencia2682.fyi" };
}

describe("web push", () => {
  it("encrypts so that the phone, and only the phone, can read it", async () => {
    const p = phone();
    const message = JSON.stringify({ title: "Por pagar: CFE · luz vence hoy" });
    const body = await encryptPayload(p.sub, new TextEncoder().encode(message));
    expect(new DataView(body.buffer, body.byteOffset).getUint32(16)).toBe(4096);
    expect(decrypt(body, p.ecdh, p.auth)).toBe(message);

    const other = phone();
    expect(() => decrypt(body, other.ecdh, other.auth)).toThrow();
  });

  it("signs a VAPID token the push service can check", async () => {
    const v = await vapidKeys();
    const now = Date.UTC(2026, 11, 5);
    const header = await vapidAuthorization("https://fcm.googleapis.com/fcm/send/xyz", v, now);
    const [, h = "", c = "", sig = "", k = ""] = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header) ?? [];
    expect(k).toBe(v.publicKey);
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(c)));
    expect(claims).toEqual({ aud: "https://fcm.googleapis.com", exp: now / 1000 + 12 * 3600, sub: v.subject });
    const key = await crypto.subtle.importKey("raw", b64urlDecode(v.publicKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, b64urlDecode(sig), new TextEncoder().encode(`${h}.${c}`));
    expect(ok).toBe(true);
  });

  it("tells a subscription that's gone apart from other failures", async () => {
    const v = await vapidKeys();
    const p = phone();
    const respond = (status: number) => (async () => new Response("x", { status })) as unknown as typeof fetch;
    expect(await sendPush(p.sub, { title: "x" }, v, respond(201))).toEqual({ ok: true });
    expect(await sendPush(p.sub, { title: "x" }, v, respond(410))).toMatchObject({ ok: false, gone: true });
    expect(await sendPush(p.sub, { title: "x" }, v, respond(429))).toMatchObject({ ok: false, gone: false, status: 429 });
  });
});
