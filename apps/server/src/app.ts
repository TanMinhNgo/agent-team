import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { json } from "express";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { EmptyRequest } from "@agent-team/shared";
import { ProjectsController, SettingsController } from "./controllers.js";
import { PHASE_EXECUTION, noExecution, type PhaseExecutionPort } from "./execution-port.js";
import { ApiError, ApiErrorFilter, localRequests, parse, respondError } from "./http.js";
import { ProjectEvents } from "./project-events.js";
import { DB, ProjectsService } from "./projects.js";
import { REDIS_URL, SETTINGS_DIR, SettingsService } from "./settings.js";
import type { Database } from "./runtime.js";

type Options = {
  db: Database;
  webOrigin: string;
  configDir: string;
  redisUrl: string;
  execution?: PhaseExecutionPort;
};

export async function createApp(options: Options) {
  @Module({
    controllers: [ProjectsController, SettingsController],
    providers: [
      ProjectsService, ProjectEvents, SettingsService,
      { provide: DB, useValue: options.db },
      { provide: PHASE_EXECUTION, useValue: options.execution ?? noExecution },
      { provide: SETTINGS_DIR, useValue: options.configDir },
      { provide: REDIS_URL, useValue: options.redisUrl },
    ],
  })
  class AppModule {}

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false, logger: ["error", "warn"], abortOnError: false,
  });
  app.disable("x-powered-by");
  app.setGlobalPrefix("api");
  app.use(localRequests(options.webOrigin));
  app.enableCors({ origin: options.webOrigin, methods: ["GET", "HEAD", "POST", "PUT", "PATCH"],
    allowedHeaders: ["Content-Type"], maxAge: 600 });
  const validateQuery: RequestHandler = (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      parse(EmptyRequest, req.query);
      if (req.method === "GET" || req.method === "HEAD") {
        if (req.headers["transfer-encoding"] || Number(req.headers["content-length"]) > 0) {
          throw new ApiError(400, "VALIDATION_ERROR", "Unexpected request body");
        }
      } else if (!req.is("application/json") &&
          (req.headers["transfer-encoding"] || Number(req.headers["content-length"]) > 0)) {
        throw new ApiError(400, "VALIDATION_ERROR", "Use application/json for request bodies");
      }
      next();
    } catch (error) {
      respondError(error, res);
    }
  };
  app.use(validateQuery);
  app.use(json({ limit: "2mb" }));
  const handleJsonError: ErrorRequestHandler = (error, _req, res, _next) => {
    respondError(error.status === 413
      ? new ApiError(413, "BODY_TOO_LARGE", "Request body exceeds the size limit")
      : new ApiError(400, "VALIDATION_ERROR", "Malformed JSON request body"), res);
  };
  app.use(handleJsonError);
  app.useGlobalFilters(new ApiErrorFilter());
  return app;
}
