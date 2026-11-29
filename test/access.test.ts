import { describe, expect, it } from "vitest";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { accessToken, verifyAccess } from "../src/auth/access";

const TEAM = "https://providencia2682.cloudflareaccess.com";
const AUD = "a".repeat(64);

async function setup() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" };
  const keys = createLocalJWKSet({ keys: [jwk] });
  const sign = (claims: Record<string, unknown>, opts: { aud?: string; iss?: string; exp?: string | number } = {}) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(opts.iss ?? TEAM)
      .setAudience(opts.aud ?? AUD)
      .setIssuedAt()
      .setExpirationTime(opts.exp ?? "1h")
      .sign(privateKey);
  return { keys, sign };
}

describe("verifyAccess", () => {
  it("accepts a token signed by the team, for this application, and returns the email in lower case", async () => {
    const { keys, sign } = await setup();
    const token = await sign({ email: "Vecino@Example.com" });
    await expect(verifyAccess(token, { teamDomain: TEAM, aud: AUD, keys })).resolves.toBe("vecino@example.com");
  });

  it("rejects another application's token", async () => {
    const { keys, sign } = await setup();
    const token = await sign({ email: "x@example.com" }, { aud: "b".repeat(64) });
    await expect(verifyAccess(token, { teamDomain: TEAM, aud: AUD, keys })).rejects.toThrow();
  });

  it("rejects another issuer, an expired token, or one without email", async () => {
    const { keys, sign } = await setup();
    const opts = { teamDomain: TEAM, aud: AUD, keys };
    await expect(verifyAccess(await sign({ email: "x@example.com" }, { iss: "https://evil.cloudflareaccess.com" }), opts)).rejects.toThrow();
    await expect(verifyAccess(await sign({ email: "x@example.com" }, { exp: Math.floor(Date.now() / 1000) - 60 }), opts)).rejects.toThrow();
    await expect(verifyAccess(await sign({}), opts)).rejects.toThrow(/correo/);
  });

  it("rejects a token signed with a different key", async () => {
    const { keys } = await setup();
    const other = await setup();
    const token = await other.sign({ email: "x@example.com" });
    await expect(verifyAccess(token, { teamDomain: TEAM, aud: AUD, keys })).rejects.toThrow();
  });

  it("refuses to run with Access left unconfigured", async () => {
    const { keys, sign } = await setup();
    const token = await sign({ email: "x@example.com" });
    await expect(verifyAccess(token, { teamDomain: "https://YOUR-TEAM.cloudflareaccess.com", aud: "REPLACE", keys })).rejects.toThrow(
      /no está configurado/,
    );
    await expect(verifyAccess(null, { teamDomain: TEAM, aud: AUD, keys })).rejects.toThrow();
  });
});

describe("accessToken", () => {
  it("reads the header first, then the CF_Authorization cookie", () => {
    expect(accessToken(new Request("https://x", { headers: { "Cf-Access-Jwt-Assertion": "h", Cookie: "CF_Authorization=c" } }))).toBe("h");
    expect(accessToken(new Request("https://x", { headers: { Cookie: "a=1; CF_Authorization=c.d.e; b=2" } }))).toBe("c.d.e");
    expect(accessToken(new Request("https://x"))).toBeNull();
  });
});
