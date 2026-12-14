import type {
  Bot,
  Conversation,
  EventboxItem,
  MemoryItem,
  Message,
  ToolName,
} from '@always-on/shared';
import type { RuntimeControls } from '../controls/state.js';
import type { AppDatabase } from '../db/connection.js';
import type { TelemetryBus } from '../telemetry/bus.js';
import type { ToolExecutionResult, ToolSenderService } from '../tool-sender/toolSender.js';
import { listBots } from '../bots/repository.js';
import { getBotPermissions } from '../permissions/service.js';
import { callLLMProvider, type ProviderMessage } from './providers.js';
import { runSimulatorStep } from './simulator.js';

export interface AgentRunnerInput {
  bot: Bot;
  conversation: Conversation;
  event: EventboxItem;
  shortTermMessages: Message[];
  longTermMemories: MemoryItem[];
}

export interface AgentRunner {
  run(input: AgentRunnerInput): Promise<{ usedMode: 'simulator' | 'llm'; toolCount: number }>;
}

function buildSystemPrompt(
  bot: Bot,
  conversation: Conversation,
  longTermMemories: MemoryItem[],
  db: AppDatabase
): string {
  const perms = getBotPermissions(db, bot.id)
    .map((p) => `- ${p.toolName}: ${p.policy}`)
    .join('\n');

  const memoriesText =
    longTermMemories.length > 0
      ? longTermMemories.map((m) => `- [${m.kind}/${m.scope}] ${m.content}`).join('\n')
      : '- Nenhuma memória de longo prazo registrada ainda.';

  return [
    `Você é ${bot.name} (${bot.roleTitle}).`,
    `Persona: ${bot.persona}`,
    `Conversa: "${conversation.title}" (${conversation.type}).`,
    'Responda em português (PT-BR), de forma clara e objetiva.',
    'IMPORTANTE: Você NÃO tem acesso a segredos ou chaves de API; o Tool Sender e o Outbox injetam credenciais internamente.',
    'Sempre execute ações chamando as tools apropriadas:',
    '- Use send_message para responder no chat.',
    '- Use stay_silent (NO_OP) em salas compartilhadas quando a mensagem não for para você ou para evitar loops entre bots.',
    '- Use schedule_timer quando pedirem lembrete futuro, save_memory para fatos/preferências, post_social/send_webhook para ações externas.',
    '',
    'Memórias de longo prazo carregadas:',
    memoriesText,
    '',
    'Suas políticas atuais de permissão:',
    perms,
  ].join('\n');
}

function formatEventPrompt(event: EventboxItem): string {
  if (event.eventType === 'user.message') {
    return `Nova mensagem do usuário: "${String(event.payload.content ?? '')}"`;
  }
  if (event.eventType === 'bot.message') {
    return `Mensagem de outro bot (${String(event.payload.fromBotName ?? 'bot')}, hop=${event.hopDepth}): "${String(
      event.payload.content ?? ''
    )}"`;
  }
  if (event.eventType === 'timer.fired') {
    return `Timer disparado pelo Background Job: kind=${String(
      event.payload.timerKind ?? 'one_shot'
    )}, label="${String(event.payload.label ?? '')}", payload=${JSON.stringify(
      event.payload.timerPayload ?? {}
    )}`;
  }
  return `Evento externo (${String(event.payload.externalType ?? 'webhook')}): ${String(
    event.payload.text ?? ''
  )}`;
}

export function createAgentRunner(
  db: AppDatabase,
  toolSender: ToolSenderService,
  telemetry: TelemetryBus,
  controls: RuntimeControls
): AgentRunner {
  return {
    async run(input) {
      const { bot, conversation, event, shortTermMessages, longTermMemories } = input;
      const allBots = listBots(db);
      const apiKey =
        bot.engineMode === 'llm' ? controls.getProviderKey(bot.llmProvider) : null;

      let activeMode: 'simulator' | 'llm' =
        bot.engineMode === 'llm' && apiKey ? 'llm' : 'simulator';

      if (bot.engineMode === 'llm' && !apiKey) {
        telemetry.emitTrace(db, {
          correlationId: event.correlationId,
          botId: bot.id,
          conversationId: conversation.id,
          fromNode: 'worker',
          toNode: 'agent',
          action: 'agent.llm_fallback',
          level: 'warning',
          summary: `Chave para ${bot.llmProvider} não configurada; Agente (${bot.name}) usando Simulador determinístico.`,
        });
      }

      const messages: ProviderMessage[] = [
        {
          role: 'system',
          content: buildSystemPrompt(bot, conversation, longTermMemories, db),
        },
        ...shortTermMessages.slice(-8).map((m) => ({
          role: (m.senderBotId === bot.id ? 'assistant' : 'user') as 'assistant' | 'user',
          content: `${m.senderName}: ${m.content}`,
        })),
        {
          role: 'user',
          content: formatEventPrompt(event),
        },
      ];

      const priorToolOutcomes: Array<{ toolName: ToolName; result: ToolExecutionResult }> = [];
      let totalTools = 0;

      for (let round = 0; round < 3; round++) {
        let response;

        if (activeMode === 'llm' && apiKey) {
          try {
            response = await callLLMProvider({
              provider: bot.llmProvider,
              model: bot.llmModel,
              apiKey,
              messages,
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            telemetry.emitTrace(db, {
              correlationId: event.correlationId,
              botId: bot.id,
              conversationId: conversation.id,
              fromNode: 'agent',
              toNode: 'tool_sender',
              action: 'agent.llm_error_fallback',
              level: 'warning',
              summary: `Erro no provedor ${bot.llmProvider} (${msg}); fallback automático para Simulador.`,
            });
            activeMode = 'simulator';
            response = runSimulatorStep({
              bot,
              allBots,
              conversation,
              event,
              shortTermMessages,
              longTermMemories,
              priorToolOutcomes,
            });
          }
        } else {
          response = runSimulatorStep({
            bot,
            allBots,
            conversation,
            event,
            shortTermMessages,
            longTermMemories,
            priorToolOutcomes,
          });
        }

        // If LLM returned plain text without tool calls, wrap it as send_message
        if (response.toolCalls.length === 0) {
          if (response.text && response.text.trim()) {
            totalTools += 1;
            await toolSender.executeTool(
              {
                correlationId: event.correlationId,
                botId: bot.id,
                conversationId: conversation.id,
                hopDepth: event.hopDepth,
              },
              'send_message',
              { text: response.text.trim() }
            );
          }
          break;
        }

        messages.push({
          role: 'assistant',
          content: response.text ?? '',
          toolCalls: response.toolCalls,
        });

        let shouldContinue = false;
        for (const call of response.toolCalls) {
          totalTools += 1;
          const result = await toolSender.executeTool(
            {
              correlationId: event.correlationId,
              botId: bot.id,
              conversationId: conversation.id,
              hopDepth: event.hopDepth,
            },
            call.name,
            call.args
          );

          priorToolOutcomes.push({ toolName: call.name, result });
          messages.push({
            role: 'tool',
            toolCallId: call.id,
            toolName: call.name,
            content: JSON.stringify(result),
          });

          if (call.name !== 'send_message' && call.name !== 'stay_silent') {
            shouldContinue = true;
          }
        }

        if (!shouldContinue) {
          break;
        }
      }

      return { usedMode: activeMode, toolCount: totalTools };
    },
  };
}
