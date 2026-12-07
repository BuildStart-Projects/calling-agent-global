// AES-256-GCM for landline SIP passwords (reports/LOCAL_INTEGRATION.md §7.3).
// Key: LANDLINE_SECRET_KEY = 64 hex chars, kept in global-app.env only (never in the database or the repo).
// Format: "v1:" + base64(12-byte nonce ‖ ciphertext+tag).
import { HttpError } from "./http.ts";

async function key(): Promise<CryptoKey> {
  const hex = Deno.env.get("LANDLINE_SECRET_KEY") ?? "";
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) throw new HttpError(503, "landline_unconfigured", "Landline encryption key is not configured.");
  const raw = new Uint8Array(32);
  for (let i = 0; i < 32; i++) raw[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function encryptSecret(plain: string): Promise<string> {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, await key(), new TextEncoder().encode(plain)));
  const out = new Uint8Array(nonce.length + ct.length);
  out.set(nonce);
  out.set(ct, nonce.length);
  return `v1:${b64(out)}`;
}

export async function decryptSecret(stored: string): Promise<string> {
  if (!stored.startsWith("v1:")) throw new Error("unknown secret format");
  const buf = unb64(stored.slice(3));
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.slice(0, 12) }, await key(), buf.slice(12));
  return new TextDecoder().decode(pt);
}
