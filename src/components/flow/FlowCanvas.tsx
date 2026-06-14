import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AnimatePresence, motion } from "framer-motion";
import {
  Sparkles,
  Plus,
  Minus,
  Maximize2,
  Mail,
  FileSpreadsheet,
  FileText,
  Presentation,
  Paperclip,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Circle,
  X,
  Search,
  Bell,
  Calendar,
  User,
  Trash2,
  Link2,
  Move,
  PlusCircle,
} from "lucide-react";
import {
  nodes as seedNodes,
  edges as seedEdges,
  project as seedProject,
  NODE_W,
  NODE_H,
  type FlowNode,
  type FlowEdge,
  type NodeStatus,
  type Attachment,
} from "./data";
import { generateFlow } from "@/lib/api/flow.functions";

const statusColor: Record<NodeStatus, string> = {
  done: "var(--node-done)",
  in_progress: "var(--node-progress)",
  blocked: "var(--node-blocked)",
  todo: "var(--node-todo)",
};

const statusLabel: Record<NodeStatus, string> = {
  done: "Done",
  in_progress: "In progress",
  blocked: "Blocked",
  todo: "Upcoming",
};

function StatusDot({ status }: { status: NodeStatus }) {
  const Icon =
    status === "done" ? CheckCircle2 : status === "blocked" ? AlertTriangle : status === "in_progress" ? Clock : Circle;
  return <Icon size={14} style={{ color: statusColor[status] }} />;
}

function attIcon(kind: Attachment["kind"]) {
  switch (kind) {
    case "email":
      return Mail;
    case "xlsx":
      return FileSpreadsheet;
    case "ppt":
      return Presentation;
    default:
      return FileText;
  }
}

function kindFromFile(file: File): Attachment["kind"] {
  const n = file.name.toLowerCase();
  if (n.endsWith(".eml") || n.endsWith(".msg")) return "email";
  if (n.endsWith(".ppt") || n.endsWith(".pptx") || file.type.includes("presentation")) return "ppt";
  if (n.endsWith(".xls") || n.endsWith(".xlsx") || n.endsWith(".csv") || file.type.includes("sheet")) return "xlsx";
  if (n.endsWith(".pdf") || file.type.includes("pdf")) return "pdf";
  return "doc";
}

function kindLabel(k: Attachment["kind"]) {
  return k === "xlsx" ? "Excel" : k === "ppt" ? "Slides" : k === "email" ? "Email" : k === "pdf" ? "PDF" : "Doc";
}

function kindAccent(k: Attachment["kind"]) {
  switch (k) {
    case "xlsx":
      return "oklch(0.72 0.18 150)";
    case "ppt":
      return "oklch(0.72 0.18 35)";
    case "email":
      return "oklch(0.72 0.16 240)";
    case "pdf":
      return "oklch(0.7 0.2 20)";
    default:
      return "oklch(0.72 0.05 250)";
  }
}

// Cubic bezier path between two node centers
function edgePath(a: FlowNode, b: FlowNode) {
  const x1 = a.x + NODE_W;
  const y1 = a.y + NODE_H / 2;
  const x2 = b.x;
  const y2 = b.y + NODE_H / 2;
  const dx = Math.max(60, (x2 - x1) / 2);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

const CANVAS_W = 2100;
const CANVAS_H = 1000;

export default function FlowCanvas() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);
  const [tx, setTx] = useState(80);
  const [ty, setTy] = useState(40);
  const [selected, setSelected] = useState<string | null>(null);
  const dragRef = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [genStep, setGenStep] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [genError, setGenError] = useState<string | null>(null);
  const [flowNodes, setFlowNodes] = useState<FlowNode[]>(seedNodes);
  const [flowEdges, setFlowEdges] = useState<FlowEdge[]>(seedEdges);
  const [project, setProject] = useState(seedProject);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<number | null>(null);

  const runGenerate = useServerFn(generateFlow);
  const [attMap, setAttMap] = useState<Record<string, Attachment[]>>(() =>
    Object.fromEntries(seedNodes.map((n) => [n.id, n.attachments])),
  );

  const liveNodes = useMemo<FlowNode[]>(
    () => flowNodes.map((n) => ({ ...n, attachments: attMap[n.id] ?? n.attachments ?? [] })),
    [attMap, flowNodes],
  );
  const selectedNode = useMemo(() => liveNodes.find((n) => n.id === selected) ?? null, [selected, liveNodes]);

  function addFiles(nodeId: string, files: FileList | File[]) {
    const arr = Array.from(files);
    if (!arr.length) return;
    setAttMap((prev) => {
      const cur = prev[nodeId] ?? [];
      const next = [
        ...cur,
        ...arr.map((f, i) => ({
          id: `drop-${nodeId}-${Date.now()}-${i}`,
          name: f.name,
          kind: kindFromFile(f),
          meta: `${(f.size / 1024).toFixed(0)} KB · just now`,
        })),
      ];
      return { ...prev, [nodeId]: next };
    });
  }

  // Auto-fit on mount
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const fit = () => {
      const { clientWidth: w, clientHeight: h } = el;
      const s = Math.min(w / (CANVAS_W + 200), h / (CANVAS_H + 200));
      setScale(s);
      setTx((w - CANVAS_W * s) / 2);
      setTy((h - CANVAS_H * s) / 2);
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  // Wheel zoom toward cursor
  function onWheel(e: React.WheelEvent) {
    e.preventDefault();
    const rect = wrapRef.current!.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const delta = -e.deltaY * 0.0015;
    const next = Math.min(2.5, Math.max(0.15, scale * (1 + delta)));
    const k = next / scale;
    setTx(cx - (cx - tx) * k);
    setTy(cy - (cy - ty) * k);
    setScale(next);
  }

  function onPointerDown(e: React.PointerEvent) {
    if ((e.target as HTMLElement).closest("[data-node]")) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY, tx, ty };
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!dragRef.current) return;
    setTx(dragRef.current.tx + (e.clientX - dragRef.current.x));
    setTy(dragRef.current.ty + (e.clientY - dragRef.current.y));
  }
  function onPointerUp() {
    dragRef.current = null;
  }

  // Zoom into a node
  function focusNode(id: string) {
    if (connectFrom) {
      completeConnect(id);
      return;
    }
    const n = flowNodes.find((x) => x.id === id);
    if (!n || !wrapRef.current) return;
    const { clientWidth: w, clientHeight: h } = wrapRef.current;
    const targetScale = 1.4;
    const cx = n.x + NODE_W / 2;
    const cy = n.y + NODE_H / 2;
    setScale(targetScale);
    setTx(w / 2 - cx * targetScale - 180); // shift left to make room for detail panel
    setTy(h / 2 - cy * targetScale);
    setSelected(id);
  }

  function addNode() {
    const el = wrapRef.current;
    if (!el) return;
    const cx = (el.clientWidth / 2 - tx) / scale - NODE_W / 2;
    const cy = (el.clientHeight / 2 - ty) / scale - NODE_H / 2;
    const id = `n-${Date.now().toString(36)}`;
    const node: FlowNode = {
      id,
      title: "New step",
      owner: "Unassigned",
      ownerInitials: "—",
      deadline: "—",
      status: "todo",
      progress: 0,
      summary: "Newly added step. Click to add details, owner, and dependencies.",
      attachments: [],
      x: Math.max(20, cx),
      y: Math.max(20, cy),
    };
    setFlowNodes((prev) => [...prev, node]);
    setAttMap((prev) => ({ ...prev, [id]: [] }));
  }

  function deleteNode(id: string) {
    setFlowNodes((prev) => prev.filter((n) => n.id !== id));
    setFlowEdges((prev) => prev.filter((e) => e.from !== id && e.to !== id));
    if (selected === id) setSelected(null);
    if (connectFrom === id) setConnectFrom(null);
  }

  function startConnect(id: string) {
    setConnectFrom(id);
    setSelectedEdge(null);
  }

  function completeConnect(toId: string) {
    if (!connectFrom) return;
    if (connectFrom !== toId) {
      setFlowEdges((prev) =>
        prev.some((e) => e.from === connectFrom && e.to === toId)
          ? prev
          : [...prev, { from: connectFrom, to: toId }],
      );
    }
    setConnectFrom(null);
  }

  function toggleEdgeBlock(i: number) {
    setFlowEdges((prev) =>
      prev.map((e, idx) => (idx === i ? { ...e, label: e.label === "blocks" ? undefined : "blocks" } : e)),
    );
  }

  function deleteEdge(i: number) {
    setFlowEdges((prev) => prev.filter((_, idx) => idx !== i));
    setSelectedEdge(null);
  }

  function moveNode(id: string, dx: number, dy: number) {
    setFlowNodes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, x: Math.max(0, n.x + dx), y: Math.max(0, n.y + dy) } : n)),
    );
  }

  function resetView() {
    if (!wrapRef.current) return;
    const { clientWidth: w, clientHeight: h } = wrapRef.current;
    const s = Math.min(w / (CANVAS_W + 200), h / (CANVAS_H + 200));
    setScale(s);
    setTx((w - CANVAS_W * s) / 2);
    setTy((h - CANVAS_H * s) / 2);
    setSelected(null);
  }

  function zoomBy(f: number) {
    if (!wrapRef.current) return;
    const { clientWidth: w, clientHeight: h } = wrapRef.current;
    const cx = w / 2,
      cy = h / 2;
    const next = Math.min(2.5, Math.max(0.15, scale * f));
    const k = next / scale;
    setTx(cx - (cx - tx) * k);
    setTy(cy - (cy - ty) * k);
    setScale(next);
  }

  function openAI() {
    setAiOpen(true);
    setGenError(null);
    if (genStep === "loading") return;
    setGenStep("idle");
  }

  async function handleGenerate(prompt: string) {
    setGenStep("loading");
    setGenError(null);
    try {
      const result = await runGenerate({ data: { prompt } });
      const COL_W = 400;
      const ROW_H = NODE_H + 60;
      const X0 = 100;
      const Y0 = 80;
      const newNodes: FlowNode[] = result.nodes.map((n) => ({
        id: n.id,
        title: n.title,
        owner: n.owner,
        ownerInitials: n.ownerInitials.slice(0, 2).toUpperCase(),
        deadline: n.deadline,
        status: n.status as NodeStatus,
        progress: n.progress,
        summary: n.summary,
        blockers: n.blockers,
        done: n.done,
        missing: n.missing,
        attachments: [],
        x: X0 + n.column * COL_W,
        y: Y0 + n.row * ROW_H,
      }));
      const ids = new Set(newNodes.map((n) => n.id));
      const newEdges: FlowEdge[] = result.edges.filter((e) => ids.has(e.from) && ids.has(e.to));
      setFlowNodes(newNodes);
      setFlowEdges(newEdges);
      setAttMap(Object.fromEntries(newNodes.map((n) => [n.id, []])));
      setProject({
        ...seedProject,
        name: result.projectName,
        code: result.projectCode,
        generatedAt: `Generated by Flowdeck AI · just now`,
      });
      setSelected(null);
      setGenStep("done");
    } catch (e) {
      setGenError(e instanceof Error ? e.message : "Generation failed");
      setGenStep("error");
    }
  }

  return (
    <div className="relative h-screen w-screen overflow-hidden text-foreground" style={{ background: "var(--canvas-bg)" }}>
      <TopBar onAI={openAI} onAddNode={addNode} project={project} />

      {connectFrom && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 px-3 py-1.5 rounded-full bg-cyan-500/15 border border-cyan-300/40 text-cyan-200 text-xs flex items-center gap-2 backdrop-blur-xl">
          <Link2 size={12} /> Click a target box to connect — or
          <button onClick={() => setConnectFrom(null)} className="underline hover:text-white">
            cancel
          </button>
        </div>
      )}

      {/* Canvas viewport */}
      <div
        ref={wrapRef}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
        onClick={() => setSelectedEdge(null)}
        className="absolute inset-0 cursor-grab active:cursor-grabbing select-none"
        style={{
          backgroundImage:
            "linear-gradient(var(--grid-color) 1px, transparent 1px), linear-gradient(90deg, var(--grid-color) 1px, transparent 1px)",
          backgroundSize: `${40 * scale}px ${40 * scale}px`,
          backgroundPosition: `${tx}px ${ty}px`,
        }}
      >
        <motion.div
          animate={{ x: tx, y: ty, scale }}
          transition={{ type: "spring", stiffness: 180, damping: 28, mass: 0.7 }}
          style={{ width: CANVAS_W, height: CANVAS_H, transformOrigin: "0 0" }}
          className="absolute top-0 left-0"
        >
          {/* Edges */}
          <svg width={CANVAS_W} height={CANVAS_H} className="absolute inset-0" style={{ pointerEvents: "none" }}>
            <defs>
              <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="oklch(0.75 0.05 250)" />
              </marker>
              <marker id="arr-blocked" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--node-blocked)" />
              </marker>
              <marker id="arr-sel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="oklch(0.85 0.18 200)" />
              </marker>
            </defs>
            {flowEdges.map((e, i) => {
              const a = flowNodes.find((n) => n.id === e.from);
              const b = flowNodes.find((n) => n.id === e.to);
              if (!a || !b) return null;
              const blocked = e.label === "blocks";
              const isSel = selectedEdge === i;
              const stroke = isSel
                ? "oklch(0.85 0.18 200)"
                : blocked
                ? "var(--node-blocked)"
                : "oklch(0.75 0.05 250 / 0.55)";
              const marker = isSel ? "url(#arr-sel)" : blocked ? "url(#arr-blocked)" : "url(#arr)";
              return (
                <g key={i}>
                  <motion.path
                    initial={{ pathLength: 0, opacity: 0 }}
                    animate={{ pathLength: 1, opacity: 1 }}
                    transition={{ duration: 1.2, delay: 0.2 + i * 0.08, ease: "easeOut" }}
                    d={edgePath(a, b)}
                    stroke={stroke}
                    strokeWidth={isSel ? 3 : blocked ? 2.5 : 1.8}
                    strokeDasharray={blocked ? "8 6" : undefined}
                    fill="none"
                    markerEnd={marker}
                    style={{ pointerEvents: "none" }}
                  />
                  {/* Wide invisible hit area for clicking the edge */}
                  <path
                    d={edgePath(a, b)}
                    stroke="transparent"
                    strokeWidth={20}
                    fill="none"
                    style={{ pointerEvents: "stroke", cursor: "pointer" }}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setSelectedEdge(i);
                    }}
                  />
                  {e.label && (
                    <text
                      x={(a.x + NODE_W + b.x) / 2}
                      y={(a.y + b.y) / 2 + NODE_H / 2 - 8}
                      fill="var(--node-blocked)"
                      fontSize="13"
                      fontWeight={600}
                      textAnchor="middle"
                      style={{ textShadow: "0 0 8px rgba(0,0,0,0.6)", pointerEvents: "none" }}
                    >
                      {e.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {/* Edge toolbar (for selected arrow) */}
          {selectedEdge !== null && (() => {
            const e = flowEdges[selectedEdge];
            if (!e) return null;
            const a = flowNodes.find((n) => n.id === e.from);
            const b = flowNodes.find((n) => n.id === e.to);
            if (!a || !b) return null;
            const mx = (a.x + NODE_W + b.x) / 2;
            const my = (a.y + b.y) / 2 + NODE_H / 2;
            return (
              <div
                className="absolute z-10 flex items-center gap-1 rounded-lg border border-white/15 bg-black/80 p-1 backdrop-blur-xl shadow-2xl"
                style={{ left: mx, top: my, transform: "translate(-50%, -50%)" }}
                onClick={(ev) => ev.stopPropagation()}
              >
                <button
                  onClick={() => toggleEdgeBlock(selectedEdge)}
                  className={`px-2 py-1 rounded-md text-[11px] flex items-center gap-1 ${
                    e.label === "blocks" ? "bg-red-500/20 text-red-200" : "hover:bg-white/10 text-white/70"
                  }`}
                  title="Toggle blocking dependency"
                >
                  <AlertTriangle size={11} /> {e.label === "blocks" ? "Blocking" : "Mark blocking"}
                </button>
                <div className="w-px h-4 bg-white/10" />
                <button
                  onClick={() => deleteEdge(selectedEdge)}
                  className="p-1.5 rounded-md hover:bg-red-500/20 text-red-300"
                  title="Delete arrow"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            );
          })()}

          {/* Nodes */}
          {liveNodes.map((n, i) => (
            <NodeCard
              key={n.id}
              node={n}
              index={i}
              selected={selected === n.id}
              zoom={scale}
              connectMode={!!connectFrom}
              isConnectSource={connectFrom === n.id}
              onClick={() => focusNode(n.id)}
              onDelete={() => deleteNode(n.id)}
              onStartConnect={() => startConnect(n.id)}
              onMove={(dx, dy) => moveNode(n.id, dx, dy)}
              onDropFiles={(files) => addFiles(n.id, files)}
            />
          ))}
        </motion.div>
      </div>

      {/* Controls */}
      <div className="absolute bottom-6 left-6 flex items-center gap-1 rounded-xl border border-white/10 bg-black/40 p-1 backdrop-blur-xl shadow-2xl">
        <button onClick={() => zoomBy(0.8)} className="p-2 hover:bg-white/10 rounded-lg" aria-label="Zoom out">
          <Minus size={16} />
        </button>
        <div className="px-2 text-xs tabular-nums text-white/70 w-14 text-center">{Math.round(scale * 100)}%</div>
        <button onClick={() => zoomBy(1.25)} className="p-2 hover:bg-white/10 rounded-lg" aria-label="Zoom in">
          <Plus size={16} />
        </button>
        <div className="w-px h-5 bg-white/10 mx-1" />
        <button onClick={resetView} className="p-2 hover:bg-white/10 rounded-lg flex items-center gap-1.5 text-xs">
          <Maximize2 size={14} /> Fit
        </button>
        <div className="w-px h-5 bg-white/10 mx-1" />
        <button
          onClick={addNode}
          className="p-2 hover:bg-white/10 rounded-lg flex items-center gap-1.5 text-xs"
          title="Add a new box at the center"
        >
          <PlusCircle size={14} /> Add box
        </button>
      </div>

      <Legend />

      {/* Detail panel */}
      <AnimatePresence>
        {selectedNode && (
          <DetailPanel
            node={selectedNode}
            onClose={resetView}
            onDelete={() => deleteNode(selectedNode.id)}
            onConnect={() => startConnect(selectedNode.id)}
            onDropFiles={(files) => addFiles(selectedNode.id, files)}
          />
        )}
      </AnimatePresence>

      {/* AI generation overlay */}
      <AnimatePresence>
        {aiOpen && (
          <AIOverlay
            step={genStep}
            error={genError}
            stats={genStep === "done" ? { nodes: flowNodes.length, edges: flowEdges.length } : null}
            onGenerate={handleGenerate}
            onClose={() => setAiOpen(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function NodeCard({
  node,
  index,
  selected,
  zoom,
  connectMode,
  isConnectSource,
  onClick,
  onDelete,
  onStartConnect,
  onMove,
  onDropFiles,
}: {
  node: FlowNode;
  index: number;
  selected: boolean;
  zoom: number;
  connectMode: boolean;
  isConnectSource: boolean;
  onClick: () => void;
  onDelete: () => void;
  onStartConnect: () => void;
  onMove: (dx: number, dy: number) => void;
  onDropFiles: (files: FileList) => void;
}) {
  const color = statusColor[node.status];
  const [over, setOver] = useState(false);
  const dragRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const showDetail = zoom >= 0.9;
  const isConnectTarget = connectMode && !isConnectSource;
  return (
    <motion.div
      data-node
      initial={{ opacity: 0, y: 16, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ delay: 0.15 + index * 0.06, type: "spring", stiffness: 220, damping: 24 }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest("[data-noctrl]")) return;
        e.stopPropagation();
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        dragRef.current = { x: e.clientX, y: e.clientY, moved: false };
      }}
      onPointerMove={(e) => {
        const d = dragRef.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (!d.moved && Math.hypot(dx, dy) > 4) d.moved = true;
        if (d.moved) {
          d.x = e.clientX;
          d.y = e.clientY;
          onMove(dx / zoom, dy / zoom);
        }
      }}
      onPointerUp={() => {
        const d = dragRef.current;
        dragRef.current = null;
        if (d && !d.moved) onClick();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!over) setOver(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        if (e.dataTransfer?.files?.length) onDropFiles(e.dataTransfer.files);
      }}
      className="absolute cursor-pointer group"
      style={{ left: node.x, top: node.y, width: NODE_W, height: NODE_H }}
    >
      <div
        className="relative h-full w-full rounded-2xl border backdrop-blur-md transition-shadow"
        style={{
          background: "linear-gradient(160deg, oklch(0.22 0.02 250 / 0.92), oklch(0.16 0.02 250 / 0.92))",
          borderColor:
            over || isConnectSource || isConnectTarget
              ? "oklch(0.85 0.18 200)"
              : selected
              ? color
              : "oklch(1 0 0 / 0.1)",
          borderStyle: isConnectTarget ? "dashed" : "solid",
          boxShadow: over || isConnectSource
            ? "0 0 0 2px oklch(0.85 0.18 200), 0 20px 60px -20px oklch(0.7 0.2 200)"
            : selected
            ? `0 0 0 2px ${color}, 0 30px 80px -20px ${color}`
            : "0 10px 30px -10px rgba(0,0,0,0.6)",
        }}
      >
        <div className="absolute top-0 left-0 h-1 w-full rounded-t-2xl" style={{ background: color, opacity: 0.85 }} />

        {/* Hover toolbar */}
        <div
          data-noctrl
          className="absolute -top-3 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity z-10"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={onStartConnect}
            className="size-6 grid place-items-center rounded-md bg-black/70 border border-white/15 text-white/80 hover:bg-cyan-500/30 hover:text-cyan-200"
            title="Draw arrow from this box"
          >
            <Link2 size={11} />
          </button>
          <button
            onClick={onDelete}
            className="size-6 grid place-items-center rounded-md bg-black/70 border border-white/15 text-white/80 hover:bg-red-500/30 hover:text-red-200"
            title="Delete this box"
          >
            <Trash2 size={11} />
          </button>
          <div className="size-6 grid place-items-center rounded-md bg-black/70 border border-white/15 text-white/50" title="Drag to move">
            <Move size={11} />
          </div>
        </div>

        <div className="p-4 flex flex-col h-full">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-widest text-white/40 mb-0.5 flex items-center gap-1.5">
                <StatusDot status={node.status} />
                {statusLabel[node.status]}
              </div>
              <div className="font-semibold text-[15px] leading-tight text-white">{node.title}</div>
            </div>
            <Avatar initials={node.ownerInitials} />
          </div>

          <div className="mt-2 flex items-center gap-3 text-[11px] text-white/55">
            <span className="flex items-center gap-1">
              <User size={10} />
              {node.owner}
            </span>
            <span className="flex items-center gap-1">
              <Calendar size={10} />
              {node.deadline}
            </span>
          </div>

          {/* Files dropped directly into the box */}
          <div className="mt-3 flex-1 min-h-0">
            <div className="flex items-center justify-between mb-1.5">
              <div className="text-[10px] uppercase tracking-widest text-white/40 flex items-center gap-1.5">
                <Paperclip size={10} /> Files · {node.attachments.length}
              </div>
              {over && <span className="text-[10px] text-cyan-300">Drop to attach</span>}
            </div>
            <div className="grid grid-cols-2 gap-1.5 overflow-hidden" style={{ maxHeight: 110 }}>
              {node.attachments.slice(0, showDetail ? 4 : 3).map((a) => {
                const Icon = attIcon(a.kind);
                const accent = kindAccent(a.kind);
                return (
                  <div
                    key={a.id}
                    className="flex items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-1 min-w-0"
                    title={a.name}
                  >
                    <div
                      className="size-5 rounded grid place-items-center shrink-0"
                      style={{ background: `color-mix(in oklab, ${accent} 25%, transparent)`, color: accent }}
                    >
                      <Icon size={11} />
                    </div>
                    <div className="min-w-0 leading-tight">
                      <div className="text-[10px] text-white/85 truncate">{a.name}</div>
                      {showDetail && <div className="text-[9px] text-white/40 truncate">{kindLabel(a.kind)}</div>}
                    </div>
                  </div>
                );
              })}
              <div
                className="flex items-center justify-center gap-1 rounded-md border border-dashed border-white/15 px-1.5 py-1 text-[10px] text-white/45"
                style={{ borderColor: over ? "oklch(0.85 0.18 200)" : undefined }}
              >
                <Plus size={10} /> Drop file
              </div>
            </div>
          </div>

          <div className="mt-3">
            <div className="flex items-center justify-between text-[11px] text-white/50 mb-1.5">
              <span className="tabular-nums">{node.progress}%</span>
              <span className="text-[10px] text-white/35">Click to zoom in</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-white/5 overflow-hidden">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${node.progress}%` }}
                transition={{ delay: 0.6 + index * 0.05, duration: 0.9, ease: "easeOut" }}
                className="h-full rounded-full"
                style={{ background: color }}
              />
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function Avatar({ initials }: { initials: string }) {
  return (
    <div className="size-8 rounded-full grid place-items-center text-[11px] font-semibold bg-white/10 text-white border border-white/15">
      {initials}
    </div>
  );
}

function TopBar({
  onAI,
  onAddNode,
  project,
}: {
  onAI: () => void;
  onAddNode: () => void;
  project: { code: string; name: string };
}) {
  return (
    <div className="absolute top-0 inset-x-0 z-20 px-5 py-3 flex items-center gap-4 border-b border-white/5 bg-black/30 backdrop-blur-xl">
      <div className="flex items-center gap-2">
        <div className="size-7 rounded-lg grid place-items-center" style={{ background: "linear-gradient(135deg, oklch(0.7 0.2 270), oklch(0.65 0.2 200))" }}>
          <Sparkles size={14} className="text-white" />
        </div>
        <div className="font-semibold tracking-tight">Flowdeck</div>
      </div>
      <div className="h-5 w-px bg-white/10" />
      <div className="flex items-center gap-2 text-sm">
        <span className="text-white/40">{project.code}</span>
        <span className="font-medium">{project.name}</span>
        <span className="ml-2 text-[10px] uppercase tracking-widest px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/20">
          Live
        </span>
      </div>
      <div className="ml-auto flex items-center gap-2">
        <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs text-white/50 w-64">
          <Search size={12} /> Search nodes, owners, files…
        </div>
        <button className="p-2 rounded-lg hover:bg-white/10 text-white/70">
          <Bell size={16} />
        </button>
        <button
          onClick={onAddNode}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-sm text-white/85 border border-white/10 bg-white/[0.04] hover:bg-white/10"
          title="Add a new box"
        >
          <PlusCircle size={14} /> Add box
        </button>
        <button
          onClick={onAI}
          className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium text-white shadow-lg transition-transform hover:scale-[1.02]"
          style={{ background: "linear-gradient(135deg, oklch(0.65 0.22 280), oklch(0.6 0.22 200))", boxShadow: "var(--glow-primary)" }}
        >
          <Sparkles size={14} /> Generate flow
        </button>
        <div className="flex -space-x-2 ml-1">
          {["MH", "DA", "PS", "KW"].map((i) => (
            <div key={i} className="size-7 rounded-full grid place-items-center text-[10px] font-semibold bg-white/10 border-2 border-[oklch(0.18_0.02_250)] text-white">
              {i}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Legend() {
  const items: NodeStatus[] = ["done", "in_progress", "blocked", "todo"];
  return (
    <div className="absolute bottom-6 right-6 flex items-center gap-3 rounded-xl border border-white/10 bg-black/40 px-3 py-2 backdrop-blur-xl text-xs">
      {items.map((s) => (
        <div key={s} className="flex items-center gap-1.5 text-white/70">
          <span className="size-2 rounded-full" style={{ background: statusColor[s] }} />
          {statusLabel[s]}
        </div>
      ))}
    </div>
  );
}

function DetailPanel({
  node,
  onClose,
  onDelete,
  onConnect,
  onDropFiles,
}: {
  node: FlowNode;
  onClose: () => void;
  onDelete: () => void;
  onConnect: () => void;
  onDropFiles: (files: FileList) => void;
}) {
  const color = statusColor[node.status];
  const [over, setOver] = useState(false);
  return (
    <motion.div
      initial={{ x: 480, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 480, opacity: 0 }}
      transition={{ type: "spring", stiffness: 220, damping: 28 }}
      className="absolute top-14 right-0 bottom-0 w-[440px] z-30 border-l border-white/10 bg-[oklch(0.14_0.02_250)/0.85] backdrop-blur-2xl overflow-y-auto"
      style={{ background: "linear-gradient(180deg, oklch(0.16 0.02 250 / 0.95), oklch(0.12 0.02 250 / 0.95))" }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!over) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (e.dataTransfer?.files?.length) onDropFiles(e.dataTransfer.files);
      }}
    >
      <div className="p-6 sticky top-0 backdrop-blur-xl border-b border-white/10 z-10" style={{ background: "oklch(0.14 0.02 250 / 0.7)" }}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[10px] uppercase tracking-widest text-white/40 mb-1 flex items-center gap-1.5">
              <StatusDot status={node.status} /> {statusLabel[node.status]}
            </div>
            <h2 className="text-xl font-semibold leading-tight">{node.title}</h2>
            <div className="text-xs text-white/50 mt-1">
              Owner · {node.owner} · Due {node.deadline}
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10">
            <X size={16} />
          </button>
        </div>
        <div className="mt-4">
          <div className="flex items-center justify-between text-[11px] text-white/50 mb-1">
            <span>Progress</span>
            <span className="tabular-nums">{node.progress}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/5 overflow-hidden">
            <motion.div initial={{ width: 0 }} animate={{ width: `${node.progress}%` }} transition={{ duration: 0.8 }} className="h-full rounded-full" style={{ background: color }} />
          </div>
        </div>
      </div>

      <div className="p-6 space-y-6">
        <Section title="Summary">
          <p className="text-sm text-white/75 leading-relaxed">{node.summary}</p>
        </Section>

        {node.blockers && (
          <Section title="Blockers" accent="var(--node-blocked)">
            <ul className="space-y-2">
              {node.blockers.map((b, i) => (
                <li key={i} className="flex gap-2 text-sm text-white/80">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" style={{ color: "var(--node-blocked)" }} />
                  {b}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {node.done && node.done.length > 0 && (
          <Section title="Completed">
            <ul className="space-y-2">
              {node.done.map((b, i) => (
                <li key={i} className="flex gap-2 text-sm text-white/80">
                  <CheckCircle2 size={14} className="mt-0.5 shrink-0" style={{ color: "var(--node-done)" }} />
                  {b}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {node.missing && node.missing.length > 0 && (
          <Section title="Still missing">
            <ul className="space-y-2">
              {node.missing.map((b, i) => (
                <li key={i} className="flex gap-2 text-sm text-white/80">
                  <Circle size={14} className="mt-0.5 shrink-0 text-white/40" />
                  {b}
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title={`Attachments (${node.attachments.length})`}>
          {node.attachments.length === 0 ? (
            <DropZone active={over} />
          ) : (
            <div className="space-y-2">
              {node.attachments.map((a) => {
                const Icon = attIcon(a.kind);
                return (
                  <motion.div
                    key={a.id}
                    whileHover={{ x: 2 }}
                    className="flex items-center gap-3 p-3 rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.06] cursor-pointer"
                  >
                    <div className="size-9 rounded-lg grid place-items-center bg-white/5 border border-white/10">
                      <Icon size={16} className="text-white/80" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{a.name}</div>
                      <div className="text-[11px] text-white/40 truncate">{a.meta}</div>
                    </div>
                  </motion.div>
                );
              })}
              <DropZone compact active={over} />
            </div>
          )}
        </Section>

        <div className="pt-4 border-t border-white/10 flex gap-2">
          <button
            onClick={() => {
              onConnect();
              onClose();
            }}
            className="flex-1 py-2 rounded-lg text-sm font-medium border border-white/10 bg-white/[0.04] hover:bg-white/10 flex items-center justify-center gap-2"
          >
            <Link2 size={14} /> Draw arrow
          </button>
          <button
            onClick={onDelete}
            className="flex-1 py-2 rounded-lg text-sm font-medium border border-red-500/30 bg-red-500/10 text-red-200 hover:bg-red-500/20 flex items-center justify-center gap-2"
          >
            <Trash2 size={14} /> Delete box
          </button>
        </div>
      </div>
    </motion.div>
  );
}

function Section({ title, children, accent }: { title: string; children: React.ReactNode; accent?: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-widest text-white/40 mb-2 flex items-center gap-1.5">
        {accent && <span className="size-1.5 rounded-full" style={{ background: accent }} />}
        {title}
      </div>
      {children}
    </div>
  );
}

function DropZone({ compact, active }: { compact?: boolean; active?: boolean }) {
  return (
    <div
      className={`rounded-xl border border-dashed grid place-items-center text-xs transition-colors ${
        compact ? "py-4" : "py-8"
      } ${active ? "border-cyan-300/70 bg-cyan-400/5 text-cyan-200" : "border-white/15 text-white/40"}`}
    >
      <div className="flex items-center gap-2">
        <Paperclip size={12} /> Drop email, PPT, or Excel here
      </div>
    </div>
  );
}

function AIOverlay({
  step,
  error,
  stats,
  onGenerate,
  onClose,
}: {
  step: "idle" | "loading" | "done" | "error";
  error: string | null;
  stats: { nodes: number; edges: number } | null;
  onGenerate: (prompt: string) => void;
  onClose: () => void;
}) {
  const [prompt, setPrompt] = useState(
    "Plan a factory localization in Querétaro, 18-month horizon, $14M budget.",
  );
  const examples = [
    "Launch a B2B SaaS pricing revamp across 6 markets by Q4",
    "Migrate our payments stack from Stripe to Adyen in 9 months",
    "Open a 200-seat customer support hub in Lisbon",
  ];
  const loading = step === "loading";
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="absolute inset-0 z-40 grid place-items-center bg-black/60 backdrop-blur-md"
      onClick={loading ? undefined : onClose}
    >
      <motion.div
        initial={{ scale: 0.92, y: 20 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.95, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="w-[560px] rounded-2xl border border-white/10 p-7 shadow-2xl"
        style={{ background: "linear-gradient(160deg, oklch(0.22 0.04 270 / 0.95), oklch(0.14 0.02 250 / 0.95))" }}
      >
        <div className="flex items-center gap-2 mb-4">
          <div className="size-8 rounded-lg grid place-items-center" style={{ background: "linear-gradient(135deg, oklch(0.7 0.2 270), oklch(0.65 0.2 200))" }}>
            <Sparkles size={16} className="text-white" />
          </div>
          <div>
            <div className="font-semibold">Generate project flow</div>
            <div className="text-[11px] text-white/50">Describe the project — Lovable AI maps it into a flowchart</div>
          </div>
          <button onClick={onClose} className="ml-auto p-1.5 rounded-lg hover:bg-white/10">
            <X size={14} />
          </button>
        </div>

        <div className="rounded-xl border border-white/10 bg-black/30 mb-3 focus-within:border-white/30 transition-colors">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            disabled={loading}
            placeholder="e.g. Launch a new EU data center, 12-month plan, $8M capex…"
            className="w-full bg-transparent p-3 text-sm text-white/90 placeholder:text-white/30 outline-none resize-none min-h-[110px]"
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && prompt.trim()) onGenerate(prompt.trim());
            }}
          />
        </div>

        <div className="flex flex-wrap gap-1.5 mb-4">
          {examples.map((ex) => (
            <button
              key={ex}
              disabled={loading}
              onClick={() => setPrompt(ex)}
              className="text-[11px] px-2 py-1 rounded-md border border-white/10 bg-white/[0.03] text-white/60 hover:bg-white/10 hover:text-white/90 disabled:opacity-40"
            >
              {ex}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="space-y-3">
            {["Parsing project type…", "Mapping critical-path stages…", "Assigning owners & deadlines…"].map((t, i) => (
              <motion.div
                key={t}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.35 }}
                className="flex items-center gap-3 text-sm text-white/80"
              >
                <span className="size-2 rounded-full bg-white/60 animate-pulse" />
                {t}
              </motion.div>
            ))}
          </div>
        ) : step === "done" && stats ? (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <div className="flex items-center gap-2 text-sm text-emerald-300 mb-3">
              <CheckCircle2 size={14} /> {stats.nodes} nodes, {stats.edges} dependencies mapped.
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => onGenerate(prompt.trim())}
                disabled={!prompt.trim()}
                className="flex-1 py-2.5 rounded-lg font-medium text-white/80 border border-white/10 hover:bg-white/5 disabled:opacity-40"
              >
                Regenerate
              </button>
              <button
                onClick={onClose}
                className="flex-1 py-2.5 rounded-lg font-medium text-white"
                style={{ background: "linear-gradient(135deg, oklch(0.65 0.22 280), oklch(0.6 0.22 200))" }}
              >
                View flow →
              </button>
            </div>
          </motion.div>
        ) : (
          <div className="space-y-3">
            {error && (
              <div className="text-xs text-red-300 border border-red-500/30 bg-red-500/10 rounded-lg px-3 py-2">
                {error}
              </div>
            )}
            <button
              onClick={() => prompt.trim() && onGenerate(prompt.trim())}
              disabled={!prompt.trim()}
              className="w-full py-2.5 rounded-lg font-medium text-white flex items-center justify-center gap-2 disabled:opacity-40"
              style={{ background: "linear-gradient(135deg, oklch(0.65 0.22 280), oklch(0.6 0.22 200))", boxShadow: "var(--glow-primary)" }}
            >
              <Sparkles size={14} /> Generate flowchart
            </button>
            <div className="text-[10px] text-white/40 text-center">⌘/Ctrl + Enter to generate</div>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}