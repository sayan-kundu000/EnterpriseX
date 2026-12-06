import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { verifyAccessToken } from "./auth";
import { ErpError, RequestActor } from "./engine";
import { loadState, logStructured, recordMetric } from "./store";

export function getRequestId(req: Request): string {
  return req.headers.get("x-request-id") || crypto.randomUUID();
}

export function getClientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "127.0.0.1";
}

export function extractAccessToken(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  const cookieHeader = req.headers.get("cookie") || "";
  const match = cookieHeader.match(/(?:^|;\s*)enterprisex_access_token=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

export async function authenticateRequest(req: Request): Promise<{
  actor: RequestActor;
  jti: string;
  exp: number;
}> {
  const token = extractAccessToken(req);
  if (!token) {
    throw new ErpError(401, "UNAUTHORIZED", "Authentication token is required");
  }
  const claims = verifyAccessToken(token);
  if (!claims) {
    throw new ErpError(401, "INVALID_TOKEN", "Access token is invalid or expired");
  }
  const state = await loadState();
  if (state.revokedTokens.some((t) => t.jti === claims.jti)) {
    throw new ErpError(401, "TOKEN_REVOKED", "Session token has been revoked");
  }
  const user = state.users.find((u) => u.id === claims.sub && u.isActive);
  if (!user) {
    throw new ErpError(401, "USER_NOT_FOUND", "Authenticated user no longer active");
  }
  return {
    actor: {
      user,
      requestId: getRequestId(req),
      ipAddress: getClientIp(req),
    },
    jti: claims.jti,
    exp: claims.exp,
  };
}

export function jsonSuccess<T>(data: T, requestId: string, status = 200, extraHeaders?: Record<string, string>) {
  return NextResponse.json(
    {
      ok: true,
      version: "v1",
      requestId,
      data,
    },
    {
      status,
      headers: {
        "x-request-id": requestId,
        ...extraHeaders,
      },
    }
  );
}

export function jsonFailure(err: unknown, requestId: string) {
  recordMetric("errorsTotal");

  if (err instanceof ErpError) {
    logStructured("warn", "api.business_error", { requestId, code: err.code, status: err.status });
    return NextResponse.json(
      {
        ok: false,
        version: "v1",
        requestId,
        error: {
          code: err.code,
          message: err.message,
          details: err.details ?? null,
        },
      },
      { status: err.status, headers: { "x-request-id": requestId } }
    );
  }

  if (err instanceof ZodError) {
    logStructured("warn", "api.validation_error", { requestId, issueCount: err.issues.length });
    return NextResponse.json(
      {
        ok: false,
        version: "v1",
        requestId,
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed",
          details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
      },
      { status: 400, headers: { "x-request-id": requestId } }
    );
  }

  logStructured("error", "api.unexpected_error", {
    requestId,
    message: err instanceof Error ? err.message : "unknown",
  });
  return NextResponse.json(
    {
      ok: false,
      version: "v1",
      requestId,
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected server error occurred. Reference the requestId in logs.",
      },
    },
    { status: 500, headers: { "x-request-id": requestId } }
  );
}

export function paginate<T>(items: T[], url: string) {
  const sp = new URL(url).searchParams;
  const page = Math.max(1, Number(sp.get("page") || 1));
  const pageSize = Math.min(100, Math.max(1, Number(sp.get("pageSize") || 25)));
  const start = (page - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    pagination: {
      page,
      pageSize,
      total: items.length,
      totalPages: Math.max(1, Math.ceil(items.length / pageSize)),
    },
  };
}
