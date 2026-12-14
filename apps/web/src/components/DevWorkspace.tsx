import { useState } from 'react';
import {
  Activity,
  AlertCircle,
  Bell,
  Info,
  RotateCcw,
  Settings,
  Webhook,
  Zap,
} from 'lucide-react';
import {
  ARCH_NODE_META,
  type ArchNode,
  type ArchitectureSnapshot,
  type DemoControlsState,
  type ExternalEventType,
  type InspectorTab,
} from '@always-on/shared';
import { ArchitectureDiagram } from './ArchitectureDiagram';
import { DemoControlsBar } from './DemoControlsBar';
import { InspectorTabs } from './InspectorTabs';
import { StatusBadge } from './ui';

interface DevWorkspaceProps {
  snapshot: ArchitectureSnapshot;
  connected: boolean;
  selectedConversationId: string;
  selectedConversationTitle: string;
  selectedNode: ArchNode | null;
  activeTab: InspectorTab;
  resetting: boolean;
  isNodeActive: (node: ArchNode) => boolean;
  isEdgeActive: (from: string, to: string) => boolean;
  onSelectNode: (node: ArchNode) => void;
  onTabChange: (tab: InspectorTab) => void;
  onUpdateControls: (patch: Partial<DemoControlsState>) => Promise<void>;
  onInjectExternalEvent: (type: ExternalEventType) => Promise<void>;
  onOpenSettings: () => void;
  onResetDemo: () => void;
}

const MODULE_DESCRIPTIONS: Record<ArchNode, { title: string; summary: string }> = {
  handler: {
    title: 'Handler — Ponto Único de Entrada',
    summary:
      'Normaliza mensagens do chat, webhooks externos e disparos de timers em eventos canônicos com idempotency_key e faz fan-out para os bots da sala respeitando max_bot_hops.',
  },
  eventbox: {
    title: 'Eventbox — Fila Durável de Entrada',
    summary:
      'Persiste eventos em SQLite (pending, processing, done, failed, dead_letter) garantindo que nenhuma mensagem ou gatilho se perca mesmo se o Worker estiver pausado ou reiniciar.',
  },
  worker: {
    title: 'Worker — Execução Serializada com Lock',
    summary:
      'Consome o Eventbox adquirindo lock por (bot, conversa) para evitar race conditions, carrega a memória relevante e aciona o Agente com retry/backoff em falhas.',
  },
  agent: {
    title: 'Agente — Cérebro Híbrido (LLM / Simulador)',
    summary:
      'Interpreta o evento usando persona, janela de curto prazo e fatos de longo prazo, decidindo entre responder, salvar memória, agendar timer, agir externamente ou ficar em silêncio (NO_OP).',
  },
  tool_sender: {
    title: 'Tool Sender — Gateway Único de Ações',
    summary:
      'Valida toda tool solicitada pelo Agente contra a matriz de permissões e rate limit antes de roteá-la para Outbox, Memória ou Timers.',
  },
  outbox: {
    title: 'Outbox — Fila de Efeitos Colaterais & Aprovação',
    summary:
      'Desacopla a entrega externa da execução do LLM: pausa ações sensíveis em awaiting_approval, injeta credenciais do cofre no dispatch e permite retry sem re-executar o Agente.',
  },
  permissions: {
    title: 'Permissões & Cofre de Credenciais',
    summary:
      'Define políticas Allow, Approval ou Deny por tool, limites anti-loop/taxa e guarda segredos mascarados que nunca entram no prompt enviado ao LLM.',
  },
  memory: {
    title: 'Memória — Curto e Longo Prazo',
    summary:
      'Combina a janela recente da conversa com fatos, preferências e compromissos estruturados (escopo global ou por conversa) gravados e consultados ao longo do tempo.',
  },
  timers: {
    title: 'Timers — Lembretes & Heartbeat',
    summary:
      'Armazena agendamentos one-shot criados pelo Agente e heartbeats periódicos por bot que acordam o sistema proativamente sem depender de uma nova mensagem humana.',
  },
  background_job: {
    title: 'Background Job — Loop Proativo',
    summary:
      'Monitora timers vencidos continuamente e injeta timer.fired de volta no Handler — mantendo o ciclo único e rastreável em vez de chamar o Agente diretamente.',
  },
};

const TAB_FALLBACK_NODE: Record<InspectorTab, ArchNode> = {
  trace: 'handler',
  eventbox: 'eventbox',
  outbox: 'outbox',
  memory: 'memory',
  timers: 'timers',
  permissions: 'permissions',
};

export function DevWorkspace({
  snapshot,
  connected,
  selectedConversationId,
  selectedConversationTitle,
  selectedNode,
  activeTab,
  resetting,
  isNodeActive,
  isEdgeActive,
  onSelectNode,
  onTabChange,
  onUpdateControls,
  onInjectExternalEvent,
  onOpenSettings,
  onResetDemo,
}: DevWorkspaceProps) {
  const [externalMenuOpen, setExternalMenuOpen] = useState(false);

  const focusedNode =
    selectedNode && ARCH_NODE_META[selectedNode].inspectorTab === activeTab
      ? selectedNode
      : TAB_FALLBACK_NODE[activeTab];
  const moduleInfo = MODULE_DESCRIPTIONS[focusedNode];

  async function handleExternal(type: ExternalEventType) {
    setExternalMenuOpen(false);
    await onInjectExternalEvent(type);
  }

  return (
    <div className="flex flex-col gap-3 min-h-0 flex-1">
      {/* Barra administrativa & ferramentas Dev */}
      <div className="bg-surface-card border border-ink-100 rounded-lg shadow-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <StatusBadge variant={connected ? 'success' : 'warning'}>
            <Activity className="w-3.5 h-3.5" />
            {connected ? 'SSE Conectado' : 'Reconectando'}
          </StatusBadge>
          <span className="text-xs text-ink-500 truncate">
            Alvo de eventos: <strong className="text-ink-900">{selectedConversationTitle}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <button
              type="button"
              onClick={() => setExternalMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 bg-surface-card hover:bg-surface-subtle text-ink-900 border border-ink-200 text-xs font-medium rounded-md px-3 py-1.5 transition-colors cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5 text-brand-500" />
              Injetar Evento Externo
            </button>

            {externalMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-64 bg-surface-card border border-ink-100 rounded-lg shadow-popover p-1.5 z-30">
                <p className="text-[11px] font-medium text-ink-500 px-2.5 py-1">
                  Simular webhook entrando no Handler
                </p>
                <button
                  type="button"
                  onClick={() => void handleExternal('social_mention')}
                  className="w-full text-left px-2.5 py-2 rounded-md hover:bg-surface-subtle text-xs text-ink-900 flex items-center gap-2 cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5 text-brand-500 shrink-0" />
                  <div>
                    <div className="font-medium">Menção Social</div>
                    <div className="text-[11px] text-ink-500">Pergunta externa sobre loops</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExternal('deploy_alert')}
                  className="w-full text-left px-2.5 py-2 rounded-md hover:bg-surface-subtle text-xs text-ink-900 flex items-center gap-2 cursor-pointer"
                >
                  <Webhook className="w-3.5 h-3.5 text-brand-500 shrink-0" />
                  <div>
                    <div className="font-medium">Alerta de Deploy</div>
                    <div className="text-[11px] text-ink-500">Evento CI/CD v2.4.0</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExternal('user_inactive')}
                  className="w-full text-left px-2.5 py-2 rounded-md hover:bg-surface-subtle text-xs text-ink-900 flex items-center gap-2 cursor-pointer"
                >
                  <AlertCircle className="w-3.5 h-3.5 text-brand-500 shrink-0" />
                  <div>
                    <div className="font-medium">Inatividade do Usuário</div>
                    <div className="text-[11px] text-ink-500">Check-in proativo após 15 min</div>
                  </div>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 bg-surface-card hover:bg-surface-subtle text-ink-900 border border-ink-200 font-medium text-xs rounded-md px-3 py-1.5 transition-colors cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 text-ink-700" />
            Settings LLM
          </button>

          <button
            type="button"
            onClick={onResetDemo}
            disabled={resetting}
            className="inline-flex items-center gap-1.5 bg-surface-card hover:bg-danger-bg text-ink-900 hover:text-danger-text border border-ink-200 font-medium text-xs rounded-md px-3 py-1.5 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {resetting ? 'Resetando...' : 'Resetar Demo'}
          </button>
        </div>
      </div>

      <DemoControlsBar controls={snapshot.controls} onUpdate={onUpdateControls} />

      <ArchitectureDiagram
        snapshot={snapshot}
        selectedNode={selectedNode}
        isNodeActive={isNodeActive}
        isEdgeActive={isEdgeActive}
        onSelectNode={onSelectNode}
      />

      {/* Resumo didático do módulo selecionado para apresentação */}
      <div className="bg-info-bg border border-brand-200 rounded-lg px-4 py-2.5 flex items-start gap-2.5 shrink-0">
        <Info className="w-4 h-4 text-info-text shrink-0 mt-0.5" />
        <div className="min-w-0">
          <div className="font-display font-semibold text-xs text-ink-900">
            {moduleInfo.title}
          </div>
          <p className="text-xs text-ink-700 leading-relaxed">{moduleInfo.summary}</p>
        </div>
      </div>

      <InspectorTabs
        snapshot={snapshot}
        activeTab={activeTab}
        onTabChange={onTabChange}
        selectedConversationId={selectedConversationId}
      />
    </div>
  );
}
