import { createHmac, timingSafeEqual } from "node:crypto";

export const guestSourceHeader = "x-arena-guest-source";

function mac(purpose: string, value: string) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("Missing signing key");
  return createHmac("sha256", secret).update(purpose + ":" + value).digest("base64url");
}

// Only the gateway sees the normalized address. Authenticate the opaque
// bucket separately so direct requests to Next cannot invent a bucket.
export function guestSourceProof(address: string) {
  const hash = mac("guest-issue-ip", address);
  return hash + "." + mac("guest-gateway", hash);
}

export function localGuestOrigin(origin: string) {
  const url = URL.parse(origin);
  return !!url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

export function guestIpHash(headers: Headers) {
  // Standalone loopback Next (dev, dev:tools, local build) has no gateway
  // or trustworthy socket metadata. All requests share the local bucket.
  if (!process.env.RUNTIME_WEB && localGuestOrigin(process.env.BETTER_AUTH_URL ?? "")) {
    return mac("guest-issue-ip", "127.0.0.1");
  }
  const proof = headers.get(guestSourceHeader);
  if (!proof || !/^[\w-]{43}\.[\w-]{43}$/.test(proof)) return;
  const hash = proof.slice(0, 43);
  if (timingSafeEqual(Buffer.from(proof.slice(44)), Buffer.from(mac("guest-gateway", hash)))) return hash;
}
