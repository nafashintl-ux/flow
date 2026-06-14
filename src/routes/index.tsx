import { createFileRoute } from "@tanstack/react-router";
import FlowCanvas from "@/components/flow/FlowCanvas";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Flowdeck — Zoomable project intelligence" },
      { name: "description", content: "An internal dashboard where every project is a live, zoomable flowchart with owners, deadlines, and attached context." },
      { property: "og:title", content: "Flowdeck" },
      { property: "og:description", content: "Zoomable project intelligence for teams." },
    ],
  }),
  component: Index,
});

function Index() {
  return <FlowCanvas />;
}
