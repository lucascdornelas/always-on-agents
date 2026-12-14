import {
  ARCH_NODE_META,
  type ArchNode,
  type ArchitectureSnapshot,
} from '@always-on/shared';

interface ArchitectureDiagramProps {
  snapshot: ArchitectureSnapshot;
  selectedNode: ArchNode | null;
  isNodeActive: (node: ArchNode) => boolean;
  isEdgeActive: (from: string, to: string) => boolean;
  onSelectNode: (node: ArchNode) => void;
}

interface NodePos {
  id: ArchNode;
  x: number;
  y: number;
  w: number;
  h: number;
}

const NODES: NodePos[] = [
  // Row 1: Handler -> Eventbox <-> Worker <-> Agente -> Tool Sender -> Outbox
  { id: 'handler', x: 30, y: 28, w: 124, h: 66 },
  { id: 'eventbox', x: 184, y: 28, w: 126, h: 66 },
  { id: 'worker', x: 340, y: 28, w: 124, h: 66 },
  { id: 'agent', x: 494, y: 28, w: 124, h: 66 },
  { id: 'tool_sender', x: 648, y: 28, w: 132, h: 66 },
  { id: 'outbox', x: 810, y: 28, w: 124, h: 66 },
  // Row 2: Memória | Permissões & Credenciais
  { id: 'memory', x: 365, y: 142, w: 224, h: 62 },
  { id: 'permissions', x: 655, y: 142, w: 252, h: 62 },
  // Row 3: Background Job <-> Timers
  { id: 'background_job', x: 184, y: 244, w: 170, h: 62 },
  { id: 'timers', x: 520, y: 244, w: 170, h: 62 },
];

function getNodeBadge(node: ArchNode, snapshot: ArchitectureSnapshot): {
  text: string;
  tone: 'info' | 'warning' | 'danger' | 'neutral';
} | null {
  if (node === 'eventbox') {
    const pending = snapshot.eventbox.filter(
      (e) => e.status === 'pending' || e.status === 'processing'
    ).length;
    if (pending > 0) return { text: `${pending} em fila`, tone: 'info' };
    return { text: `${snapshot.eventbox.length} total`, tone: 'neutral' };
  }
  if (node === 'worker') {
    if (snapshot.controls.workerPaused) return { text: 'PAUSADO', tone: 'warning' };
    const processing = snapshot.eventbox.filter((e) => e.status === 'processing').length;
    return processing > 0
      ? { text: `${processing} ativo`, tone: 'info' }
      : { text: 'Livre', tone: 'neutral' };
  }
  if (node === 'outbox') {
    if (snapshot.controls.outboxPaused) return { text: 'PAUSADO', tone: 'warning' };
    const awaiting = snapshot.outbox.filter((o) => o.status === 'awaiting_approval').length;
    const failed = snapshot.outbox.filter((o) => o.status === 'failed').length;
    if (failed > 0) return { text: `${failed} falha(s)`, tone: 'danger' };
    if (awaiting > 0) return { text: `${awaiting} aprovação`, tone: 'warning' };
    return { text: `${snapshot.outbox.length} envios`, tone: 'neutral' };
  }
  if (node === 'memory') {
    return { text: `${snapshot.memories.length} fatos`, tone: 'neutral' };
  }
  if (node === 'timers') {
    const active = snapshot.timers.filter((t) => t.status === 'scheduled').length;
    return active > 0
      ? { text: `${active} ativo(s)`, tone: 'info' }
      : { text: '0 ativos', tone: 'neutral' };
  }
  if (node === 'permissions') {
    return { text: `${snapshot.credentials.length} chaves`, tone: 'neutral' };
  }
  return null;
}

const BADGE_CLASSES: Record<'info' | 'warning' | 'danger' | 'neutral', string> = {
  info: 'bg-info-bg text-info-text',
  warning: 'bg-warning-bg text-warning-text',
  danger: 'bg-danger-bg text-danger-text',
  neutral: 'bg-surface-subtle text-ink-700',
};

export function ArchitectureDiagram({
  snapshot,
  selectedNode,
  isNodeActive,
  isEdgeActive,
  onSelectNode,
}: ArchitectureDiagramProps) {
  const edges: Array<{
    id: string;
    d: string;
    from: string;
    to: string;
    bidirectional?: boolean;
    label?: string;
    lx?: number;
    ly?: number;
  }> = [
    { id: 'h-eb', d: 'M 154 61 L 184 61', from: 'handler', to: 'eventbox' },
    { id: 'eb-w', d: 'M 310 61 L 340 61', from: 'eventbox', to: 'worker', bidirectional: true },
    { id: 'w-ag', d: 'M 464 61 L 494 61', from: 'worker', to: 'agent', bidirectional: true },
    { id: 'ag-ts', d: 'M 618 61 L 648 61', from: 'agent', to: 'tool_sender' },
    { id: 'ts-ob', d: 'M 780 61 L 810 61', from: 'tool_sender', to: 'outbox' },
    // Worker & Tool Sender <-> Memory
    { id: 'w-mem', d: 'M 402 94 L 402 142', from: 'worker', to: 'memory', bidirectional: true },
    { id: 'ts-mem', d: 'M 670 94 L 555 142', from: 'tool_sender', to: 'memory' },
    // Tool Sender & Outbox <-> Permissions
    {
      id: 'ts-perm',
      d: 'M 714 94 L 714 142',
      from: 'tool_sender',
      to: 'permissions',
      bidirectional: true,
    },
    { id: 'ob-perm', d: 'M 872 94 L 872 142', from: 'outbox', to: 'permissions', bidirectional: true },
    // Tool Sender -> Timers
    { id: 'ts-tmr', d: 'M 648 94 L 610 244', from: 'tool_sender', to: 'timers' },
    // Timers <-> Background Job
    {
      id: 'tmr-bg',
      d: 'M 520 275 L 354 275',
      from: 'timers',
      to: 'background_job',
      bidirectional: true,
    },
    // Background Job -> Handler (loop closure!)
    {
      id: 'bg-h',
      d: 'M 184 275 L 92 275 L 92 94',
      from: 'background_job',
      to: 'handler',
      label: 'timer.fired',
      lx: 98,
      ly: 192,
    },
  ];

  return (
    <div className="bg-surface-card border border-ink-100 rounded-lg shadow-card p-3">
      <div className="flex items-center justify-between px-1 pb-2">
        <div>
          <h2 className="font-display font-semibold text-sm text-ink-900">
            Raio-X da Arquitetura Always On
          </h2>
          <p className="text-xs text-ink-500">
            Clique em qualquer módulo para abrir sua fila, memória, timers ou permissões abaixo
          </p>
        </div>
        <span className="text-[11px] text-ink-500 hidden sm:inline">
          Fluxo animado em tempo real via SSE
        </span>
      </div>

      <div className="relative w-full overflow-x-auto">
        <div className="relative min-w-[740px] w-full aspect-[964/325] bg-surface-canvas border border-ink-100 rounded-lg overflow-hidden">
          <svg
            viewBox="0 0 964 325"
            className="w-full h-full block"
            aria-label="Diagrama de arquitetura Always On"
          >
            <defs>
              <marker
                id="arrow-idle"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="var(--color-ink-300)" />
              </marker>
              <marker
                id="arrow-active"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="var(--color-brand-500)" />
              </marker>
            </defs>

            {edges.map((edge) => {
              const active =
                isEdgeActive(edge.from, edge.to) ||
                (edge.bidirectional ? isEdgeActive(edge.to, edge.from) : false);

              return (
                <g key={edge.id}>
                  <path
                    d={edge.d}
                    fill="none"
                    stroke={active ? 'var(--color-brand-500)' : 'var(--color-ink-200)'}
                    strokeWidth={active ? 2.8 : 1.8}
                    markerEnd={active ? 'url(#arrow-active)' : 'url(#arrow-idle)'}
                    markerStart={
                      edge.bidirectional
                        ? active
                          ? 'url(#arrow-active)'
                          : 'url(#arrow-idle)'
                        : undefined
                    }
                    className={active ? 'animate-dash-flow' : undefined}
                  />
                  {edge.label && (
                    <text
                      x={edge.lx}
                      y={edge.ly}
                      fill={active ? 'var(--color-brand-600)' : 'var(--color-ink-500)'}
                      fontSize="11"
                      fontWeight="600"
                    >
                      {edge.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {/* Interactive HTML Nodes positioned accurately over SVG coordinates */}
          {NODES.map((n) => {
            const meta = ARCH_NODE_META[n.id];
            const active = isNodeActive(n.id);
            const selected = selectedNode === n.id;
            const badge = getNodeBadge(n.id, snapshot);

            return (
              <button
                key={n.id}
                type="button"
                onClick={() => onSelectNode(n.id)}
                style={{
                  left: `${(n.x / 964) * 100}%`,
                  top: `${(n.y / 325) * 100}%`,
                  width: `${(n.w / 964) * 100}%`,
                  height: `${(n.h / 325) * 100}%`,
                }}
                className={`absolute rounded-lg border px-2 py-1.5 text-left transition-all cursor-pointer flex flex-col justify-between ${
                  active
                    ? 'bg-brand-50 border-brand-500 shadow-card animate-node-pulse'
                    : selected
                      ? 'bg-surface-card border-brand-500 shadow-card'
                      : 'bg-surface-card border-ink-200 hover:border-brand-300 shadow-card'
                }`}
              >
                <div className="flex items-start justify-between gap-1 min-w-0">
                  <span className="font-display font-semibold text-[11px] leading-tight text-ink-900 truncate">
                    {meta.label}
                  </span>
                  {active && (
                    <span className="w-2 h-2 rounded-full bg-brand-500 shrink-0 mt-0.5" />
                  )}
                </div>

                <div className="flex items-center justify-between gap-1 min-w-0">
                  <span className="text-[9.5px] text-ink-500 truncate">{meta.subtitle}</span>
                  {badge && (
                    <span
                      className={`text-[9px] font-medium px-1.5 py-0.5 rounded-sm shrink-0 leading-none ${BADGE_CLASSES[badge.tone]}`}
                    >
                      {badge.text}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
