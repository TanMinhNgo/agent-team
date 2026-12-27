import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { json } from "express";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { EmptyRequest } from "@agent-team/shared";
import { ProjectsController, RunsController, SettingsController } from "./controllers.js";
import { PHASE_EXECUTION, noExecution, type PhaseExecutionPort } from "./execution-port.js";
import { Execution, type ExecutionOptions } from "./execution.js";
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
  executionOptions?: ExecutionOptions;
};

export async function createApp(options: Options) {
  const runner = options.executionOptions ? new Execution(options.executionOptions, options.redisUrl) : undefined;
  @Module({
    controllers: [ProjectsController, RunsController, SettingsController],
    providers: [
      ProjectsService, ProjectEvents, SettingsService,
      { provide: DB, useValue: options.db },
      { provide: PHASE_EXECUTION, useValue: runner ?? options.execution ?? noExecution },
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
          throw new ApiError(400, "VALIDATION_ERROR", "Yêu cầu này không nhận nội dung.");
        }
      } else if (!req.is("application/json") &&
          (req.headers["transfer-encoding"] || Number(req.headers["content-length"]) > 0)) {
        throw new ApiError(400, "VALIDATION_ERROR", "Hãy gửi nội dung yêu cầu dưới dạng application/json.");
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
      ? new ApiError(413, "BODY_TOO_LARGE", "Nội dung yêu cầu vượt quá giới hạn dung lượng.")
      : new ApiError(400, "VALIDATION_ERROR", "Nội dung JSON của yêu cầu không hợp lệ."), res);
  };
  app.use(handleJsonError);
  app.useGlobalFilters(new ApiErrorFilter());
  if (runner) {
    try {
      await runner.start(options.db, app.get(ProjectEvents), app.get(SettingsService), app.get(ProjectsService));
    } catch (error) {
      await app.close().catch(() => {});
      throw error;
    }
  }
  return app;
}
