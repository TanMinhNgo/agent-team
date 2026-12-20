import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/page-skeleton";
import { getProject, projects } from "@/lib/mock";
import { TaskDetail } from "./task-detail";

export const generateStaticParams = () => projects.flatMap((p) => p.tasks.map((t) => ({ id: p.id, taskId: t.id })));

async function Content({ params }: { params: PageProps<"/projects/[id]/tasks/[taskId]">["params"] }) {
  const { id, taskId } = await params;
  const project = getProject(id);
  const task = project?.tasks.find((t) => t.id === taskId);
  if (!project || !task) notFound();
  return <TaskDetail key={task.id} project={project} task={task} />;
}

export default function TaskPage({ params }: PageProps<"/projects/[id]/tasks/[taskId]">) {
  return <Suspense fallback={<PageSkeleton />}><Content params={params} /></Suspense>;
}
