/**
 * Sending Web Push notifications from a Worker with only Web Crypto, no
 * libraries: the VAPID signature that identifies this site to the push
 * service (RFC 8292) and the end-to-end encryption of the message, so only
 * the phone can read it (RFC 8291, "aes128gcm" from RFC 8188).
 *
 * Keys: VAPID_PUBLIC_KEY is the uncompressed P-256 point (65 bytes) and
 * VAPID_PRIVATE_KEY the private scalar (32 bytes), both base64url, as made by
 * scripts/vapid-keys.mjs.
 */

export interface PushSubscriptionKeys {
  endpoint: string;
  /** The phone's public key, base64url (65 bytes). */
  p256dh: string;
  /** The phone's auth secret, base64url (16 bytes). */
  auth: string;
}

export interface Vapid {
  publicKey: string;
  privateKey: string;
  /** Contact for the push services: a mailto: or https: URL. */
  subject: string;
}

const enc = new TextEncoder();

export function b64urlEncode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

/** The private key as a Web Crypto key, from the raw scalar and the public point. */
async function vapidSigningKey(v: Vapid): Promise<CryptoKey> {
  const pub = b64urlDecode(v.publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error("VAPID_PUBLIC_KEY no es una clave P-256 sin comprimir.");
  const jwk: JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    x: b64urlEncode(pub.slice(1, 33)),
    y: b64urlEncode(pub.slice(33, 65)),
    d: v.privateKey,
    ext: true,
  };
  return crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}

/** The Authorization header value for one push service (the endpoint's origin), valid for 12 hours. */
export async function vapidAuthorization(endpoint: string, v: Vapid, now = Date.now()): Promise<string> {
  const header = b64urlEncode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: v.subject };
  const body = b64urlEncode(enc.encode(JSON.stringify(claims)));
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, await vapidSigningKey(v), enc.encode(`${header}.${body}`));
  return `vapid t=${header}.${body}.${b64urlEncode(new Uint8Array(signature))}, k=${v.publicKey}`;
}

/**
 * Encrypts a message for one subscription (RFC 8291): a fresh key pair and
 * salt each time; the result is the request body, with its own header.
 * `ephemeral` and `salt` are only for tests.
 */
export async function encryptPayload(
  sub: PushSubscriptionKeys,
  payload: Uint8Array,
  ephemeral?: CryptoKeyPair,
  salt: Uint8Array = crypto.getRandomValues(new Uint8Array(16)),
): Promise<Uint8Array> {
  const uaPublic = b64urlDecode(sub.p256dh);
  const authSecret = b64urlDecode(sub.auth);
  const local = ephemeral ?? ((await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair);
  const asPublic = new Uint8Array((await crypto.subtle.exportKey("raw", local.publicKey)) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  // "public" is the standard name; Cloudflare's types call it "$public" only because "public" is reserved in their C++.
  const ecdh = { name: "ECDH", public: uaKey } as unknown as SubtleCryptoDeriveKeyAlgorithm;
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits(ecdh, local.privateKey, 256));

  const ikm = await hkdf(authSecret, ecdhSecret, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);

  // One record: the message, then the delimiter 0x02 that marks the last record.
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(payload, new Uint8Array([2]))));

  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, 4096);
  return concat(salt, recordSize, new Uint8Array([asPublic.length]), asPublic, sealed);
}

export type PushResult = { ok: true } | { ok: false; gone: boolean; status: number; detail: string };

/** Sends one notification. gone: the phone unsubscribed or the app was removed, so the subscription should be deleted. */
export async function sendPush(sub: PushSubscriptionKeys, message: unknown, v: Vapid, fetcher: typeof fetch = fetch): Promise<PushResult> {
  const body = await encryptPayload(sub, enc.encode(JSON.stringify(message)));
  const res = await fetcher(sub.endpoint, {
    method: "POST",
    headers: {
      Authorization: await vapidAuthorization(sub.endpoint, v),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      // Keep trying for a day if the phone is off, then drop it: tomorrow brings a fresh one.
      TTL: "86400",
      Urgency: "normal",
    },
    body,
  });
  if (res.ok) return { ok: true };
  return { ok: false, gone: res.status === 404 || res.status === 410, status: res.status, detail: (await res.text()).slice(0, 200) };
}
