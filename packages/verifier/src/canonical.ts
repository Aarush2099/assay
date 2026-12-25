// RFC 8785 (JCS) style deterministic canonical JSON serialization.
// Deterministic across Node 22+ and browsers (Web Crypto compatible).
//
// Rules implemented:
//   - No insignificant whitespace.
//   - Object keys sorted lexicographically by UTF-16 code unit.
//   - Properties with value === undefined are omitted (JSON/JCS semantics).
//   - Arrays keep order; values recursively canonicalized (undefined -> null per JSON).
//   - Numbers serialized in shortest form (JSON.stringify semantics).
//   - Strings escaped per RFC 8259.
//   - Booleans/null serialized literally.

export function canonicalize(value: unknown): string {
  return serialize(value);
}

function serialize(value: unknown): string {
  if (value === null) return "null";
  if (value === true) return "true";
  if (value === false) return "false";
  if (typeof value === "number") return serializeNumber(value);
  if (typeof value === "string") return serializeString(value);
  if (Array.isArray(value)) {
    return "[" + value.map((item) => (item === undefined ? "null" : serialize(item))).join(",") + "]";
  }
  if (typeof value === "object") {
    return serializeObject(value as Record<string, unknown>);
  }
  throw new TypeError(`Cannot canonicalize value of type ${typeof value}`);
}

function serializeNumber(n: number): string {
  if (!Number.isFinite(n)) throw new TypeError(`Cannot canonicalize non-finite number ${n}`);
  return JSON.stringify(Object.is(n, -0) ? 0 : n);
}

function serializeString(s: string): string {
  let out = '"';
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    switch (ch) {
      case 0x22: out += '\\"'; break; // "
      case 0x5C: out += "\\\\"; break; // \
      case 0x08: out += "\\b"; break;
      case 0x0C: out += "\\f"; break;
      case 0x0A: out += "\\n"; break;
      case 0x0D: out += "\\r"; break;
      case 0x09: out += "\\t"; break;
      default:
        if (ch < 0x20) {
          out += "\\u" + ch.toString(16).padStart(4, "0");
        } else {
          out += s[i];
        }
    }
  }
  out += '"';
  return out;
}

function serializeObject(obj: Record<string, unknown>): string {
  const keys = Object.keys(obj).sort();
  const parts: string[] = [];
  for (const key of keys) {
    const val = obj[key];
    if (val === undefined) continue;
    parts.push(serializeString(key) + ":" + serialize(val));
  }
  return "{" + parts.join(",") + "}";
}

export async function canonicalDigestSha256(value: unknown): Promise<Uint8Array> {
  const canonical = canonicalize(value);
  const data = new TextEncoder().encode(canonical);
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data));
}

export function base64UrlEncode(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, i + CHUNK_SIZE);
    binary += String.fromCharCode(...chunk);
  }
  let base64: string;
  if (typeof globalThis.btoa === "function") {
    base64 = globalThis.btoa(binary);
  } else if (typeof globalThis.Buffer === "function") {
    base64 = globalThis.Buffer.from(bytes).toString("base64");
  } else {
    throw new Error("No base64 encoder available in this runtime");
  }
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(input: string): Uint8Array {
  let base64 = input.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4) base64 += "=";
  if (typeof globalThis.atob === "function") {
    const binary = globalThis.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  if (typeof globalThis.Buffer === "function") {
    return Uint8Array.from(globalThis.Buffer.from(base64, "base64"));
  }
  throw new Error("No base64 decoder available in this runtime");
}

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}
