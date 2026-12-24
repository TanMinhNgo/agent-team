import { Catch, HttpException } from "@nestjs/common";
import type { ArgumentsHost, ExceptionFilter } from "@nestjs/common";
import type { RequestHandler, Response } from "express";
import { EmptyRequest } from "@agent-team/shared";
import type { ApiErrorCode, ApiErrorResponse } from "@agent-team/shared";
import type { z } from "zod";

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: ApiErrorCode, message: string,
    readonly issues?: ApiErrorResponse["issues"]) {
    super(message);
  }
}

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new ApiError(400, "VALIDATION_ERROR", "Invalid request", result.error.issues.map(issue => ({
    path: issue.path.map(part => typeof part === "symbol" ? String(part) : part), message: issue.message,
  })));
}

export function emptyBody(body: unknown) {
  parse(EmptyRequest, body === undefined ? {} : body);
}

function send(response: Response, status: number, code: ApiErrorCode, message: string,
  issues?: ApiErrorResponse["issues"]) {
  response.status(status).json({ code, message, ...(issues && { issues }) } satisfies ApiErrorResponse);
}

export function respondError(error: unknown, response: Response) {
  if (error instanceof ApiError) return send(response, error.status, error.code, error.message, error.issues);
  if (error instanceof HttpException && error.getStatus() === 404) {
    return send(response, 404, "NOT_FOUND", "Route not found");
  }
  if (error instanceof HttpException && error.getStatus() === 400) {
    return send(response, 400, "VALIDATION_ERROR", "Malformed HTTP request");
  }
  console.error("Unhandled API error", error);
  return send(response, 500, "INTERNAL_ERROR", "Internal server error");
}

@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  catch(error: unknown, context: ArgumentsHost) {
    respondError(error, context.switchToHttp().getResponse<Response>());
  }
}

export function localRequests(origin: string): RequestHandler {
  return (req, res, next) => {
    const port = req.socket.localPort;
    const hosts = ["localhost", "127.0.0.1"].map(host => port === 80 ? host : `${host}:${port}`);
    if (!hosts.includes(req.headers.host?.toLowerCase() ?? "")) {
      return send(res, 403, "BAD_HOST", "Host must match the loopback API address");
    }
    const safe = req.method === "GET" || req.method === "HEAD";
    if ((!safe || req.headers.origin !== undefined) && req.headers.origin !== origin) {
      return send(res, 403, "BAD_ORIGIN", "Origin is not allowed");
    }
    next();
  };
}
