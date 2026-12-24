import { Suspense } from "react";
import { PageSkeleton } from "@/components/page-skeleton";
import { PlanPage } from "./plan-review";

async function Content({ params }: { params: PageProps<"/projects/[id]/plan">["params"] }) {
  const { id } = await params;
  return <PlanPage key={id} id={id} />;
}

export default function Page({ params }: PageProps<"/projects/[id]/plan">) {
  return <Suspense fallback={<PageSkeleton />}><Content params={params} /></Suspense>;
}
