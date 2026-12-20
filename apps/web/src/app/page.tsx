import { Board } from "@/components/board";
import { projects, queues } from "@/lib/mock";

export default function Home() {
  return <Board projects={projects} queues={queues} />;
}
