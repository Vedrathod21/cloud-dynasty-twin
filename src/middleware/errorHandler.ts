import { NextFunction, Request, Response } from "express";
import { Logger } from "../logger.js";

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = this.constructor.name;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super(400, "VALIDATION_ERROR", message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "unauthorized") {
    super(401, "UNAUTHORIZED", message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "forbidden") {
    super(403, "FORBIDDEN", message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "not found") {
    super(404, "NOT_FOUND", message);
  }
}

export class ConflictError extends AppError {
  constructor(message = "conflict") {
    super(409, "CONFLICT", message);
  }
}

export class RateLimitError extends AppError {
  constructor(retryAfterSec: number) {
    super(429, "RATE_LIMIT_EXCEEDED", "Too many requests", {
      retry_after_seconds: retryAfterSec,
    });
  }
}

export function createErrorHandler(logger: Logger, isProduction: boolean) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const requestId = res.locals.requestId as string | undefined;

    if (err instanceof AppError) {
      if (err.statusCode >= 500) {
        logger.error("Application error", {
          requestId,
          code: err.code,
          path: req.path,
          message: err.message,
        });
      }
      const body: Record<string, unknown> = {
        error: err.message,
        code: err.code,
        request_id: requestId,
      };
      if (err.details !== undefined) {
        body.details = err.details;
      }
      return res.status(err.statusCode).json(body);
    }

    if (
      err &&
      typeof err === "object" &&
      "type" in err &&
      (err as { type?: string }).type === "entity.parse.failed"
    ) {
      return res.status(400).json({
        error: "Malformed JSON request body",
        code: "INVALID_JSON",
        request_id: requestId,
      });
    }

    const message = err instanceof Error ? err.message : "Unknown error";
    logger.error("Unhandled server error", {
      requestId,
      path: req.path,
      method: req.method,
      message,
    });

    return res.status(500).json({
      error: isProduction ? "Internal server error" : message,
      code: "INTERNAL_ERROR",
      request_id: requestId,
    });
  };
}
