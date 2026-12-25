// RFC 8785 (JCS) style deterministic canonical JSON serialization.
// Deterministic across Node 22+ and browsers (Web Crypto compatible).
//
// Rules implemented:
//   - No insignificant whitespace.
//   - Object keys sorted lexicographically by UTF-16 code unit.
//   - Arrays keep order; values recursively canonicalized.
//   - Numbers serialized in shortest form (JSON.stringify semantics).
//   - Strings escaped per RFC 8259; unicode escaped as needed.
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
    return "[" + value.map(serialize).join(",") + "]";
  }
  if (typeof value === "object") {
    return serializeObject(value as Record<string, unknown>);
  }
  throw new TypeError(`Cannot canonicalize value of type ${typeof value}`);
}

function serializeNumber(n: number): string {
  if (!Number.isFinite(n)) throw new TypeError(`Cannot canonicalize non-finite number ${n}`);
  return JSON.stringify(n);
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
        } else if (ch >= 0xD800 && ch <= 0xDFFF) {
          // surrogate pair -> encode as UTF-8 bytes then \uXXXX per code unit
          out += serializeStringChar(ch);
        } else {
          out += s[i];
        }
    }
  }
  out += '"';
  return out;
}

function serializeStringChar(ch: number): string {
  // For any non-ASCII or surrogate, emit the raw char (UTF-16). JSON allows
  // literal unicode chars in strings; deterministic because input is fixed.
  return String.fromCharCode(ch);
}

function serializeObject(obj: Record<string, unknown>): string {
  const keys = Object.keys(obj).sort();
  const parts: string[] = [];
  for (const key of keys) {
    parts.push(serializeString(key) + ":" + serialize(obj[key]));
  }
  return "{" + parts.join(",") + "}";
}

export function canonicalDigestSha256(value: unknown): Promise<Uint8Array> {
  const canonical = canonicalize(value);
  const encoder = new TextEncoder();
  const data = encoder.encode(canonical);
  return crypto.subtle.digest("SHA-256", data).then((buf) => new Uint8Array(buf));
}

export function base64UrlEncode(bytes: Uint8Array): string {
  // Node 22+ and browsers both have Buffer/atob availability. Use btoa when
  // available, else Buffer.
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  let base64: string;
  if (typeof btoa !== "undefined") {
    base64 = btoa(binary);
  } else {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { Buffer } = require("buffer");
    base64 = Buffer.from(bytes, "binary").toString("base64");
  }
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(input: string): Uint8Array {
  let base64 = input.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4) base64 += "=";
  if (typeof atob !== "undefined") {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Buffer } = require("buffer");
  return Uint8Array.from(Buffer.from(base64, "base64"));
}

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}
