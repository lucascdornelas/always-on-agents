import { TOOL_META, TOOL_NAMES, type LLMProvider, type ToolName } from '@always-on/shared';

export interface NormalizedToolCall {
  id: string;
  name: ToolName;
  args: Record<string, unknown>;
}

export interface ProviderResponse {
  text: string | null;
  toolCalls: NormalizedToolCall[];
}

export interface ProviderMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCallId?: string;
  toolName?: string;
  toolCalls?: NormalizedToolCall[];
}

const TOOL_JSON_SCHEMAS: Record<ToolName, Record<string, unknown>> = {
  send_message: {
    type: 'object',
    properties: {
      text: { type: 'string', description: 'Texto da resposta a enviar ao usuário no chat.' },
    },
    required: ['text'],
  },
  schedule_timer: {
    type: 'object',
    properties: {
      delaySec: { type: 'number', description: 'Segundos até o timer disparar.' },
      label: { type: 'string', description: 'Título curto do lembrete.' },
      message: { type: 'string', description: 'Mensagem de contexto para quando o timer disparar.' },
    },
    required: ['delaySec', 'label'],
  },
  cancel_timer: {
    type: 'object',
    properties: {
      label: { type: 'string', description: 'Nome ou trecho do label do timer a cancelar.' },
    },
  },
  save_memory: {
    type: 'object',
    properties: {
      content: { type: 'string', description: 'Fato, preferência ou compromisso a guardar.' },
      kind: { type: 'string', enum: ['fact', 'preference', 'commitment'] },
      scope: { type: 'string', enum: ['global', 'conversation'] },
    },
    required: ['content'],
  },
  forget_memory: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Trecho ou ID da memória a esquecer.' },
    },
    required: ['query'],
  },
  stay_silent: {
    type: 'object',
    properties: {
      reason: { type: 'string', description: 'Motivo objetivo para escolher NO_OP / silêncio.' },
    },
    required: ['reason'],
  },
  post_social: {
    type: 'object',
    properties: {
      text: { type: 'string', description: 'Conteúdo do post para publicar na rede social.' },
    },
    required: ['text'],
  },
  send_webhook: {
    type: 'object',
    properties: {
      target: { type: 'string', description: 'Destino ou canal do webhook.' },
      event: { type: 'string', description: 'Resumo do evento operacional.' },
    },
    required: ['event'],
  },
};

function isToolName(name: string): name is ToolName {
  return (TOOL_NAMES as readonly string[]).includes(name);
}

function safeParseJson(raw: string | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function callLLMProvider(input: {
  provider: LLMProvider;
  model: string;
  apiKey: string;
  messages: ProviderMessage[];
}): Promise<ProviderResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);

  try {
    if (input.provider === 'openai' || input.provider === 'openrouter') {
      const url =
        input.provider === 'openrouter'
          ? 'https://openrouter.ai/api/v1/chat/completions'
          : 'https://api.openai.com/v1/chat/completions';

      const openAiMessages = input.messages.map((m) => {
        if (m.role === 'tool') {
          return {
            role: 'tool',
            tool_call_id: m.toolCallId ?? 'call_0',
            content: m.content,
          };
        }
        if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
          return {
            role: 'assistant',
            content: m.content || null,
            tool_calls: m.toolCalls.map((tc) => ({
              id: tc.id,
              type: 'function',
              function: {
                name: tc.name,
                arguments: JSON.stringify(tc.args),
              },
            })),
          };
        }
        return { role: m.role, content: m.content };
      });

      const tools = TOOL_NAMES.map((name) => ({
        type: 'function',
        function: {
          name,
          description: TOOL_META[name].description,
          parameters: TOOL_JSON_SCHEMAS[name],
        },
      }));

      const res = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${input.apiKey}`,
        },
        body: JSON.stringify({
          model: input.model,
          messages: openAiMessages,
          tools,
          tool_choice: 'auto',
          temperature: 0.3,
        }),
      });

      if (!res.ok) {
        const body = await res.text();
        throw new Error(`${input.provider} HTTP ${res.status}: ${body.slice(0, 200)}`);
      }

      const json = (await res.json()) as {
        choices?: Array<{
          message?: {
            content?: string | null;
            tool_calls?: Array<{
              id: string;
              function: { name: string; arguments: string };
            }>;
          };
        }>;
      };

      const msg = json.choices?.[0]?.message;
      const toolCalls: NormalizedToolCall[] = (msg?.tool_calls ?? [])
        .filter((tc) => isToolName(tc.function.name))
        .map((tc) => ({
          id: tc.id,
          name: tc.function.name as ToolName,
          args: safeParseJson(tc.function.arguments),
        }));

      return {
        text: msg?.content ?? null,
        toolCalls,
      };
    }

    if (input.provider === 'gemini') {
      const systemMsg = input.messages.find((m) => m.role === 'system')?.content ?? '';
      const contents = input.messages
        .filter((m) => m.role !== 'system')
        .map((m) => {
          if (m.role === 'tool') {
            return {
              role: 'user',
              parts: [
                {
                  functionResponse: {
                    name: m.toolName ?? 'tool',
                    response: safeParseJson(m.content),
                  },
                },
              ],
            };
          }
          if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
            return {
              role: 'model',
              parts: m.toolCalls.map((tc) => ({
                functionCall: { name: tc.name, args: tc.args },
              })),
            };
          }
          return {
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: m.content }],
          };
        });

      const functionDeclarations = TOOL_NAMES.map((name) => ({
        name,
        description: TOOL_META[name].description,
        parameters: TOOL_JSON_SCHEMAS[name],
      }));

      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        input.model
      )}:generateContent?key=${encodeURIComponent(input.apiKey)}`;

      const res = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemMsg }] },
          contents,
          tools: [{ functionDeclarations }],
        }),
      });

      if (!res.ok) {
        const body = await res.text();
        throw new Error(`gemini HTTP ${res.status}: ${body.slice(0, 200)}`);
      }

      const json = (await res.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{
              text?: string;
              functionCall?: { name: string; args?: Record<string, unknown> };
            }>;
          };
        }>;
      };

      const parts = json.candidates?.[0]?.content?.parts ?? [];
      const textParts: string[] = [];
      const toolCalls: NormalizedToolCall[] = [];
      let idx = 0;

      for (const p of parts) {
        if (p.text) textParts.push(p.text);
        if (p.functionCall && isToolName(p.functionCall.name)) {
          toolCalls.push({
            id: `gem_${idx++}`,
            name: p.functionCall.name,
            args: p.functionCall.args ?? {},
          });
        }
      }

      return {
        text: textParts.length > 0 ? textParts.join('\n') : null,
        toolCalls,
      };
    }

    // Anthropic Messages API
    const systemMsg = input.messages.find((m) => m.role === 'system')?.content ?? '';
    const anthropicMessages = input.messages
      .filter((m) => m.role !== 'system')
      .map((m) => {
        if (m.role === 'tool') {
          return {
            role: 'user',
            content: [
              {
                type: 'tool_result',
                tool_use_id: m.toolCallId ?? 'call_0',
                content: m.content,
              },
            ],
          };
        }
        if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
          return {
            role: 'assistant',
            content: m.toolCalls.map((tc) => ({
              type: 'tool_use',
              id: tc.id,
              name: tc.name,
              input: tc.args,
            })),
          };
        }
        return { role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content };
      });

    const anthropicTools = TOOL_NAMES.map((name) => ({
      name,
      description: TOOL_META[name].description,
      input_schema: TOOL_JSON_SCHEMAS[name],
    }));

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': input.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: input.model,
        max_tokens: 512,
        system: systemMsg,
        messages: anthropicMessages,
        tools: anthropicTools,
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`anthropic HTTP ${res.status}: ${body.slice(0, 200)}`);
    }

    const json = (await res.json()) as {
      content?: Array<
        | { type: 'text'; text: string }
        | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
      >;
    };

    const blocks = json.content ?? [];
    const textParts: string[] = [];
    const toolCalls: NormalizedToolCall[] = [];

    for (const block of blocks) {
      if (block.type === 'text') textParts.push(block.text);
      if (block.type === 'tool_use' && isToolName(block.name)) {
        toolCalls.push({
          id: block.id,
          name: block.name,
          args: block.input ?? {},
        });
      }
    }

    return {
      text: textParts.length > 0 ? textParts.join('\n') : null,
      toolCalls,
    };
  } finally {
    clearTimeout(timeout);
  }
}
