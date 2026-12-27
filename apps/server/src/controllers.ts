import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Put, Sse } from "@nestjs/common";
import {
  AskLeadRequest, CliConcurrency, ConnectGithubRequest, CreateProjectRequest, EditPlanTaskRequest, ProjectParams, ReassignTaskRequest, RequestChangesRequest,
  RuleContent, RuleParams, RunParams, SettingsRoles, StopRunRequest, SubmitPlanRequest, TaskParams,
} from "@agent-team/shared";
import { emptyBody, parse } from "./http.js";
import { ProjectsService } from "./projects.js";
import { SettingsService } from "./settings.js";

@Controller("projects")
export class ProjectsController {
  constructor(@Inject(ProjectsService) private readonly projects: ProjectsService) {}

  @Get()
  list() { return this.projects.list(); }

  @Post()
  create(@Body() body: unknown) { return this.projects.create(parse(CreateProjectRequest, body)); }

  @Get(":id")
  detail(@Param() params: unknown) { return this.projects.detail(parse(ProjectParams, params).id); }

  @Post(":id/github")
  @HttpCode(200)
  github(@Param() params: unknown, @Body() body: unknown) {
    return this.projects.connectGithub(parse(ProjectParams, params).id, parse(ConnectGithubRequest, body));
  }

  @Get(":id/plan")
  plan(@Param() params: unknown) { return this.projects.plan(parse(ProjectParams, params).id); }

  @Post(":id/plan")
  submit(@Param() params: unknown, @Body() body: unknown) {
    return this.projects.submitPlan(parse(ProjectParams, params).id, parse(SubmitPlanRequest, body));
  }

  @Patch(":id/plan/tasks/:taskId")
  edit(@Param() params: unknown, @Body() body: unknown) {
    const { id, taskId } = parse(TaskParams, params);
    return this.projects.editPlanTask(id, taskId, parse(EditPlanTaskRequest, body));
  }

  @Post(":id/plan/approve")
  @HttpCode(200)
  approvePlan(@Param() params: unknown, @Body() body: unknown) {
    emptyBody(body);
    return this.projects.approvePlan(parse(ProjectParams, params).id);
  }

  @Post(":id/plan/ask-lead")
  @HttpCode(200)
  askLead(@Param() params: unknown, @Body() body: unknown) {
    return this.projects.askLead(parse(ProjectParams, params).id, parse(AskLeadRequest, body === undefined ? {} : body).note);
  }

  @Post(":id/tasks/:taskId/approve")
  @HttpCode(200)
  approveTask(@Param() params: unknown, @Body() body: unknown) {
    emptyBody(body);
    const { id, taskId } = parse(TaskParams, params);
    return this.projects.act(id, taskId, "approve");
  }

  @Post(":id/tasks/:taskId/request-changes")
  @HttpCode(200)
  requestChanges(@Param() params: unknown, @Body() body: unknown) {
    const { id, taskId } = parse(TaskParams, params);
    return this.projects.act(id, taskId, "request_changes", parse(RequestChangesRequest, body));
  }

  @Post(":id/tasks/:taskId/retry")
  @HttpCode(200)
  retry(@Param() params: unknown, @Body() body: unknown) {
    emptyBody(body);
    const { id, taskId } = parse(TaskParams, params);
    return this.projects.act(id, taskId, "retry");
  }

  @Post(":id/tasks/:taskId/resume")
  @HttpCode(200)
  resume(@Param() params: unknown, @Body() body: unknown) {
    emptyBody(body);
    const { id, taskId } = parse(TaskParams, params);
    return this.projects.act(id, taskId, "resume");
  }

  @Post(":id/tasks/:taskId/stop")
  @HttpCode(200)
  stop(@Param() params: unknown, @Body() body: unknown) {
    const { id, taskId } = parse(TaskParams, params);
    return this.projects.act(id, taskId, "stop", parse(StopRunRequest, body));
  }

  @Post(":id/tasks/:taskId/reassign")
  @HttpCode(200)
  reassign(@Param() params: unknown, @Body() body: unknown) {
    const { id, taskId } = parse(TaskParams, params);
    return this.projects.reassign(id, taskId, parse(ReassignTaskRequest, body));
  }

  @Sse(":id/stream")
  stream(@Param() params: unknown) { return this.projects.stream(parse(ProjectParams, params).id); }
}

@Controller("runs")
export class RunsController {
  constructor(@Inject(ProjectsService) private readonly projects: ProjectsService) {}

  @Get()
  list() { return this.projects.runs(); }

  @Get(":runId/events")
  events(@Param() params: unknown) { return this.projects.runEvents(parse(RunParams, params).runId); }
}

@Controller()
export class SettingsController {
  constructor(@Inject(SettingsService) private readonly settings: SettingsService) {}

  @Get("settings")
  get() { return this.settings.get(); }

  @Put("settings/roles")
  roles(@Body() body: unknown) { return this.settings.setRoles(parse(SettingsRoles, body)); }

  @Put("settings/concurrency")
  concurrency(@Body() body: unknown) { return this.settings.setConcurrency(parse(CliConcurrency, body)); }

  @Put("settings/rules/:layer")
  rule(@Param() params: unknown, @Body() body: unknown) {
    return this.settings.setRule(parse(RuleParams, params).layer, parse(RuleContent, body));
  }

  @Get("status")
  status() { return this.settings.status(); }
}
