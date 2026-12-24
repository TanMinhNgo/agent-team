import { Injectable } from "@nestjs/common";
import type { MessageEvent } from "@nestjs/common";
import type { ProjectStreamMessage } from "@agent-team/shared";
import { Observable, Subject } from "rxjs";

type Update = Extract<ProjectStreamMessage, { type: "project.updated" | "task.updated" }>;

@Injectable()
export class ProjectEvents {
  private readonly updates = new Subject<Update>();

  publish(update: Update) {
    this.updates.next(update);
  }

  stream(projectId: string) {
    return new Observable<MessageEvent>(subscriber => {
      const send = (data: ProjectStreamMessage) => subscriber.next({ data });
      const subscription = this.updates.subscribe(update => {
        if (update.projectId === projectId) send(update);
      });
      const timer = setInterval(() => send({ type: "heartbeat", ts: new Date().toISOString() }), 15_000);
      send({ type: "connected", projectId });
      return () => {
        clearInterval(timer);
        subscription.unsubscribe();
      };
    });
  }
}
