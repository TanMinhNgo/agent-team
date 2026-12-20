import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/page-skeleton";
import { getProject, projects } from "@/lib/mock";
import { PlanReview } from "./plan-review";

export const generateStaticParams = () => projects.map((p) => ({ id: p.id }));

async function Content({ params }: { params: PageProps<"/projects/[id]/plan">["params"] }) {
  const project = getProject((await params).id);
  if (!project) notFound();
  return <PlanReview key={project.id} project={project} />;
}

export default function PlanPage({ params }: PageProps<"/projects/[id]/plan">) {
  return <Suspense fallback={<PageSkeleton />}><Content params={params} /></Suspense>;
}
