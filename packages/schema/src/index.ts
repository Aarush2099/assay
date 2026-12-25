import { z } from "zod";

// ---------------------------------------------------------------------------
// Canonical Quote / Receipt contract for TrustReceipt
// Every vendor quote MUST conform to this structure.
// ---------------------------------------------------------------------------

export const JwkSchema = z.object({
  kty: z.literal("OKP"),
  crv: z.literal("Ed25519"),
  x: z.string().min(1),
});

export const IssuerSchema = z.object({
  origin: z.string().url(),
  agentId: z.string().min(1),
  publicKeyJwk: JwkSchema,
});

export const MoneySchema = z.object({
  amount: z.number().int().nonnegative(),
  currency: z.string().length(3).uppercase(),
});

export const ConstraintEvidenceSchema = z.object({
  tag: z.string().min(1),
  supported: z.boolean(),
  evidenceUrl: z.string().url().optional(),
  evidenceDigestSha256: z.string().min(1).optional(),
});

export const OfferSchema = z.object({
  totalPrice: MoneySchema,
  headcount: z.number().int().positive(),
  dietary: z.array(ConstraintEvidenceSchema).optional(),
  accessibility: z.array(ConstraintEvidenceSchema).optional(),
});

export const ConsentSchema = z.object({
  scope: z.array(z.string()).optional(),
  requiresUserConfirmationFor: z.array(z.string()).optional(),
  piiMinimized: z.boolean().optional(),
});

export const IntegritySchema = z.object({
  canonicalization: z.string().min(1),
  payloadDigestSha256: z.string().min(1),
  signatureAlg: z.literal("Ed25519"),
  signatureBase64Url: z.string().min(1),
});

export const QuoteSchema = z.object({
  schemaVersion: z.string().min(1),
  quoteId: z.string().min(1),
  requestId: z.string().min(1).optional(),
  issuer: IssuerSchema,
  issuedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
  offer: OfferSchema,
  consent: ConsentSchema,
  integrity: IntegritySchema,
});

export type Quote = z.infer<typeof QuoteSchema>;

// ---------------------------------------------------------------------------
// Buyer constraints & verification context
// ---------------------------------------------------------------------------

export const BuyerConstraintSchema = z.object({
  maxBudget: z.number().nonnegative(),
  currency: z.string().length(3).uppercase(),
  minHeadcount: z.number().int().positive().optional(),
  requestId: z.string().min(1).optional(),
  requiredDietary: z.array(z.string()).optional(),
  requiredAccessibility: z.array(z.string()).optional(),
});

export type BuyerConstraints = z.infer<typeof BuyerConstraintSchema>;

export const PinnedIssuerKeySchema = z.object({
  kid: z.string().min(1),
  origin: z.string().url(),
  publicKeyJwk: JwkSchema,
});

export type PinnedIssuerKey = z.infer<typeof PinnedIssuerKeySchema>;

export interface VerificationContext {
  nowIso: string;
  expectedOrigin: string;
  trustedCertifierOrigins?: string[];
  allowLoopback?: boolean;
  fetchIssuerKeys: (origin: string) => Promise<{
    status: number;
    keys: PinnedIssuerKey[];
  }> | {
    status: number;
    keys: PinnedIssuerKey[];
  };
  fetchEvidence: (url: string) => Promise<{
    ok?: boolean;
    status: number;
    bytes?: Uint8Array;
    body?: Uint8Array | string;
    text?: string;
  }> | {
    ok?: boolean;
    status: number;
    bytes?: Uint8Array;
    body?: Uint8Array | string;
    text?: string;
  };
}

// ---------------------------------------------------------------------------
// Verifier output contract
// ---------------------------------------------------------------------------

export const CheckSchema = z.object({
  id: z.string(),
  status: z.enum(["PASS", "FAIL", "WARN", "UNVERIFIED"]),
  reason: z.string(),
  evidenceRef: z.string().optional(),
});

export const TrustReceiptSchema = z.object({
  verdict: z.enum(["VERIFIED", "REJECTED", "ABSTAIN"]),
  checks: z.array(CheckSchema),
  receiptDigestSha256: z.string().min(1),
});

export type Check = z.infer<typeof CheckSchema>;
export type TrustReceipt = z.infer<typeof TrustReceiptSchema>;

export function validateQuote(unknown: unknown): Quote {
  return QuoteSchema.parse(unknown);
}
