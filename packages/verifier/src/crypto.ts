// Ed25519 signing/verification using the Web Crypto API (works in Node 22+ and browsers).
import {
  base64UrlDecode,
  base64UrlEncode,
  canonicalDigestSha256,
  canonicalize,
  sha256,
} from "./canonical.js";

export interface Ed25519KeyPair {
  publicKeyJwk: { kty: "OKP"; crv: "Ed25519"; x: string };
  privateKeyJwk: { kty: "OKP"; crv: "Ed25519"; x: string; d: string };
}

export async function generateEd25519KeyPair(): Promise<Ed25519KeyPair> {
  const keyPair = await crypto.subtle.generateKey(
    { name: "Ed25519" } as CryptoKeyAlgorithm,
    true,
    ["sign", "verify"]
  );
  const pub = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  const priv = await crypto.subtle.exportKey("jwk", keyPair.privateKey);
  return {
    publicKeyJwk: { kty: "OKP", crv: "Ed25519", x: pub.x },
    privateKeyJwk: { kty: "OKP", crv: "Ed25519", x: priv.x, d: priv.d },
  };
}

async function importPrivateKey(jwk: { kty: string; crv: string; d: string; x: string }) {
  return crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, crv: jwk.crv, d: jwk.d, x: jwk.x, key_ops: ["sign"], ext: true },
    { name: "Ed25519" } as CryptoKeyAlgorithm,
    true,
    ["sign"]
  );
}

async function importPublicKey(jwk: { kty: string; crv: string; x: string }) {
  return crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, crv: jwk.crv, x: jwk.x, key_ops: ["verify"], ext: true },
    { name: "Ed25519" } as CryptoKeyAlgorithm,
    true,
    ["verify"]
  );
}

export async function signEd25519(
  data: Uint8Array,
  privateKeyJwk: Ed25519KeyPair["privateKeyJwk"]
): Promise<Uint8Array> {
  const key = await importPrivateKey(privateKeyJwk);
  const sig = await crypto.subtle.sign({ name: "Ed25519" } as any, key, data);
  return new Uint8Array(sig);
}

export async function verifyEd25519(
  data: Uint8Array,
  signature: Uint8Array,
  publicKeyJwk: Ed25519KeyPair["publicKeyJwk"]
): Promise<boolean> {
  const key = await importPublicKey(publicKeyJwk);
  return crypto.subtle.verify({ name: "Ed25519" } as any, key, signature, data);
}

function stripSignatureFields(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const clone = { ...(value as Record<string, unknown>) };
  if (clone.integrity && typeof clone.integrity === "object" && !Array.isArray(clone.integrity)) {
    const integrity = { ...(clone.integrity as Record<string, unknown>) };
    delete integrity.payloadDigestSha256;
    delete integrity.signatureBase64Url;
    clone.integrity = integrity;
  }
  return clone;
}

export async function signCanonical(
  value: unknown,
  privateKeyJwk: Ed25519KeyPair["privateKeyJwk"]
): Promise<{ signatureBase64Url: string; payloadDigestSha256: string }> {
  const digest = await canonicalDigestSha256(stripSignatureFields(value));
  const signature = await signEd25519(digest, privateKeyJwk);
  return {
    signatureBase64Url: base64UrlEncode(signature),
    payloadDigestSha256: base64UrlEncode(digest),
  };
}

export async function verifyCanonicalSignature(
  value: unknown,
  signatureBase64Url: string,
  publicKeyJwk: Ed25519KeyPair["publicKeyJwk"],
  expectedPayloadDigestSha256?: string
): Promise<{ digestValid: boolean; signatureValid: boolean; computedDigestSha256: string }> {
  const canonical = canonicalize(stripSignatureFields(value));
  const encoder = new TextEncoder();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(canonical)));
  const computedDigestSha256 = base64UrlEncode(digest);
  const digestValid =
    expectedPayloadDigestSha256 === undefined ||
    expectedPayloadDigestSha256 === computedDigestSha256;
  let signatureValid = false;
  try {
    const signature = base64UrlDecode(signatureBase64Url);
    signatureValid = await verifyEd25519(digest, signature, publicKeyJwk);
  } catch {
    signatureValid = false;
  }
  return { digestValid, signatureValid, computedDigestSha256 };
}
