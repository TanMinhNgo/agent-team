export function PageSkeleton() {
  return (
    <div className="flex flex-col gap-6 p-6 lg:p-8" aria-busy="true" aria-label="Đang tải">
      <div className="h-9 w-72 animate-pulse rounded-xl bg-black/5" />
      <div className="h-4 w-[min(60ch,100%)] animate-pulse rounded-lg bg-black/5" />
      <div className="h-64 animate-pulse rounded-2xl bg-black/5" />
    </div>
  );
}
