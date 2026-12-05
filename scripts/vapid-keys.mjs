// Makes the pair of keys that signs the notifications ("avisos"). Run once:
//   npm run vapid-keys
// and save each value as a Worker secret (docs/deploy.md, "Notifications").
// Making a new pair later means everyone has to turn notifications on again.
import { webcrypto } from "node:crypto";

const { subtle } = webcrypto;
const b64url = (bytes) => Buffer.from(bytes).toString("base64url");

const pair = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const publicKey = b64url(new Uint8Array(await subtle.exportKey("raw", pair.publicKey)));
const { d: privateKey } = await subtle.exportKey("jwk", pair.privateKey);

console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
