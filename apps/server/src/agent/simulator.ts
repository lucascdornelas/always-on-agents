import type {
  Bot,
  Conversation,
  EventboxItem,
  MemoryItem,
  Message,
  ToolName,
} from '@always-on/shared';
import type { ToolExecutionResult } from '../tool-sender/toolSender.js';
import type { NormalizedToolCall, ProviderResponse } from './providers.js';

export interface SimulatorTurnContext {
  bot: Bot;
  allBots: Bot[];
  conversation: Conversation;
  event: EventboxItem;
  shortTermMessages: Message[];
  longTermMemories: MemoryItem[];
  priorToolOutcomes: Array<{ toolName: ToolName; result: ToolExecutionResult }>;
}

function extractSeconds(text: string): number {
  const match = text.match(/(\d+)\s*(s|seg|segundo|segundos|m|min|minuto|minutos)?/i);
  if (!match) return 12;
  const num = Number(match[1]);
  const unit = (match[2] ?? 's').toLowerCase();
  if (unit.startsWith('m')) return Math.min(300, Math.max(5, num * 60));
  return Math.min(300, Math.max(3, num));
}

function extractReminderLabel(text: string): string {
  const cleaned = text
    .replace(/(me\s+lembre|lembrar|agende|agendar|timer|daqui\s+a|em)\s+/gi, ' ')
    .replace(/\d+\s*(s|seg|segundos?|m|min|minutos?)/gi, ' ')
    .replace(/\bde\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 3 ? cleaned.slice(0, 70) : 'Lembrete agendado';
}

function extractMemoryFact(text: string): { content: string; kind: 'fact' | 'preference' | 'commitment' } {
  const lower = text.toLowerCase();
  const kind =
    lower.includes('prefiro') || lower.includes('gosto')
      ? 'preference'
      : lower.includes('vou ') || lower.includes('preciso ') || lower.includes('reunião')
        ? 'commitment'
        : 'fact';

  const stripped = text
    .replace(/^(salve que|lembre-se que|guarde na mem[oó]ria que|anota a[ií] que|anota que|registre que)\s*/i, '')
    .trim();

  return {
    content: stripped || text.trim(),
    kind,
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getMentionedBotIds(text: string, participants: Bot[]): string[] {
  const lower = text.toLowerCase();
  const matched: string[] = [];
  for (const bot of participants) {
    const firstToken = bot.name.toLowerCase().split(/\s+/)[0];
    const fullLower = bot.name.toLowerCase();
    const safeToken = escapeRegExp(firstToken);
    if (
      lower.includes(`@${fullLower}`) ||
      lower.includes(`@${firstToken}`) ||
      (safeToken.length > 0 && new RegExp(`\\b${safeToken}\\b`, 'i').test(lower))
    ) {
      matched.push(bot.id);
    }
  }
  return matched;
}

export function runSimulatorStep(ctx: SimulatorTurnContext): ProviderResponse {
  const { bot, allBots, conversation, event, shortTermMessages, longTermMemories, priorToolOutcomes } =
    ctx;

  // Round 2+: respond based on tool outcomes, unless we already sent a message or stayed silent
  if (priorToolOutcomes.length > 0) {
    const alreadyTerminal = priorToolOutcomes.some(
      (item) => item.toolName === 'send_message' || item.toolName === 'stay_silent'
    );
    if (alreadyTerminal) {
      return { text: null, toolCalls: [] };
    }

    const last = priorToolOutcomes[priorToolOutcomes.length - 1];
    let reply = last.result.message;

    if (last.toolName === 'post_social') {
      if (last.result.status === 'awaiting_approval') {
        reply =
          'Preparei a publicação social e a enviei para o Outbox aguardando aprovação humana. Assim que você aprovar no painel ao lado, ela será publicada com a credencial do cofre.';
      } else if (last.result.status === 'denied') {
        reply =
          'Não consegui publicar no canal social porque minha política para `post_social` está configurada como Deny no módulo de Permissões.';
      } else if (last.result.status === 'queued_outbox') {
        reply = 'Publicação social enviada ao Outbox para entrega imediata.';
      }
    } else if (last.toolName === 'send_webhook') {
      if (last.result.status === 'denied') {
        reply =
          'Bloqueado pelo Tool Sender: a permissão de `send_webhook` está como Deny para este bot. Você pode alterar a política para Approval ou Allow na aba Permissões & Credenciais para testar ao vivo.';
      } else if (last.result.status === 'awaiting_approval') {
        reply =
          'Webhook operacional criado e pausado no Outbox aguardando sua aprovação antes do disparo.';
      } else if (last.result.status === 'queued_outbox') {
        reply = 'Webhook autorizado e enfileirado no Outbox com credencial injetada do cofre.';
      }
    } else if (last.toolName === 'schedule_timer') {
      reply = `Combinado! ${last.result.message} Quando vencer, o Background Job notificará o Handler para eu te chamar proativamente.`;
    } else if (last.toolName === 'save_memory') {
      reply = `Anotado na minha Memória de longo prazo! ${last.result.message}`;
    } else if (last.toolName === 'forget_memory') {
      reply = last.result.ok
        ? `Pronto, removi essa informação da minha Memória. (${last.result.message})`
        : 'Não encontrei nenhuma memória parecida para apagar.';
    } else if (last.toolName === 'cancel_timer') {
      reply = last.result.message;
    }

    return {
      text: null,
      toolCalls: [
        {
          id: `sim_msg_${Date.now()}`,
          name: 'send_message',
          args: { text: reply },
        },
      ],
    };
  }

  // Round 1: interpret incoming event
  const participants = allBots.filter((b) => conversation.participantBotIds.includes(b.id));

  if (event.eventType === 'timer.fired') {
    const timerKind = String(event.payload.timerKind ?? 'one_shot');
    const label = String(event.payload.label ?? 'Lembrete');
    const timerPayload = (event.payload.timerPayload ?? {}) as Record<string, unknown>;

    if (timerKind === 'heartbeat') {
      const recentBotMsgs = shortTermMessages.slice(-2);
      const lastWasOwnHeartbeat =
        recentBotMsgs.length > 0 &&
        recentBotMsgs[recentBotMsgs.length - 1].senderBotId === bot.id &&
        recentBotMsgs[recentBotMsgs.length - 1].content.includes('Check-in');

      if (lastWasOwnHeartbeat) {
        return {
          text: null,
          toolCalls: [
            {
              id: 'sim_hb_noop',
              name: 'stay_silent',
              args: { reason: 'Heartbeat periódico: nenhuma novidade relevante desde o último check-in.' },
            },
          ],
        };
      }

      const memoryHint =
        longTermMemories.length > 0
          ? ` Lembrando do contexto salvo: "${longTermMemories[0].content}".`
          : '';
      return {
        text: null,
        toolCalls: [
          {
            id: 'sim_hb_msg',
            name: 'send_message',
            args: {
              text: `Check-in proativo (${bot.name}): passando para conferir como estão as coisas por aí!${memoryHint}`,
            },
          },
        ],
      };
    }

    const customMsg = timerPayload.message ? String(timerPayload.message) : label;
    return {
      text: null,
      toolCalls: [
        {
          id: 'sim_timer_msg',
          name: 'send_message',
          args: {
            text: `⏰ Lembrete proativo (${label}): ${customMsg}`,
          },
        },
      ],
    };
  }

  if (event.eventType === 'external.webhook') {
    const extType = String(event.payload.externalType ?? 'social_mention');
    const extText = String(event.payload.text ?? '');

    if (extType === 'social_mention') {
      if (bot.id === 'bot_grok_ops' || bot.name.toLowerCase().includes('grok')) {
        return {
          text: null,
          toolCalls: [
            {
              id: 'sim_ext_social',
              name: 'post_social',
              args: {
                text: 'Evitamos loops entre bots com max_bot_hops no Handler, lock por conversa no Worker e política NO_OP (stay_silent)!',
              },
            },
          ],
        };
      }
      return {
        text: null,
        toolCalls: [
          {
            id: 'sim_ext_social_reply',
            name: 'send_message',
            args: {
              text: `Recebi a menção externa ("${extText}"). Posso registrar esse tópico na memória para sua palestra se quiser!`,
            },
          },
        ],
      };
    }

    if (extType === 'deploy_alert') {
      if (bot.id === 'bot_grok_ops' || bot.name.toLowerCase().includes('grok')) {
        return {
          text: null,
          toolCalls: [
            {
              id: 'sim_ext_webhook',
              name: 'send_webhook',
              args: {
                target: 'onfly-ops-status',
                event: 'Deploy v2.4.0 saudável (p95 142ms)',
              },
            },
          ],
        };
      }
      return {
        text: null,
        toolCalls: [
          {
            id: 'sim_ext_deploy_msg',
            name: 'send_message',
            args: {
              text: 'Alerta de deploy v2.4.0 processado via Handler -> Eventbox: métricas saudáveis (p95 em 142ms).',
            },
          },
        ],
      };
    }

    // user_inactive
    if (bot.id === 'bot_grok_ops' && conversation.type === 'shared_room') {
      return {
        text: null,
        toolCalls: [
          {
            id: 'sim_ext_inactive_noop',
            name: 'stay_silent',
            args: { reason: 'Check-in de inatividade pertence ao perfil proativo da Muse.' },
          },
        ],
      };
    }
    const memHint = longTermMemories[0]?.content ?? 'Revisar slides da arquitetura Always On';
    return {
      text: null,
      toolCalls: [
        {
          id: 'sim_ext_inactive_msg',
          name: 'send_message',
          args: {
            text: `Notei que você ficou ausente por alguns minutos. Quer retomar agora: "${memHint}"?`,
          },
        },
      ],
    };
  }

  if (event.eventType === 'bot.message') {
    const content = String(event.payload.content ?? '');
    const fromBotName = String(event.payload.fromBotName ?? 'outro bot');
    const mentionedIds = getMentionedBotIds(content, participants);

    if (mentionedIds.includes(bot.id) && event.hopDepth <= 1) {
      return {
        text: null,
        toolCalls: [
          {
            id: 'sim_bot_reply',
            name: 'send_message',
            args: {
              text: `Recebido, ${fromBotName}! Complementando da minha parte (${bot.roleTitle}): tudo coordenado sem entrar em loop.`,
            },
          },
        ],
      };
    }

    return {
      text: null,
      toolCalls: [
        {
          id: 'sim_bot_noop',
          name: 'stay_silent',
          args: {
            reason: `Mensagem de ${fromBotName} não requer réplica de ${bot.name} (evitando ping-pong).`,
          },
        },
      ],
    };
  }

  // user.message
  const content = String(event.payload.content ?? '').trim();
  const lower = content.toLowerCase();

  if (conversation.type === 'shared_room') {
    const mentionedIds = getMentionedBotIds(content, participants);
    if (mentionedIds.length > 0 && !mentionedIds.includes(bot.id)) {
      const targetNames = participants
        .filter((b) => mentionedIds.includes(b.id))
        .map((b) => b.name)
        .join(', ');
      return {
        text: null,
        toolCalls: [
          {
            id: 'sim_room_noop',
            name: 'stay_silent',
            args: {
              reason: `Usuário direcionou a mensagem para ${targetNames}.`,
            },
          },
        ],
      };
    }
  }

  const calls: NormalizedToolCall[] = [];

  if (
    lower.includes('cancele o timer') ||
    lower.includes('cancelar timer') ||
    lower.includes('cancele o lembrete')
  ) {
    calls.push({
      id: 'sim_cancel_timer',
      name: 'cancel_timer',
      args: {},
    });
    return { text: null, toolCalls: calls };
  }

  if (
    lower.includes('me lembre') ||
    lower.includes('lembrar em') ||
    lower.includes('agende') ||
    lower.includes('timer') ||
    lower.includes('daqui a ')
  ) {
    const delaySec = extractSeconds(content);
    const label = extractReminderLabel(content);
    calls.push({
      id: 'sim_sched_timer',
      name: 'schedule_timer',
      args: {
        delaySec,
        label,
        message: label,
      },
    });
    return { text: null, toolCalls: calls };
  }

  if (
    lower.includes('esqueça') ||
    lower.includes('esqueca') ||
    lower.includes('apague da memória') ||
    lower.includes('apague da memoria') ||
    lower.includes('remova da memória')
  ) {
    const query = content
      .replace(/(esque[çc]a|apague da mem[oó]ria|remova da mem[oó]ria)\s*(que|sobre|o fato de)?\s*/i, '')
      .trim();
    calls.push({
      id: 'sim_forget_mem',
      name: 'forget_memory',
      args: { query: query || content },
    });
    return { text: null, toolCalls: calls };
  }

  if (
    lower.includes('salve que') ||
    lower.includes('lembre-se que') ||
    lower.includes('guarde na memória') ||
    lower.includes('guarde na memoria') ||
    lower.includes('anota') ||
    lower.includes('prefiro ')
  ) {
    const mem = extractMemoryFact(content);
    calls.push({
      id: 'sim_save_mem',
      name: 'save_memory',
      args: {
        content: mem.content,
        kind: mem.kind,
        scope: 'global',
      },
    });
    return { text: null, toolCalls: calls };
  }

  if (
    lower.includes('post_social') ||
    lower.includes('publique no social') ||
    lower.includes('publicar no social') ||
    lower.includes('poste no x') ||
    lower.includes('twitter')
  ) {
    const cleanTopic = content
      .replace(/(publique no social|publicar no social|poste no x|post_social)\s*(sobre|:)?\s*/i, '')
      .trim();
    const postText =
      cleanTopic.length > 4
        ? `Always On em ação: ${cleanTopic}`
        : 'Demonstração ao vivo da arquitetura Always On: Handler -> Eventbox -> Worker -> Outbox com governança humana!';
    calls.push({
      id: 'sim_post_social',
      name: 'post_social',
      args: { text: postText },
    });
    return { text: null, toolCalls: calls };
  }

  if (
    lower.includes('send_webhook') ||
    lower.includes('webhook') ||
    lower.includes('dispare o webhook')
  ) {
    calls.push({
      id: 'sim_send_webhook',
      name: 'send_webhook',
      args: {
        target: 'ops-incident-channel',
        event: content.slice(0, 100),
      },
    });
    return { text: null, toolCalls: calls };
  }

  if (
    lower.includes('o que você lembra') ||
    lower.includes('o que voce lembra') ||
    lower.includes('o que sabe sobre') ||
    lower.includes('minhas memórias') ||
    lower.includes('minhas memorias')
  ) {
    const summary =
      longTermMemories.length > 0
        ? `Tenho ${longTermMemories.length} registro(s) na Memória de longo prazo:\n` +
          longTermMemories.map((m) => `• [${m.kind}] ${m.content}`).join('\n')
        : 'Ainda não há fatos salvos na minha Memória de longo prazo.';
    calls.push({
      id: 'sim_recall_mem',
      name: 'send_message',
      args: { text: summary },
    });
    return { text: null, toolCalls: calls };
  }

  // Default contextual response referencing loaded memory when available
  const memSnippet =
    longTermMemories.length > 0
      ? ` (Contexto em memória: "${longTermMemories[0].content}")`
      : '';

  const defaultText =
    conversation.type === 'shared_room'
      ? `[${bot.name}] Recebi via fan-out do Handler: "${content}".${memSnippet}`
      : `Entendido! Processei sua mensagem de forma assíncrona via Eventbox -> Worker -> Outbox.${memSnippet} Posso também agendar timers, salvar memórias ou testar ferramentas externas com governança.`;

  return {
    text: null,
    toolCalls: [
      {
        id: 'sim_default_reply',
        name: 'send_message',
        args: { text: defaultText },
      },
    ],
  };
}
