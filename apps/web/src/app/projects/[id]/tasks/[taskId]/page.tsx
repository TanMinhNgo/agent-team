import { Suspense } from "react";
import { PageSkeleton } from "@/components/page-skeleton";
import { TaskPage } from "./task-detail";

async function Content({ params }: { params: PageProps<"/projects/[id]/tasks/[taskId]">["params"] }) {
  const { id, taskId } = await params;
  return <TaskPage key={taskId} projectId={id} taskId={taskId} />;
}

export default function Page({ params }: PageProps<"/projects/[id]/tasks/[taskId]">) {
  return <Suspense fallback={<PageSkeleton />}><Content params={params} /></Suspense>;
}
