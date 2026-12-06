import crypto from "node:crypto";
import { ErpModule, PermissionAction, SafeUser, User, UserRole } from "./types";

const ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "enterprisex-dev-access-secret-do-not-use-in-prod-64chars";
const REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET || "enterprisex-dev-refresh-secret-do-not-use-in-prod-64chars";
const ACCESS_TTL_SECONDS = Number(process.env.JWT_ACCESS_TTL_SECONDS || 3600);
const REFRESH_TTL_SECONDS = Number(process.env.JWT_REFRESH_TTL_SECONDS || 604800);

export interface JwtClaims {
  sub: string;
  email: string;
  role: UserRole;
  orgId: string;
  branchId: string;
  departmentId: string;
  warehouseId: string | null;
  jti: string;
  type: "access" | "refresh";
  iat: number;
  exp: number;
}

const ROLE_MATRIX: Record<UserRole, Partial<Record<ErpModule, PermissionAction[]>>> = {
  erp_admin: {
    dashboard: ["read"],
    chart_of_accounts: ["read", "write", "approve"],
    vendors: ["read", "write", "approve"],
    procurement: ["read", "write", "approve"],
    goods_receipts: ["read", "write", "approve"],
    inventory: ["read", "write", "approve"],
    sales: ["read", "write", "approve"],
    invoices: ["read", "write", "approve"],
    payments: ["read", "write", "approve"],
    approvals: ["read", "write", "approve"],
    reporting: ["read", "write"],
    audit: ["read"],
    integrations: ["read", "write"],
    incidents: ["read", "write", "approve"],
    admin: ["read", "write", "approve"],
  },
  procurement_officer: {
    dashboard: ["read"],
    vendors: ["read", "write"],
    procurement: ["read", "write"],
    goods_receipts: ["read"],
    inventory: ["read"],
    invoices: ["read"],
    approvals: ["read"],
    reporting: ["read"],
    integrations: ["read", "write"],
  },
  warehouse_operator: {
    dashboard: ["read"],
    procurement: ["read"],
    goods_receipts: ["read", "write"],
    inventory: ["read", "write"],
    sales: ["read", "write"],
    reporting: ["read"],
  },
  sales_user: {
    dashboard: ["read"],
    inventory: ["read"],
    sales: ["read", "write"],
    invoices: ["read", "write"],
    payments: ["read"],
    reporting: ["read"],
  },
  finance_officer: {
    dashboard: ["read"],
    chart_of_accounts: ["read", "write", "approve"],
    vendors: ["read"],
    procurement: ["read"],
    goods_receipts: ["read"],
    inventory: ["read"],
    sales: ["read"],
    invoices: ["read", "write", "approve"],
    payments: ["read", "write", "approve"],
    approvals: ["read", "approve"],
    reporting: ["read", "write"],
    audit: ["read"],
    integrations: ["read", "write"],
    incidents: ["read", "write"],
  },
  department_manager: {
    dashboard: ["read"],
    chart_of_accounts: ["read"],
    vendors: ["read", "approve"],
    procurement: ["read", "write", "approve"],
    goods_receipts: ["read"],
    inventory: ["read"],
    sales: ["read", "approve"],
    invoices: ["read"],
    approvals: ["read", "approve"],
    reporting: ["read"],
    audit: ["read"],
  },
};

export function getRolePermissions(role: UserRole) {
  return ROLE_MATRIX[role] || {};
}

export function hasModulePermission(
  role: UserRole,
  module: ErpModule,
  action: PermissionAction
): boolean {
  const perms = ROLE_MATRIX[role]?.[module];
  return Boolean(perms && perms.includes(action));
}

export function toSafeUser(user: User): SafeUser {
  return {
    id: user.id,
    orgId: user.orgId,
    branchId: user.branchId,
    departmentId: user.departmentId,
    warehouseId: user.warehouseId,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    approvalLimitCents: user.approvalLimitCents,
    isActive: user.isActive,
  };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 32).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (storedHash.startsWith("demo:")) {
    const expected = storedHash.slice("demo:".length);
    return password === expected;
  }
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const [, salt, hex] = parts;
  const derived = crypto.scryptSync(password, salt, 32);
  const target = Buffer.from(hex, "hex");
  if (derived.length !== target.length) return false;
  return crypto.timingSafeEqual(derived, target);
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function base64UrlDecode(input: string): string {
  const normalized = input.replaceAll("-", "+").replaceAll("_", "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + "=".repeat(padLen), "base64").toString("utf8");
}

function signToken(claims: Omit<JwtClaims, "iat" | "exp" | "jti">, ttlSeconds: number, secret: string): string {
  const now = Math.floor(Date.now() / 1000);
  const fullClaims: JwtClaims = {
    ...claims,
    jti: crypto.randomUUID(),
    iat: now,
    exp: now + ttlSeconds,
  };
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payloadB64 = base64UrlEncode(JSON.stringify(fullClaims));
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`${headerB64}.${payloadB64}`)
    .digest();
  return `${headerB64}.${payloadB64}.${base64UrlEncode(sig)}`;
}

function verifyToken(token: string, secret: string): JwtClaims | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const expectedSig = base64UrlEncode(
      crypto.createHmac("sha256", secret).update(`${headerB64}.${payloadB64}`).digest()
    );
    const sigBuf = Buffer.from(sigB64);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const claims = JSON.parse(base64UrlDecode(payloadB64)) as JwtClaims;
    if (claims.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return claims;
  } catch {
    return null;
  }
}

export function issueTokenPair(user: User) {
  const base = {
    sub: user.id,
    email: user.email,
    role: user.role,
    orgId: user.orgId,
    branchId: user.branchId,
    departmentId: user.departmentId,
    warehouseId: user.warehouseId,
  };
  return {
    accessToken: signToken({ ...base, type: "access" }, ACCESS_TTL_SECONDS, ACCESS_SECRET),
    refreshToken: signToken({ ...base, type: "refresh" }, REFRESH_TTL_SECONDS, REFRESH_SECRET),
    expiresInSeconds: ACCESS_TTL_SECONDS,
  };
}

export function verifyAccessToken(token: string): JwtClaims | null {
  const claims = verifyToken(token, ACCESS_SECRET);
  if (!claims || claims.type !== "access") return null;
  return claims;
}

export function verifyRefreshToken(token: string): JwtClaims | null {
  const claims = verifyToken(token, REFRESH_SECRET);
  if (!claims || claims.type !== "refresh") return null;
  return claims;
}
