import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Bot as BotIcon,
  Check,
  CheckCircle2,
  Send,
  ShieldAlert,
  Sparkles,
  Users,
  VolumeX,
  Webhook,
  X,
  Zap,
} from 'lucide-react';
import type {
  Bot,
  Conversation,
  EventboxItem,
  ExternalEventType,
  InspectorTab,
  Message,
  OutboxItem,
} from '@always-on/shared';
import { BotAvatar, StatusBadge, formatTimeShort } from './ui';

interface ChatPanelProps {
  conversation: Conversation | null;
  bots: Bot[];
  messages: Message[];
  eventbox: EventboxItem[];
  outbox: OutboxItem[];
  devMode: boolean;
  onSendMessage: (content: string) => Promise<void>;
  onInjectExternalEvent: (type: ExternalEventType) => Promise<void>;
  onToggleBotEngine: (bot: Bot) => Promise<void>;
  onApproveOutbox: (id: string) => Promise<void>;
  onRejectOutbox: (id: string) => Promise<void>;
  onOpenInspectorTab: (tab: InspectorTab) => void;
  onManageRoomParticipants?: (room: Conversation) => void;
}

const QUICK_PROMPTS_DIRECT_PRODUCT = [
  'Me lembre em 10s de revisar os slides',
  'Lembre que prefiro deploys às sextas',
  'O que você lembra sobre mim?',
  'Publique no social sobre o lançamento',
];

function buildSharedQuickPrompts(participants: Bot[]): string[] {
  const first = participants[0]?.name ?? 'Muse';
  const second = participants[1]?.name;
  const prompts = [`@${first} me lembre em 10s da revisão`];
  if (second) {
    prompts.push(`@${second} qual a sua visão sobre isso?`);
  }
  prompts.push('Como vocês podem colaborar nessa tarefa?');
  return prompts;
}

export function ChatPanel({
  conversation,
  bots,
  messages,
  eventbox,
  outbox,
  devMode,
  onSendMessage,
  onInjectExternalEvent,
  onToggleBotEngine,
  onApproveOutbox,
  onRejectOutbox,
  onOpenInspectorTab,
  onManageRoomParticipants,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [externalMenuOpen, setExternalMenuOpen] = useState(false);
  const [actingOutboxId, setActingOutboxId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const botMap = new Map(bots.map((b) => [b.id, b]));
  const outboxMap = new Map(outbox.map((o) => [o.id, o]));

  const convMessages = conversation
    ? messages.filter(
        (m) =>
          m.conversationId === conversation.id &&
          (devMode || m.metadata?.kind !== 'no_op')
      )
    : [];

  const activeWorkers = conversation
    ? eventbox.filter(
        (e) =>
          e.conversationId === conversation.id &&
          (e.status === 'pending' || e.status === 'processing')
      )
    : [];

  const primaryBot =
    conversation?.type === 'direct'
      ? botMap.get(conversation.participantBotIds[0]) ?? null
      : null;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [convMessages.length, conversation?.id]);

  async function handleSubmit(textOverride?: string) {
    const content = (textOverride ?? draft).trim();
    if (!content || !conversation || sending) return;
    setSending(true);
    try {
      if (!textOverride) setDraft('');
      await onSendMessage(content);
    } finally {
      setSending(false);
    }
  }

  async function handleExternal(type: ExternalEventType) {
    setExternalMenuOpen(false);
    await onInjectExternalEvent(type);
  }

  async function handleApprovalDecision(outboxId: string, decision: 'approve' | 'reject') {
    setActingOutboxId(outboxId);
    try {
      if (decision === 'approve') {
        await onApproveOutbox(outboxId);
      } else {
        await onRejectOutbox(outboxId);
      }
    } finally {
      setActingOutboxId(null);
    }
  }

  if (!conversation) {
    return (
      <div className="bg-surface-card border border-ink-100 rounded-lg shadow-card p-6 flex-1 flex items-center justify-center text-ink-500 text-sm">
        Selecione ou crie um assistente para iniciar uma conversa.
      </div>
    );
  }

  const roomParticipants =
    conversation?.type === 'shared_room'
      ? conversation.participantBotIds
          .map((id) => botMap.get(id))
          .filter((b): b is Bot => Boolean(b))
      : [];

  const quickPrompts =
    conversation.type === 'shared_room'
      ? buildSharedQuickPrompts(roomParticipants)
      : devMode
        ? [...QUICK_PROMPTS_DIRECT_PRODUCT, 'Dispare o webhook de ops']
        : QUICK_PROMPTS_DIRECT_PRODUCT;

  return (
    <section className="bg-surface-card border border-ink-100 rounded-lg shadow-card flex flex-col flex-1 min-h-0">
      {/* Chat Header */}
      <div className="px-5 py-3.5 border-b border-ink-100 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {primaryBot ? (
            <BotAvatar name={primaryBot.name} variant={primaryBot.avatarVariant} size="lg" />
          ) : (
            <div className="w-10 h-10 rounded-lg bg-ink-900 text-accent-lime flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-display font-semibold text-base text-ink-900 truncate">
                {conversation.title}
              </h2>
              {activeWorkers.length > 0 && (
                <StatusBadge variant="info">
                  {devMode ? `Processando (${activeWorkers.length})` : 'Digitando...'}
                </StatusBadge>
              )}
            </div>
            <p className="text-xs text-ink-500 truncate">{conversation.subtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 relative">
          {conversation.type === 'shared_room' && onManageRoomParticipants && (
            <div className="flex items-center gap-2">
              <div className="hidden sm:flex items-center -space-x-1.5">
                {roomParticipants.slice(0, 4).map((b) => (
                  <div
                    key={b.id}
                    className="rounded-lg ring-2 ring-surface-card"
                    title={b.name}
                  >
                    <BotAvatar name={b.name} variant={b.avatarVariant} size="sm" />
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => onManageRoomParticipants(conversation)}
                className="inline-flex items-center gap-1.5 bg-surface-card hover:bg-surface-subtle text-ink-900 border border-ink-200 text-xs font-medium rounded-md px-2.5 py-1.5 transition-colors cursor-pointer"
              >
                <Users className="w-3.5 h-3.5 text-brand-500" />
                Participantes ({roomParticipants.length})
              </button>
            </div>
          )}

          {devMode && (
            <>
            {primaryBot && (
              <button
                type="button"
                onClick={() => void onToggleBotEngine(primaryBot)}
                title="Alternar entre Simulador determinístico e LLM real"
                className="inline-flex items-center gap-1.5 bg-surface-card hover:bg-surface-subtle text-ink-900 border border-ink-200 text-xs font-medium rounded-md px-2.5 py-1.5 transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-brand-500" />
                {primaryBot.engineMode === 'llm'
                  ? `LLM (${primaryBot.llmProvider})`
                  : 'Motor: Simulador'}
              </button>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setExternalMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 bg-surface-card hover:bg-surface-subtle text-ink-900 border border-ink-200 text-xs font-medium rounded-md px-2.5 py-1.5 transition-colors cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5 text-brand-500" />
                Injetar Evento Externo
              </button>

              {externalMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-64 bg-surface-card border border-ink-100 rounded-lg shadow-popover p-1.5 z-20">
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
            </>
          )}
        </div>
      </div>

      {/* Messages Timeline */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3.5 min-h-[260px]">
        {convMessages.map((msg) => {
          const kind = msg.metadata?.kind ?? 'chat';

          if (msg.senderType === 'user') {
            return (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[78%] bg-brand-500 text-white rounded-xl rounded-br-sm px-4 py-2.5 shadow-card">
                  <p className="text-sm whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  <div className="text-[10px] text-brand-100 mt-1 text-right">
                    {formatTimeShort(msg.createdAt)}
                  </div>
                </div>
              </div>
            );
          }

          if (kind === 'no_op') {
            return (
              <div key={msg.id} className="flex justify-center">
                <div className="inline-flex items-center gap-2 bg-info-bg text-info-text border border-brand-200 rounded-md px-3 py-1.5 text-xs">
                  <VolumeX className="w-3.5 h-3.5 shrink-0" />
                  <span>{msg.content}</span>
                </div>
              </div>
            );
          }

          if (kind === 'approval_notice') {
            const outboxId = msg.metadata?.outboxId;
            const outboxItem = outboxId ? outboxMap.get(outboxId) : undefined;
            const previewText =
              typeof outboxItem?.payload?.text === 'string'
                ? outboxItem.payload.text
                : typeof outboxItem?.payload?.event === 'string'
                  ? outboxItem.payload.event
                  : null;

            const isAwaiting = outboxItem?.status === 'awaiting_approval';
            const isDelivered = outboxItem?.status === 'delivered';
            const isRejected = outboxItem?.status === 'rejected';
            const isPendingDelivery =
              outboxItem?.status === 'pending' || outboxItem?.status === 'delivering';

            const containerTone = isDelivered
              ? 'bg-success-bg border-ink-200 text-ink-900'
              : isRejected
                ? 'bg-danger-bg border-ink-200 text-ink-900'
                : 'bg-warning-bg border-ink-200 text-ink-900';

            return (
              <div key={msg.id} className="flex justify-center">
                <div className={`w-full max-w-2xl border rounded-lg px-4 py-3 text-xs space-y-2.5 ${containerTone}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <ShieldAlert className="w-4 h-4 text-warning-text shrink-0 mt-0.5" />
                      <div className="space-y-1 min-w-0">
                        <div className="font-display font-semibold text-xs text-ink-900">
                          Aprovação necessária
                        </div>
                        <p className="text-xs text-ink-700">
                          {devMode
                            ? msg.content
                            : `${msg.senderName} preparou uma ação externa e aguarda sua confirmação antes de enviar.`}
                        </p>
                      </div>
                    </div>

                    {isDelivered && <StatusBadge variant="success">Aprovado e enviado</StatusBadge>}
                    {isRejected && <StatusBadge variant="danger">Rejeitado</StatusBadge>}
                    {isPendingDelivery && <StatusBadge variant="info">Enviando...</StatusBadge>}
                  </div>

                  {previewText && (
                    <div className="bg-surface-card border border-ink-100 rounded-md px-3 py-2 text-xs text-ink-900">
                      “{previewText}”
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {isAwaiting && outboxId && (
                        <>
                          <button
                            type="button"
                            disabled={actingOutboxId === outboxId}
                            onClick={() => void handleApprovalDecision(outboxId, 'approve')}
                            className="inline-flex items-center gap-1.5 bg-brand-500 hover:bg-brand-600 active:bg-brand-700 text-white text-xs font-medium rounded-md px-3 py-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Aprovar
                          </button>
                          <button
                            type="button"
                            disabled={actingOutboxId === outboxId}
                            onClick={() => void handleApprovalDecision(outboxId, 'reject')}
                            className="inline-flex items-center gap-1.5 bg-surface-card hover:bg-surface-subtle text-danger-text border border-ink-200 text-xs font-medium rounded-md px-3 py-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                            Rejeitar
                          </button>
                        </>
                      )}
                    </div>

                    {devMode && (
                      <button
                        type="button"
                        onClick={() => onOpenInspectorTab('outbox')}
                        className="text-[11px] font-medium text-brand-700 hover:underline cursor-pointer"
                      >
                        Ver no Outbox
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          }

          if (kind === 'external_event' || kind === 'outbox_action' || msg.senderType === 'system') {
            return (
              <div key={msg.id} className="flex justify-center">
                <div className="w-full max-w-2xl bg-surface-subtle text-ink-700 border border-ink-200 rounded-lg px-3.5 py-2 text-xs flex items-center gap-2">
                  {kind === 'outbox_action' ? (
                    <CheckCircle2 className="w-4 h-4 text-success-text shrink-0" />
                  ) : (
                    <Zap className="w-4 h-4 text-brand-500 shrink-0" />
                  )}
                  <span className="flex-1">{msg.content}</span>
                  <span className="text-[10px] text-ink-500 shrink-0">
                    {formatTimeShort(msg.createdAt)}
                  </span>
                </div>
              </div>
            );
          }

          const senderBot = msg.senderBotId ? botMap.get(msg.senderBotId) : null;
          return (
            <div key={msg.id} className="flex items-start gap-2.5">
              {senderBot ? (
                <BotAvatar name={senderBot.name} variant={senderBot.avatarVariant} size="sm" />
              ) : (
                <div className="w-7 h-7 rounded-lg bg-ink-900 text-white flex items-center justify-center shrink-0">
                  <BotIcon className="w-4 h-4" />
                </div>
              )}
              <div className="max-w-[78%] bg-surface-subtle text-ink-900 border border-ink-100 rounded-xl rounded-tl-sm px-4 py-2.5">
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-display font-semibold text-xs text-ink-900">
                    {msg.senderName}
                  </span>
                  <span className="text-[10px] text-ink-500">
                    {formatTimeShort(msg.createdAt)}
                  </span>
                </div>
                <p className="text-sm whitespace-pre-wrap leading-relaxed">{msg.content}</p>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* Quick Prompts + Composer */}
      <div className="px-5 py-3.5 border-t border-ink-100 space-y-2.5 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {quickPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => void handleSubmit(prompt)}
              disabled={sending}
              className="shrink-0 text-[11px] bg-surface-subtle hover:bg-brand-50 text-ink-700 hover:text-brand-700 border border-ink-200 rounded-sm px-2.5 py-1 transition-colors cursor-pointer"
            >
              {prompt}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit();
          }}
          className="flex items-center gap-2.5"
        >
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`Converse com ${conversation.title}...`}
            className="flex-1 bg-surface-card border border-ink-200 rounded-md px-3.5 py-2.5 text-sm text-ink-900 placeholder:text-ink-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500"
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            className="inline-flex items-center gap-1.5 bg-brand-500 hover:bg-brand-600 active:bg-brand-700 text-white text-sm font-medium rounded-md px-4 py-2.5 transition-colors disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" />
            Enviar
          </button>
        </form>
      </div>
    </section>
  );
}
