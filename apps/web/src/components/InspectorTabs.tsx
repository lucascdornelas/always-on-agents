import { useEffect, useState } from 'react';
import {
  Activity,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Inbox,
  KeyRound,
  Play,
  Plus,
  RefreshCw,
  Send,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import {
  TOOL_META,
  TOOL_NAMES,
  type ArchitectureSnapshot,
  type Bot,
  type InspectorTab,
  type MemoryKind,
  type MemoryScope,
  type PermissionPolicy,
  type ToolName,
} from '@always-on/shared';
import { api } from '../lib/api';
import { StatusBadge, formatTimeShort, traceLevelToBadge } from './ui';

interface InspectorTabsProps {
  snapshot: ArchitectureSnapshot;
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  selectedConversationId: string;
}

export function InspectorTabs({
  snapshot,
  activeTab,
  onTabChange,
  selectedConversationId,
}: InspectorTabsProps) {
  const [selectedBotId, setSelectedBotId] = useState<string>(
    snapshot.bots[0]?.id ?? 'bot_muse'
  );
  const [traceBotFilter, setTraceBotFilter] = useState<string>('all');
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Memory form state
  const [newMemContent, setNewMemContent] = useState('');
  const [newMemKind, setNewMemKind] = useState<MemoryKind>('fact');
  const [newMemScope, setNewMemScope] = useState<MemoryScope>('global');
  const [editingMemId, setEditingMemId] = useState<string | null>(null);
  const [editingMemText, setEditingMemText] = useState('');

  // Credential form state
  const [newCredKey, setNewCredKey] = useState('');
  const [newCredSecret, setNewCredSecret] = useState('');
  const [newCredDesc, setNewCredDesc] = useState('');

  useEffect(() => {
    const t = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (!snapshot.bots.some((b) => b.id === selectedBotId) && snapshot.bots[0]) {
      setSelectedBotId(snapshot.bots[0].id);
    }
  }, [snapshot.bots, selectedBotId]);

  const botMap = new Map<string, Bot>(snapshot.bots.map((b) => [b.id, b]));
  const selectedBot = botMap.get(selectedBotId) ?? snapshot.bots[0] ?? null;

  const eventboxPending = snapshot.eventbox.filter(
    (e) => e.status === 'pending' || e.status === 'processing' || e.status === 'failed'
  ).length;
  const outboxPending = snapshot.outbox.filter(
    (o) => o.status === 'awaiting_approval' || o.status === 'pending' || o.status === 'failed'
  ).length;
  const scheduledTimersCount = snapshot.timers.filter((t) => t.status === 'scheduled').length;

  const tabs: Array<{
    id: InspectorTab;
    label: string;
    icon: typeof Activity;
    count?: number;
    tone?: 'warning' | 'info';
  }> = [
    { id: 'trace', label: 'Live Trace', icon: Activity },
    {
      id: 'eventbox',
      label: 'Eventbox',
      icon: Inbox,
      count: eventboxPending,
      tone: 'info',
    },
    {
      id: 'outbox',
      label: 'Outbox',
      icon: Send,
      count: outboxPending,
      tone: snapshot.outbox.some((o) => o.status === 'awaiting_approval') ? 'warning' : 'info',
    },
    { id: 'memory', label: 'Memória', icon: Brain, count: snapshot.memories.length, tone: 'info' },
    {
      id: 'timers',
      label: 'Timers',
      icon: Clock,
      count: scheduledTimersCount,
      tone: 'info',
    },
    { id: 'permissions', label: 'Permissões & Credenciais', icon: Shield },
  ];

  const filteredTraces = snapshot.traces.filter((tr) =>
    traceBotFilter === 'all' ? true : tr.botId === traceBotFilter
  );

  // Short-term messages for the active conversation or selected bot
  const shortTermConvId =
    snapshot.conversations.find((c) => c.id === selectedConversationId)?.id ??
    snapshot.conversations[0]?.id ??
    '';
  const shortTermMessages = snapshot.messages
    .filter((m) => m.conversationId === shortTermConvId)
    .slice(-10);

  const botMemories = snapshot.memories.filter((m) =>
    selectedBot ? m.botId === selectedBot.id : true
  );

  const botPermissions = new Map<ToolName, PermissionPolicy>();
  if (selectedBot) {
    for (const p of snapshot.permissions) {
      if (p.botId === selectedBot.id) {
        botPermissions.set(p.toolName, p.policy);
      }
    }
  }

  const botCredentials = snapshot.credentials.filter((c) =>
    selectedBot ? c.botId === selectedBot.id : false
  );

  function renderCountdown(runAtIso: string, status: string): string {
    if (status !== 'scheduled') return status === 'fired' ? 'Disparado' : 'Cancelado';
    const diffSec = Math.ceil((new Date(runAtIso).getTime() - nowTick) / 1000);
    if (diffSec <= 0) return 'Vencendo...';
    return `${diffSec}s`;
  }

  return (
    <div className="bg-surface-card border border-ink-100 rounded-lg shadow-card flex flex-col flex-1 min-h-0">
      {/* Tabs Header */}
      <div className="px-3 pt-2 border-b border-ink-100 flex items-center gap-1 overflow-x-auto shrink-0">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'border-brand-500 text-brand-700 bg-brand-50/50'
                  : 'border-transparent text-ink-500 hover:text-ink-900 hover:bg-surface-subtle/60'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
              {tab.count !== undefined && tab.count > 0 && (
                <StatusBadge
                  variant={tab.tone ?? 'info'}
                  className="px-1.5 py-0 text-[10px]"
                >
                  {tab.count}
                </StatusBadge>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-4 min-h-[240px]">
        {/* === LIVE TRACE === */}
        {activeTab === 'trace' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-ink-500">
                Fluxo cronológico entre módulos do backend (mais recentes no topo)
              </p>
              <select
                value={traceBotFilter}
                onChange={(e) => setTraceBotFilter(e.target.value)}
                className="bg-surface-card border border-ink-200 rounded-md px-2.5 py-1 text-xs text-ink-900"
              >
                <option value="all">Todos os bots</option>
                {snapshot.bots.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              {filteredTraces.slice(0, 60).map((tr) => {
                const expanded = expandedTraceId === tr.id;
                const botName = tr.botId ? botMap.get(tr.botId)?.name ?? tr.botId : null;
                return (
                  <div
                    key={tr.id}
                    className="bg-surface-canvas border border-ink-100 rounded-md p-2.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge variant={traceLevelToBadge(tr.level)}>
                            {tr.fromNode} → {tr.toNode}
                          </StatusBadge>
                          <span className="font-mono text-[11px] text-ink-700 font-medium">
                            {tr.action}
                          </span>
                          {botName && (
                            <StatusBadge variant="neutral">{botName}</StatusBadge>
                          )}
                          {tr.latencyMs !== null && (
                            <span className="text-[11px] text-ink-500">{tr.latencyMs}ms</span>
                          )}
                        </div>
                        <p className="text-ink-900 leading-snug">{tr.summary}</p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[11px] text-ink-500">
                          {formatTimeShort(tr.createdAt)}
                        </span>
                        {tr.details && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTraceId(expanded ? null : tr.id)
                            }
                            className="p-1 rounded hover:bg-surface-subtle text-ink-500 cursor-pointer"
                            title="Ver payload JSON"
                          >
                            {expanded ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {expanded && tr.details && (
                      <pre className="mt-2 bg-surface-card border border-ink-100 rounded p-2 text-[11px] text-ink-700 overflow-x-auto">
                        {JSON.stringify(tr.details, null, 2)}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* === EVENTBOX === */}
        {activeTab === 'eventbox' && (
          <div className="space-y-3">
            <p className="text-xs text-ink-500">
              Fila durável em SQLite com idempotência e lock por (bot, conversa) no Worker
            </p>
            <div className="overflow-x-auto border border-ink-100 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-canvas text-ink-700 border-b border-ink-100">
                  <tr>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-3 py-2 font-medium">Evento</th>
                    <th className="px-3 py-2 font-medium">Bot</th>
                    <th className="px-3 py-2 font-medium">Tentativas / Hop</th>
                    <th className="px-3 py-2 font-medium">Idempotency Key</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {snapshot.eventbox.map((ev) => {
                    const variant =
                      ev.status === 'done'
                        ? 'success'
                        : ev.status === 'processing' || ev.status === 'pending'
                          ? 'info'
                          : ev.status === 'failed'
                            ? 'warning'
                            : 'danger';
                    return (
                      <tr key={ev.id} className="hover:bg-surface-subtle/60">
                        <td className="px-3 py-2">
                          <StatusBadge variant={variant}>{ev.status}</StatusBadge>
                        </td>
                        <td className="px-3 py-2 font-medium text-ink-900">
                          {ev.eventType}
                          {ev.lastError && (
                            <div className="text-[11px] text-danger-text">{ev.lastError}</div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-ink-700">
                          {botMap.get(ev.botId)?.name ?? ev.botId}
                        </td>
                        <td className="px-3 py-2 text-ink-700">
                          {ev.attempts}/{ev.maxAttempts} • hop {ev.hopDepth}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-ink-500">
                          {ev.idempotencyKey}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* === OUTBOX === */}
        {activeTab === 'outbox' && (
          <div className="space-y-3">
            <p className="text-xs text-ink-500">
              Efeitos colaterais separados do Agente: aprovação humana, injeção de credenciais e retry independente
            </p>
            {snapshot.outbox.length === 0 ? (
              <p className="text-xs text-ink-500 py-6 text-center">
                Nenhum item no Outbox ainda.
              </p>
            ) : (
              <div className="space-y-2">
                {snapshot.outbox.map((item) => {
                  const botName = botMap.get(item.botId)?.name ?? item.botId;
                  const badgeVariant =
                    item.status === 'delivered'
                      ? 'success'
                      : item.status === 'awaiting_approval'
                        ? 'warning'
                        : item.status === 'failed' || item.status === 'rejected'
                          ? 'danger'
                          : 'info';

                  return (
                    <div
                      key={item.id}
                      className="bg-surface-canvas border border-ink-100 rounded-lg p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <StatusBadge variant={badgeVariant}>{item.status}</StatusBadge>
                          <span className="font-display font-semibold text-xs text-ink-900">
                            {item.toolName}
                          </span>
                          <span className="text-xs text-ink-500">por {botName}</span>
                        </div>
                        <span className="text-[11px] text-ink-500">
                          {formatTimeShort(item.updatedAt)}
                        </span>
                      </div>

                      <div className="bg-surface-card border border-ink-100 rounded p-2 text-xs text-ink-700 font-mono overflow-x-auto">
                        {JSON.stringify(item.payload)}
                      </div>

                      {Boolean(item.deliveryResult?.credentialInjected) && (
                        <div className="text-[11px] text-success-text font-medium">
                          Credencial injetada no dispatch:{' '}
                          {String(item.deliveryResult?.credentialInjected ?? '')}
                        </div>
                      )}

                      {item.lastError && (
                        <div className="text-[11px] text-danger-text">{item.lastError}</div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {item.status === 'awaiting_approval' && (
                          <>
                            <button
                              type="button"
                              onClick={() => void api.approveOutbox(item.id)}
                              className="inline-flex items-center gap-1 bg-brand-500 hover:bg-brand-600 text-white text-xs font-medium rounded-md px-3 py-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Aprovar e Enviar
                            </button>
                            <button
                              type="button"
                              onClick={() => void api.rejectOutbox(item.id)}
                              className="inline-flex items-center gap-1 bg-danger-bg text-danger-text border border-ink-200 text-xs font-medium rounded-md px-3 py-1 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                              Rejeitar
                            </button>
                          </>
                        )}

                        {item.status === 'failed' && (
                          <button
                            type="button"
                            onClick={() => void api.retryOutbox(item.id)}
                            className="inline-flex items-center gap-1 bg-surface-card hover:bg-surface-subtle text-ink-900 border border-ink-200 text-xs font-medium rounded-md px-3 py-1 cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Reenviar do Outbox
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* === MEMÓRIA === */}
        {activeTab === 'memory' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-ink-500">
                2 camadas: janela de curto prazo + fatos/preferências estruturados de longo prazo
              </p>
              <select
                value={selectedBotId}
                onChange={(e) => setSelectedBotId(e.target.value)}
                className="bg-surface-card border border-ink-200 rounded-md px-2.5 py-1 text-xs text-ink-900"
              >
                {snapshot.bots.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {/* Long-term memory */}
              <div className="space-y-2.5">
                <h3 className="font-display font-semibold text-xs text-ink-900 uppercase tracking-wide">
                  Longo Prazo ({botMemories.length})
                </h3>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!selectedBot || !newMemContent.trim()) return;
                    void api.createMemory({
                      botId: selectedBot.id,
                      conversationId: shortTermConvId,
                      kind: newMemKind,
                      scope: newMemScope,
                      content: newMemContent.trim(),
                    });
                    setNewMemContent('');
                  }}
                  className="bg-surface-canvas border border-ink-100 rounded-lg p-2.5 space-y-2"
                >
                  <input
                    type="text"
                    value={newMemContent}
                    onChange={(e) => setNewMemContent(e.target.value)}
                    placeholder="Adicionar fato ou preferência manualmente..."
                    className="w-full bg-surface-card border border-ink-200 rounded-md px-2.5 py-1.5 text-xs text-ink-900 placeholder:text-ink-500"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <select
                        value={newMemKind}
                        onChange={(e) => setNewMemKind(e.target.value as MemoryKind)}
                        className="bg-surface-card border border-ink-200 rounded px-2 py-1 text-[11px] text-ink-900"
                      >
                        <option value="fact">Fato</option>
                        <option value="preference">Preferência</option>
                        <option value="commitment">Compromisso</option>
                      </select>
                      <select
                        value={newMemScope}
                        onChange={(e) => setNewMemScope(e.target.value as MemoryScope)}
                        className="bg-surface-card border border-ink-200 rounded px-2 py-1 text-[11px] text-ink-900"
                      >
                        <option value="global">Global</option>
                        <option value="conversation">Conversa</option>
                      </select>
                    </div>
                    <button
                      type="submit"
                      disabled={!newMemContent.trim()}
                      className="inline-flex items-center gap-1 bg-brand-500 hover:bg-brand-600 text-white text-xs font-medium rounded px-2.5 py-1 disabled:opacity-50 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Salvar
                    </button>
                  </div>
                </form>

                <div className="space-y-1.5">
                  {botMemories.map((mem) => (
                    <div
                      key={mem.id}
                      className="bg-surface-canvas border border-ink-100 rounded-md p-2.5 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <StatusBadge variant="info">{mem.kind}</StatusBadge>
                          <StatusBadge variant="neutral">{mem.scope}</StatusBadge>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMemId(mem.id);
                              setEditingMemText(mem.content);
                            }}
                            className="text-[11px] text-brand-700 hover:underline px-1 cursor-pointer"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => void api.deleteMemory(mem.id)}
                            className="p-1 text-ink-500 hover:text-danger-text cursor-pointer"
                            title="Remover memória"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {editingMemId === mem.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editingMemText}
                            onChange={(e) => setEditingMemText(e.target.value)}
                            className="flex-1 bg-surface-card border border-ink-200 rounded px-2 py-1 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              void api.updateMemory(mem.id, { content: editingMemText });
                              setEditingMemId(null);
                            }}
                            className="bg-brand-500 text-white text-[11px] px-2 py-1 rounded cursor-pointer"
                          >
                            OK
                          </button>
                        </div>
                      ) : (
                        <p className="text-ink-900">{mem.content}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Short-term window */}
              <div className="space-y-2.5">
                <h3 className="font-display font-semibold text-xs text-ink-900 uppercase tracking-wide">
                  Curto Prazo — Janela da Conversa Atual ({shortTermMessages.length})
                </h3>
                <div className="space-y-1.5 max-h-64 overflow-y-auto">
                  {shortTermMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className="bg-surface-canvas border border-ink-100 rounded-md p-2 text-xs"
                    >
                      <div className="flex items-center justify-between text-[11px] text-ink-500 mb-0.5">
                        <span className="font-medium text-ink-700">{msg.senderName}</span>
                        <span>{formatTimeShort(msg.createdAt)}</span>
                      </div>
                      <p className="text-ink-900 line-clamp-2">{msg.content}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* === TIMERS & HEARTBEAT === */}
        {activeTab === 'timers' && (
          <div className="space-y-4">
            <div className="bg-surface-canvas border border-ink-100 rounded-lg p-3 space-y-2">
              <h3 className="font-display font-semibold text-xs text-ink-900 uppercase tracking-wide">
                Heartbeat Recorrente por Bot
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {snapshot.bots.map((bot) => (
                  <div
                    key={bot.id}
                    className="bg-surface-card border border-ink-100 rounded-md p-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-ink-900">{bot.name}</div>
                      <div className="text-[11px] text-ink-500">
                        Intervalo: {bot.heartbeatIntervalSec}s
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void api.toggleHeartbeat(
                          bot.id,
                          !bot.heartbeatEnabled,
                          bot.heartbeatIntervalSec
                        )
                      }
                      className={`px-3 py-1 rounded-md font-medium text-xs cursor-pointer transition-colors ${
                        bot.heartbeatEnabled
                          ? 'bg-brand-500 text-white hover:bg-brand-600'
                          : 'bg-surface-subtle text-ink-700 hover:bg-ink-100 border border-ink-200'
                      }`}
                    >
                      {bot.heartbeatEnabled ? 'Heartbeat Ativo' : 'Ativar Heartbeat'}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="font-display font-semibold text-xs text-ink-900 uppercase tracking-wide">
                Timers Registrados ({snapshot.timers.length})
              </h3>
              {snapshot.timers.length === 0 ? (
                <p className="text-xs text-ink-500 py-4 text-center">
                  Nenhum timer agendado. Peça no chat: &quot;Me lembre em 15s de...&quot;
                </p>
              ) : (
                snapshot.timers.map((tmr) => {
                  const botName = botMap.get(tmr.botId)?.name ?? tmr.botId;
                  const variant =
                    tmr.status === 'scheduled'
                      ? 'info'
                      : tmr.status === 'fired'
                        ? 'success'
                        : 'neutral';
                  return (
                    <div
                      key={tmr.id}
                      className="bg-surface-canvas border border-ink-100 rounded-lg p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <StatusBadge variant={variant}>
                            {renderCountdown(tmr.runAt, tmr.status)}
                          </StatusBadge>
                          <StatusBadge variant="neutral">{tmr.kind}</StatusBadge>
                          <span className="font-semibold text-ink-900 truncate">
                            {tmr.label}
                          </span>
                        </div>
                        <div className="text-[11px] text-ink-500">
                          Bot: {botName} • Disparo via Background Job → Handler
                        </div>
                      </div>

                      {tmr.status === 'scheduled' && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void api.fireTimerNow(tmr.id)}
                            className="inline-flex items-center gap-1 bg-brand-500 hover:bg-brand-600 text-white text-xs font-medium rounded-md px-2.5 py-1 cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            Disparar agora
                          </button>
                          <button
                            type="button"
                            onClick={() => void api.cancelTimer(tmr.id)}
                            className="bg-surface-card hover:bg-surface-subtle text-ink-700 border border-ink-200 text-xs font-medium rounded-md px-2.5 py-1 cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* === PERMISSÕES & CREDENCIAIS === */}
        {activeTab === 'permissions' && selectedBot && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-ink-500">
                Políticas aplicadas pelo Tool Sender + Cofre de Credenciais mascarado
              </p>
              <select
                value={selectedBot.id}
                onChange={(e) => setSelectedBotId(e.target.value)}
                className="bg-surface-card border border-ink-200 rounded-md px-2.5 py-1 text-xs text-ink-900"
              >
                {snapshot.bots.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {/* Permission Matrix */}
              <div className="space-y-2">
                <h3 className="font-display font-semibold text-xs text-ink-900 uppercase tracking-wide">
                  Políticas por Tool ({selectedBot.name})
                </h3>
                <div className="space-y-1.5">
                  {TOOL_NAMES.map((tool) => {
                    const policy = botPermissions.get(tool) ?? 'allow';
                    return (
                      <div
                        key={tool}
                        className="bg-surface-canvas border border-ink-100 rounded-md p-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-ink-900">
                            {TOOL_META[tool].label}
                          </div>
                          <div className="text-[11px] text-ink-500 truncate">
                            {TOOL_META[tool].description}
                          </div>
                        </div>

                        <div className="inline-flex rounded-md border border-ink-200 bg-surface-card p-0.5 shrink-0">
                          {(['allow', 'require_approval', 'deny'] as const).map((opt) => {
                            const active = policy === opt;
                            const activeClass =
                              opt === 'allow'
                                ? 'bg-success-bg text-success-text'
                                : opt === 'require_approval'
                                  ? 'bg-warning-bg text-warning-text'
                                  : 'bg-danger-bg text-danger-text';
                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() =>
                                  void api.setPermission(selectedBot.id, tool, opt)
                                }
                                className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                                  active ? activeClass : 'text-ink-500 hover:text-ink-900'
                                }`}
                              >
                                {opt === 'allow'
                                  ? 'Allow'
                                  : opt === 'require_approval'
                                    ? 'Approval'
                                    : 'Deny'}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Vault & Limits */}
              <div className="space-y-3">
                <div className="bg-surface-canvas border border-ink-100 rounded-lg p-3 space-y-2">
                  <h3 className="font-display font-semibold text-xs text-ink-900 uppercase tracking-wide">
                    Limites Anti-Loop & Taxa
                  </h3>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block text-[11px] text-ink-500 mb-1">
                        Rate limit (ações/min)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={60}
                        value={selectedBot.rateLimitPerMin}
                        onChange={(e) =>
                          void api.updateBot(selectedBot.id, {
                            rateLimitPerMin: Number(e.target.value),
                          })
                        }
                        className="w-full bg-surface-card border border-ink-200 rounded px-2.5 py-1 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-ink-500 mb-1">
                        Max bot hops (sala)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={5}
                        value={selectedBot.maxBotHops}
                        onChange={(e) =>
                          void api.updateBot(selectedBot.id, {
                            maxBotHops: Number(e.target.value),
                          })
                        }
                        className="w-full bg-surface-card border border-ink-200 rounded px-2.5 py-1 text-xs"
                      />
                    </div>
                  </div>
                </div>

                <div className="bg-surface-canvas border border-ink-100 rounded-lg p-3 space-y-2.5">
                  <div className="flex items-center gap-1.5">
                    <KeyRound className="w-4 h-4 text-brand-500" />
                    <h3 className="font-display font-semibold text-xs text-ink-900 uppercase tracking-wide">
                      Cofre de Credenciais
                    </h3>
                  </div>
                  <p className="text-[11px] text-ink-500">
                    Injetadas apenas no Tool Sender/Outbox — nunca enviadas ao prompt do LLM.
                  </p>

                  <div className="space-y-1.5">
                    {botCredentials.length === 0 ? (
                      <p className="text-[11px] text-ink-500 italic">
                        Nenhuma credencial cadastrada para {selectedBot.name}.
                      </p>
                    ) : (
                      botCredentials.map((cred) => (
                        <div
                          key={cred.id}
                          className="bg-surface-card border border-ink-100 rounded-md px-2.5 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-ink-900">
                              {cred.keyName}
                            </div>
                            <div className="font-mono text-[11px] text-ink-500">
                              {cred.maskedValue}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void api.deleteCredential(selectedBot.id, cred.id)
                            }
                            className="p-1 text-ink-500 hover:text-danger-text cursor-pointer"
                            title="Remover credencial"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!newCredKey.trim() || !newCredSecret.trim()) return;
                      void api.addCredential(selectedBot.id, {
                        keyName: newCredKey.trim(),
                        secretValue: newCredSecret.trim(),
                        description: newCredDesc.trim(),
                      });
                      setNewCredKey('');
                      setNewCredSecret('');
                      setNewCredDesc('');
                    }}
                    className="space-y-1.5 pt-2 border-t border-ink-100"
                  >
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={newCredKey}
                        onChange={(e) => setNewCredKey(e.target.value)}
                        placeholder="CHAVE_API"
                        className="bg-surface-card border border-ink-200 rounded px-2 py-1 text-xs"
                      />
                      <input
                        type="password"
                        value={newCredSecret}
                        onChange={(e) => setNewCredSecret(e.target.value)}
                        placeholder="Valor secreto"
                        className="bg-surface-card border border-ink-200 rounded px-2 py-1 text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={!newCredKey.trim() || !newCredSecret.trim()}
                      className="w-full bg-brand-500 hover:bg-brand-600 text-white text-xs font-medium rounded px-3 py-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      Adicionar ao Cofre
                    </button>
                  </form>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
