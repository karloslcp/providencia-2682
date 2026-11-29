import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

/**
 * Verifies the token Cloudflare Access adds to every request it lets
 * through (header Cf-Access-Jwt-Assertion, or the CF_Authorization
 * cookie), and returns the user's email. The app never trusts a header
 * without this check: signature against the team's public keys, issuer,
 * audience (this application's AUD tag) and expiry.
 */
export interface AccessConfig {
  teamDomain: string;
  aud: string;
  /** For tests: the keys to check against. Defaults to the team's published keys. */
  keys?: JWTVerifyGetKey;
}

const remoteKeys = new Map<string, JWTVerifyGetKey>();

function keysFor(teamDomain: string): JWTVerifyGetKey {
  let keys = remoteKeys.get(teamDomain);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`${teamDomain}/cdn-cgi/access/certs`));
    remoteKeys.set(teamDomain, keys);
  }
  return keys;
}

export class AccessError extends Error {}

export function accessToken(req: Request): string | null {
  const header = req.headers.get("Cf-Access-Jwt-Assertion");
  if (header) return header;
  const cookie = req.headers.get("Cookie") ?? "";
  const match = /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(cookie);
  return match ? decodeURIComponent(match[1]!) : null;
}

export async function verifyAccess(token: string | null, config: AccessConfig): Promise<string> {
  if (!token) throw new AccessError("Sin token de Cloudflare Access");
  const teamDomain = config.teamDomain.replace(/\/+$/, "");
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(teamDomain) || !/^[0-9a-f]{64}$/.test(config.aud)) {
    throw new AccessError("Cloudflare Access no está configurado (ACCESS_TEAM_DOMAIN, ACCESS_AUD)");
  }
  try {
    const { payload } = await jwtVerify(token, config.keys ?? keysFor(teamDomain), {
      issuer: teamDomain,
      audience: config.aud,
      algorithms: ["RS256"],
    });
    const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
    if (!email) throw new AccessError("El token no trae correo");
    return email;
  } catch (e) {
    if (e instanceof AccessError) throw e;
    throw new AccessError(`Token de Access inválido: ${(e as Error).message}`);
  }
}
