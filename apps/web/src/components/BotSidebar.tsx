import { useState } from 'react';
import { Clock, Cpu, Plus, Search, Users } from 'lucide-react';
import type { Bot, Conversation, Message, OutboxItem } from '@always-on/shared';
import { BotAvatar, StatusBadge, formatTimeShort } from './ui';

interface BotSidebarProps {
  bots: Bot[];
  conversations: Conversation[];
  messages: Message[];
  outbox: OutboxItem[];
  selectedConversationId: string;
  onSelectConversation: (conversationId: string) => void;
  onOpenCreateBot: () => void;
  onOpenCreateRoom: () => void;
  devMode: boolean;
  compact?: boolean;
}

export function BotSidebar({
  bots,
  conversations,
  messages,
  outbox,
  selectedConversationId,
  onSelectConversation,
  onOpenCreateBot,
  onOpenCreateRoom,
  devMode,
  compact = false,
}: BotSidebarProps) {
  const [query, setQuery] = useState('');
  const botMap = new Map(bots.map((b) => [b.id, b]));

  const normalizedQuery = query.trim().toLowerCase();
  const filteredConvs = normalizedQuery
    ? conversations.filter(
        (c) =>
          c.title.toLowerCase().includes(normalizedQuery) ||
          c.subtitle.toLowerCase().includes(normalizedQuery)
      )
    : conversations;

  const directConvs = filteredConvs.filter((c) => c.type === 'direct');
  const sharedConvs = filteredConvs.filter((c) => c.type === 'shared_room');

  const pendingApprovalsByConv = new Map<string, number>();
  for (const item of outbox) {
    if (item.status === 'awaiting_approval') {
      pendingApprovalsByConv.set(
        item.conversationId,
        (pendingApprovalsByConv.get(item.conversationId) ?? 0) + 1
      );
    }
  }

  const lastMessageByConv = new Map<string, Message>();
  for (const msg of messages) {
    if (!devMode && msg.metadata?.kind === 'no_op') continue;
    lastMessageByConv.set(msg.conversationId, msg);
  }

  function formatParticipantNames(conv: Conversation): string {
    const names = conv.participantBotIds
      .map((id) => botMap.get(id)?.name)
      .filter((name): name is string => Boolean(name));
    return names.length > 0 ? names.join(', ') : `${conv.participantBotIds.length} assistente(s)`;
  }

  if (compact) {
    return (
      <aside className="bg-surface-card border border-ink-100 rounded-lg shadow-card p-3 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-semibold text-sm text-ink-900 tracking-tight">
              Conversas
            </h2>
            <p className="text-xs text-ink-500">1:1 ou salas compartilhadas</p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenCreateRoom}
              className="inline-flex items-center gap-1 bg-surface-card hover:bg-surface-subtle text-brand-700 border border-brand-200 text-xs font-medium rounded-md px-2.5 py-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Sala
            </button>
            <button
              type="button"
              onClick={onOpenCreateBot}
              className="inline-flex items-center gap-1 bg-brand-500 hover:bg-brand-600 active:bg-brand-700 text-white text-xs font-medium rounded-md px-2.5 py-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Novo Bot
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3 gap-2">
          {directConvs.map((conv) => {
            const bot = botMap.get(conv.participantBotIds[0]);
            const active = conv.id === selectedConversationId;
            const approvals = pendingApprovalsByConv.get(conv.id) ?? 0;

            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => onSelectConversation(conv.id)}
                className={`text-left rounded-lg p-2.5 border transition-colors cursor-pointer flex items-center gap-2.5 min-w-0 ${
                  active
                    ? 'bg-brand-50 border-brand-500 shadow-card'
                    : 'bg-surface-card border-ink-100 hover:bg-surface-subtle'
                }`}
              >
                <BotAvatar
                  name={bot?.name ?? conv.title}
                  variant={bot?.avatarVariant ?? 'brand'}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-display font-semibold text-xs text-ink-900 truncate">
                      {conv.title}
                    </span>
                    {approvals > 0 && (
                      <StatusBadge variant="warning" className="px-1.5 py-0 text-[10px]">
                        {approvals}
                      </StatusBadge>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-ink-500 mt-0.5">
                    <Cpu className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      {bot?.engineMode === 'llm' ? bot.llmProvider : 'Simulador'}
                    </span>
                    {bot?.heartbeatEnabled && (
                      <Clock className="w-3 h-3 text-brand-600 shrink-0" />
                    )}
                  </div>
                </div>
              </button>
            );
          })}

          {sharedConvs.map((conv) => {
            const active = conv.id === selectedConversationId;
            const approvals = pendingApprovalsByConv.get(conv.id) ?? 0;

            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => onSelectConversation(conv.id)}
                className={`text-left rounded-lg p-2.5 border transition-colors cursor-pointer flex items-center gap-2.5 min-w-0 ${
                  active
                    ? 'bg-brand-50 border-brand-500 shadow-card'
                    : 'bg-surface-card border-ink-100 hover:bg-surface-subtle'
                }`}
              >
                <div className="w-7 h-7 rounded-lg bg-ink-900 text-accent-lime flex items-center justify-center shrink-0">
                  <Users className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-display font-semibold text-xs text-ink-900 truncate">
                      {conv.title}
                    </span>
                    {approvals > 0 && (
                      <StatusBadge variant="warning" className="px-1.5 py-0 text-[10px]">
                        {approvals}
                      </StatusBadge>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-500 truncate mt-0.5">
                    {formatParticipantNames(conv)}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </aside>
    );
  }

  return (
    <aside className="lg:w-80 shrink-0 bg-surface-card border border-ink-100 rounded-lg shadow-card p-4 flex flex-col gap-3.5 min-h-0">
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div>
          <h2 className="font-display font-semibold text-base text-ink-900 tracking-tight">
            Conversas
          </h2>
          <p className="text-xs text-ink-500">Seus assistentes e salas</p>
        </div>

        <button
          type="button"
          onClick={onOpenCreateBot}
          className="inline-flex items-center gap-1.5 bg-brand-500 hover:bg-brand-600 active:bg-brand-700 text-white text-xs font-medium rounded-md px-3 py-2 transition-colors cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Novo Bot
        </button>
      </div>

      <div className="relative shrink-0">
        <Search className="w-4 h-4 text-ink-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar assistente ou sala..."
          className="w-full bg-surface-card border border-ink-200 rounded-md pl-9 pr-3 py-2 text-xs text-ink-900 placeholder:text-ink-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500"
        />
      </div>

      <div className="flex-1 overflow-y-auto space-y-4 pr-0.5">
        <div className="space-y-1.5">
          <div className="px-1 flex items-center justify-between">
            <span className="font-display font-semibold text-[11px] uppercase tracking-wider text-ink-500">
              Assistentes
            </span>
            <span className="text-[11px] text-ink-500">{directConvs.length}</span>
          </div>

          {directConvs.length === 0 ? (
            <p className="text-xs text-ink-500 px-2 py-2">Nenhum assistente encontrado.</p>
          ) : (
            directConvs.map((conv) => {
              const bot = botMap.get(conv.participantBotIds[0]);
              const active = conv.id === selectedConversationId;
              const approvals = pendingApprovalsByConv.get(conv.id) ?? 0;
              const lastMsg = lastMessageByConv.get(conv.id);

              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => onSelectConversation(conv.id)}
                  className={`w-full text-left rounded-lg p-3 border transition-colors cursor-pointer flex items-start gap-3 ${
                    active
                      ? 'bg-brand-50 border-brand-500 shadow-card'
                      : 'bg-surface-card border-ink-100 hover:bg-surface-subtle'
                  }`}
                >
                  <BotAvatar
                    name={bot?.name ?? conv.title}
                    variant={bot?.avatarVariant ?? 'brand'}
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-semibold text-sm text-ink-900 truncate">
                        {conv.title}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {approvals > 0 && (
                          <StatusBadge variant="warning" className="px-1.5 py-0 text-[10px]">
                            {approvals}
                          </StatusBadge>
                        )}
                        {lastMsg && (
                          <span className="text-[10px] text-ink-500">
                            {formatTimeShort(lastMsg.createdAt).slice(0, 5)}
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-xs text-ink-500 truncate mt-0.5">
                      {lastMsg ? lastMsg.content : bot?.roleTitle ?? conv.subtitle}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="space-y-1.5">
          <div className="px-1 flex items-center justify-between gap-2">
            <span className="font-display font-semibold text-[11px] uppercase tracking-wider text-ink-500">
              Salas Compartilhadas ({sharedConvs.length})
            </span>
            <button
              type="button"
              onClick={onOpenCreateRoom}
              className="inline-flex items-center gap-1 bg-brand-50 hover:bg-brand-100 text-brand-700 border border-brand-200 rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              Nova Sala
            </button>
          </div>

          {sharedConvs.length === 0 ? (
            <p className="text-xs text-ink-500 px-2 py-2">
              Nenhuma sala encontrada. Crie uma para reunir seus assistentes!
            </p>
          ) : (
            sharedConvs.map((conv) => {
              const active = conv.id === selectedConversationId;
              const approvals = pendingApprovalsByConv.get(conv.id) ?? 0;
              const lastMsg = lastMessageByConv.get(conv.id);

              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => onSelectConversation(conv.id)}
                  className={`w-full text-left rounded-lg p-3 border transition-colors cursor-pointer flex items-start gap-3 ${
                    active
                      ? 'bg-brand-50 border-brand-500 shadow-card'
                      : 'bg-surface-card border-ink-100 hover:bg-surface-subtle'
                  }`}
                >
                  <div className="w-8 h-8 rounded-lg bg-ink-900 text-accent-lime flex items-center justify-center shrink-0">
                    <Users className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-semibold text-sm text-ink-900 truncate">
                        {conv.title}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {approvals > 0 && (
                          <StatusBadge variant="warning" className="px-1.5 py-0 text-[10px]">
                            {approvals}
                          </StatusBadge>
                        )}
                        {lastMsg && (
                          <span className="text-[10px] text-ink-500">
                            {formatTimeShort(lastMsg.createdAt).slice(0, 5)}
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="text-[11px] text-brand-700 font-medium truncate mt-0.5">
                      {formatParticipantNames(conv)}
                    </p>
                    <p className="text-xs text-ink-500 truncate mt-0.5">
                      {lastMsg
                        ? `${lastMsg.senderName}: ${lastMsg.content}`
                        : conv.subtitle}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
}
