"use client";

import { useMemo } from "react";
import { Background, Controls, Handle, MarkerType, MiniMap, Position, ReactFlow, type Edge, type Node, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { NODE_TYPE_COLORS, NODE_TYPE_LABELS, PHASE_ORDER, type ImpactItem, type TraceEdge, type TraceNode } from "@/types/traceability";

const SEVERITY_COLOR = { high: "#dc2626", medium: "#f59e0b", low: "#65a30d" } as const;
const COL_W = 290;
const ROW_H = 92;

interface CardData extends Record<string, unknown> {
  node: TraceNode;
  selected: boolean;
  severity?: ImpactItem["severity"];
  isStart: boolean;
}

function TraceCard({ data }: NodeProps<Node<CardData>>) {
  const { node, selected, severity, isStart } = data;
  const color = NODE_TYPE_COLORS[node.nodeType] ?? "#64748b";
  const ring = isStart ? "#7c3aed" : severity ? SEVERITY_COLOR[severity] : selected ? "#111827" : color;
  return (
    <div
      className="w-[250px] rounded-md bg-card px-2.5 py-1.5 text-left shadow-sm"
      style={{ border: `2px solid ${ring}`, borderLeft: `6px solid ${color}`, opacity: node.status === "superseded" ? 0.6 : 1 }}
      title={node.title}
    >
      <Handle type="target" position={Position.Left} className="!size-1.5 !bg-muted-foreground" />
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-semibold">{node.itemId.length > 26 ? `…${node.itemId.slice(-25)}` : node.itemId}</span>
        <span className="shrink-0 text-[10px] text-muted-foreground">v{node.version} · {node.status}</span>
      </div>
      <p className="truncate text-[11px] text-muted-foreground">{NODE_TYPE_LABELS[node.nodeType] ?? node.nodeType}</p>
      {isStart ? <p className="text-[10px] font-medium text-violet-600">Changed item</p> : severity ? <p className="text-[10px] font-medium" style={{ color: SEVERITY_COLOR[severity] }}>Impacted: {severity}</p> : null}
      <Handle type="source" position={Position.Right} className="!size-1.5 !bg-muted-foreground" />
    </div>
  );
}
const nodeTypes = { trace: TraceCard };

interface Props {
  nodes: TraceNode[];
  edges: TraceEdge[];
  selectedId: string | null;
  impact: { startId: string; items: ImpactItem[] } | null;
  onSelect: (id: string | null) => void;
}

/** Layered layout: one column per SDLC phase (requirements -> deployment), rows ordered by artifact then item id. Deterministic, no layout library. */
export function GraphCanvas({ nodes, edges, selectedId, impact, onSelect }: Props) {
  const { rfNodes, rfEdges } = useMemo(() => {
    const severityById = new Map((impact?.items ?? []).map((i) => [i.node.id, i.severity]));
    const impactEdgeIds = new Set((impact?.items ?? []).flatMap((i) => i.path.map((s) => s.edgeId)));
    const cols = new Map<string, TraceNode[]>();
    for (const n of nodes) {
      const key = n.phase || "other";
      if (!cols.has(key)) cols.set(key, []);
      cols.get(key)!.push(n);
    }
    const order = [...PHASE_ORDER.filter((p) => cols.has(p)), ...[...cols.keys()].filter((k) => !PHASE_ORDER.includes(k))];
    const rfNodes: Node<CardData>[] = [];
    order.forEach((phase, ci) => {
      cols.get(phase)!
        .sort((a, b) => a.artifactType.localeCompare(b.artifactType) || a.nodeType.localeCompare(b.nodeType) || a.version - b.version || a.itemId.localeCompare(b.itemId, undefined, { numeric: true }))
        .forEach((n, ri) => {
          rfNodes.push({ id: n.id, type: "trace", position: { x: ci * COL_W, y: ri * ROW_H }, data: { node: n, selected: n.id === selectedId, severity: severityById.get(n.id), isStart: impact?.startId === n.id } });
        });
    });
    const rfEdges: Edge[] = edges.map((e) => {
      const hot = impactEdgeIds.has(e.id);
      return {
        id: e.id, source: e.source, target: e.target, label: e.type + (e.origin === "inferred" ? " (inferred)" : ""),
        animated: hot, style: { stroke: hot ? "#7c3aed" : "#94a3b8", strokeWidth: hot ? 2.5 : 1.2, strokeDasharray: e.origin === "inferred" ? "5 4" : undefined },
        labelStyle: { fontSize: 9 }, labelBgPadding: [3, 1] as [number, number], markerEnd: { type: MarkerType.ArrowClosed, color: hot ? "#7c3aed" : "#94a3b8" },
      };
    });
    return { rfNodes, rfEdges };
  }, [nodes, edges, selectedId, impact]);

  return (
    <div className="h-[560px] w-full rounded-lg border bg-muted/20" aria-label="SDLC traceability graph">
      <ReactFlow
        nodes={rfNodes} edges={rfEdges} nodeTypes={nodeTypes} fitView minZoom={0.1} maxZoom={1.8}
        nodesConnectable={false} elementsSelectable
        onNodeClick={(_, n) => onSelect(n.id)} onPaneClick={() => onSelect(null)}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={20} />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable nodeColor={(n) => NODE_TYPE_COLORS[(n.data as CardData).node.nodeType] ?? "#64748b"} />
      </ReactFlow>
    </div>
  );
}
