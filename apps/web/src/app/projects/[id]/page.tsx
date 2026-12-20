import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Board } from "@/components/board/board";
import { PageSkeleton } from "@/components/page-skeleton";
import { getProject, projects, queues } from "@/lib/mock";

export const generateStaticParams = () => projects.map((p) => ({ id: p.id }));

// Params are read inside Suspense so navigation can show the shell instantly.
async function Content({ params }: { params: PageProps<"/projects/[id]">["params"] }) {
  const project = getProject((await params).id);
  if (!project) notFound();
  return <Board key={project.id} project={project} queues={queues} />;
}

export default function ProjectPage({ params }: PageProps<"/projects/[id]">) {
  return <Suspense fallback={<PageSkeleton />}><Content params={params} /></Suspense>;
}
