import crypto from "node:crypto";
import { NextFunction, Request, Response } from "express";
import { TwinDatabase } from "../twin/db.js";
import { ForbiddenError, UnauthorizedError } from "./errorHandler.js";

export type KeyRole = "viewer" | "analyst" | "admin";
export type Role = "guest" | KeyRole;

export const ROLE_RANK: Record<Role, number> = {
  guest: 0,
  viewer: 1,
  analyst: 2,
  admin: 3,
};

export interface AuthedRequest extends Request {
  actor?: string;
  role?: Role;
}

interface EnvKeyEntry {
  id: string;
  role: Role;
  digest: Buffer;
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey, "utf8").digest("hex");
}

function parseEnvKeys(raw: string): EnvKeyEntry[] {
  const entries: EnvKeyEntry[] = [];
  for (const part of raw.split(",")) {
    const idx = part.lastIndexOf(":");
    if (idx <= 0) continue;
    const secret = part.slice(0, idx).trim();
    const role = part.slice(idx + 1).trim() as Role;
    if (!secret || !(role in ROLE_RANK)) continue;
    const digest = crypto.createHash("sha256").update(secret, "utf8").digest();
    const id = "env-" + digest.subarray(0, 4).toString("hex");
    entries.push({ id, role, digest });
  }
  return entries;
}

export class AuthService {
  private readonly envKeys: EnvKeyEntry[];
  private readonly guestSigningKey: Buffer;

  constructor(
    private readonly db: TwinDatabase,
    envKeysRaw: string,
    sessionSecret = process.env.SESSION_SECRET
  ) {
    this.envKeys = parseEnvKeys(envKeysRaw);
    const isVercel = process.env.VERCEL === "1" || process.env.VERCEL === "true";
    let rawSecret: string;
    if (sessionSecret && sessionSecret.length >= 16) {
      rawSecret = sessionSecret;
    } else if (isVercel) {
      const vercelScope = [
        process.env.VERCEL_PROJECT_ID,
        process.env.VERCEL_URL,
        process.env.VERCEL_GIT_COMMIT_SHA,
        process.env.VERCEL_DEPLOYMENT_ID,
        envKeysRaw,
      ]
        .filter(Boolean)
        .join("|");
      rawSecret = `cd-vercel-guest:${vercelScope || "default"}`;
    } else {
      rawSecret = this.db.getOrCreateSetting("guest_signing_secret", () =>
        crypto.randomBytes(32).toString("hex")
      );
    }
    this.guestSigningKey = crypto
      .createHash("sha256")
      .update(rawSecret, "utf8")
      .digest();
  }

  getAuthStatus(): {
    configured: boolean;
    mode: "env" | "database" | "unclaimed";
    canBootstrap: boolean;
  } {
    if (this.envKeys.length > 0) {
      return { configured: true, mode: "env", canBootstrap: false };
    }
    if (this.db.countActiveApiKeys() > 0) {
      return { configured: true, mode: "database", canBootstrap: false };
    }
    return { configured: false, mode: "unclaimed", canBootstrap: true };
  }

  canBootstrap(): boolean {
    return this.envKeys.length === 0 && this.db.countActiveApiKeys() === 0;
  }

  issueKey(label: string, role: KeyRole, customSecret?: string) {
    const rawKey = customSecret ?? `cd_${crypto.randomBytes(24).toString("hex")}`;
    const keyHash = hashApiKey(rawKey);
    const id = `key_${crypto.randomBytes(6).toString("hex")}`;
    const keyPrefix = `sha256:${keyHash.slice(0, 8)}`;
    this.db.createApiKey({
      id,
      label,
      role,
      key_hash: keyHash,
      key_prefix: keyPrefix,
      created_at: new Date().toISOString(),
    });
    return { id, label, role, key_prefix: keyPrefix, api_key: rawKey };
  }

  issueGuestToken(): { token: string; role: "guest"; expires_at: string } {
    const exp = Date.now() + 4 * 3600_000;
    const actor = `guest_${crypto.randomBytes(4).toString("hex")}`;
    const payloadB64 = Buffer.from(
      JSON.stringify({ actor, role: "guest", exp }),
      "utf8"
    ).toString("base64url");
    const sig = crypto
      .createHmac("sha256", this.guestSigningKey)
      .update(payloadB64)
      .digest("base64url");
    return {
      token: `gst_${payloadB64}.${sig}`,
      role: "guest",
      expires_at: new Date(exp).toISOString(),
    };
  }

  verify(rawKey: string): { actor: string; role: Role } | null {
    if (!rawKey) return null;

    if (rawKey.startsWith("gst_")) {
      const rest = rawKey.slice(4);
      const dot = rest.indexOf(".");
      if (dot <= 0) return null;
      const payloadB64 = rest.slice(0, dot);
      const sig = rest.slice(dot + 1);
      const expectedSig = crypto
        .createHmac("sha256", this.guestSigningKey)
        .update(payloadB64)
        .digest("base64url");
      const sigBuf = Buffer.from(sig, "utf8");
      const expBuf = Buffer.from(expectedSig, "utf8");
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return null;
      }
      try {
        const parsed = JSON.parse(
          Buffer.from(payloadB64, "base64url").toString("utf8")
        ) as { actor?: string; role?: string; exp?: number };
        if (
          parsed.role === "guest" &&
          typeof parsed.actor === "string" &&
          typeof parsed.exp === "number" &&
          parsed.exp > Date.now()
        ) {
          return { actor: parsed.actor, role: "guest" };
        }
      } catch {
        return null;
      }
      return null;
    }

    const incomingDigest = crypto
      .createHash("sha256")
      .update(rawKey, "utf8")
      .digest();

    for (const entry of this.envKeys) {
      if (crypto.timingSafeEqual(incomingDigest, entry.digest)) {
        return { actor: entry.id, role: entry.role };
      }
    }

    const dbRecord = this.db.findActiveKeyByHash(incomingDigest.toString("hex"));
    if (dbRecord && dbRecord.role in ROLE_RANK) {
      return {
        actor: dbRecord.id,
        role: dbRecord.role,
      };
    }

    return null;
  }

  requireRole(minRole: Role) {
    return (req: AuthedRequest, res: Response, next: NextFunction) => {
      const headerKey = req.header("X-API-Key");
      const authHeader = req.header("Authorization");
      const bearerKey =
        authHeader && authHeader.startsWith("Bearer ")
          ? authHeader.slice(7).trim()
          : "";
      const key = (headerKey ?? bearerKey ?? "").trim();

      const verified = this.verify(key);
      if (!verified) {
        return next(new UnauthorizedError("unauthorized"));
      }

      const requestId = (res.locals.requestId as string | undefined) ?? null;
      if (ROLE_RANK[verified.role] < ROLE_RANK[minRole]) {
        this.db.audit(
          verified.actor,
          verified.role,
          "DENIED",
          req.path,
          requestId
        );
        return next(new ForbiddenError("forbidden"));
      }

      req.actor = verified.actor;
      req.role = verified.role;
      this.db.audit(
        verified.actor,
        verified.role,
        req.method,
        req.path,
        requestId
      );
      return next();
    };
  }
}
