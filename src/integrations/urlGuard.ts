import dns from "node:dns/promises";
import net from "node:net";
import { ValidationError } from "../middleware/errorHandler.js";

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const norm = ip.toLowerCase();
  if (norm === "::1" || norm === "::" || norm === "0:0:0:0:0:0:0:1") return true;
  if (norm.startsWith("fc") || norm.startsWith("fd")) return true; // ULA fc00::/7
  if (norm.startsWith("fe80:") || norm.startsWith("fe8") || norm.startsWith("fe9") || norm.startsWith("fea") || norm.startsWith("feb")) {
    return true; // link-local fe80::/10
  }
  if (norm.startsWith("::ffff:")) {
    const v4 = norm.slice(7);
    if (net.isIPv4(v4)) return isPrivateOrReservedIpv4(v4);
  }
  return false;
}

export function isPrivateIp(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) return isPrivateOrReservedIpv4(ip);
  if (kind === 6) return isPrivateOrReservedIpv6(ip);
  return true;
}

export interface SafeUrlOptions {
  allowedHostsCsv?: string;
  requireHttps?: boolean;
  resolveDns?: boolean;
}

export function parseAndValidateUrlSyntax(
  rawUrl: string,
  options: SafeUrlOptions = {}
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new ValidationError("Invalid integration URL format");
  }

  const allowedProtocols = options.requireHttps
    ? ["https:"]
    : ["https:", "http:"];
  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new ValidationError(
      options.requireHttps
        ? "Integration URL must use https:"
        : "Integration URL must use http: or https:"
    );
  }

  if (parsed.username || parsed.password) {
    throw new ValidationError("Integration URL must not contain embedded credentials");
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new ValidationError("Local or internal hostnames are not permitted");
  }

  if (net.isIP(host) !== 0 && isPrivateIp(host)) {
    throw new ValidationError("Private, loopback, or metadata IP addresses are not permitted");
  }

  const allowCsv = (options.allowedHostsCsv ?? "").trim();
  if (allowCsv.length > 0) {
    const allowed = new Set(
      allowCsv
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    );
    if (!allowed.has(host)) {
      throw new ValidationError(`Host ${host} is not in ALLOWED_INTEGRATION_HOSTS`);
    }
  }

  return parsed;
}

export async function assertSafeOutboundUrl(
  rawUrl: string,
  options: SafeUrlOptions = {}
): Promise<URL> {
  const parsed = parseAndValidateUrlSyntax(rawUrl, options);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");

  if (options.resolveDns !== false && net.isIP(host) === 0) {
    let records: Array<{ address: string }>;
    try {
      records = await dns.lookup(host, { all: true });
    } catch {
      throw new ValidationError(`Unable to resolve integration host: ${host}`);
    }
    if (records.length === 0 || records.some((r) => isPrivateIp(r.address))) {
      throw new ValidationError("Resolved host IP address is private or unreachable");
    }
  }

  return parsed;
}
