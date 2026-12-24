import { Suspense } from "react";
import { BoardPage } from "@/components/board/board";
import { PageSkeleton } from "@/components/page-skeleton";

// Params are read inside Suspense so navigation can show the shell instantly.
async function Content({ params }: { params: PageProps<"/projects/[id]">["params"] }) {
  const { id } = await params;
  return <BoardPage key={id} id={id} />;
}

export default function ProjectPage({ params }: PageProps<"/projects/[id]">) {
  return <Suspense fallback={<PageSkeleton />}><Content params={params} /></Suspense>;
}
