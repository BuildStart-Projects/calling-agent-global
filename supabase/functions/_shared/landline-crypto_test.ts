import { assertEquals, assertNotEquals, assertRejects } from "jsr:@std/assert@1";
import { decryptSecret, encryptSecret } from "./landline-crypto.ts";

Deno.env.set("LANDLINE_SECRET_KEY", "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef");

Deno.test("round trip", async () => {
  const enc = await encryptSecret("s3cret-SIP-pass");
  assertEquals(enc.startsWith("v1:"), true);
  assertEquals(await decryptSecret(enc), "s3cret-SIP-pass");
});

Deno.test("random nonce: same input, different ciphertext", async () => {
  assertNotEquals(await encryptSecret("x"), await encryptSecret("x"));
});

Deno.test("tampering is detected", async () => {
  const enc = await encryptSecret("abc");
  const bytes = Uint8Array.from(atob(enc.slice(3)), (c) => c.charCodeAt(0));
  bytes[bytes.length - 1] ^= 1;
  await assertRejects(() => decryptSecret("v1:" + btoa(String.fromCharCode(...bytes))));
});

Deno.test("wrong key cannot decrypt", async () => {
  const enc = await encryptSecret("abc");
  Deno.env.set("LANDLINE_SECRET_KEY", "f".repeat(64));
  await assertRejects(() => decryptSecret(enc));
  Deno.env.set("LANDLINE_SECRET_KEY", "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef");
});
