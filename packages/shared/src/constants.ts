export const ARCH_NODES = [
  'handler',
  'eventbox',
  'worker',
  'agent',
  'tool_sender',
  'outbox',
  'permissions',
  'memory',
  'timers',
  'background_job',
] as const;

export type ArchNode = (typeof ARCH_NODES)[number];

export const TOOL_NAMES = [
  'send_message',
  'schedule_timer',
  'cancel_timer',
  'save_memory',
  'forget_memory',
  'stay_silent',
  'post_social',
  'send_webhook',
] as const;

export type ToolName = (typeof TOOL_NAMES)[number];

export type PermissionPolicy = 'allow' | 'require_approval' | 'deny';
export type LLMProvider = 'openai' | 'openrouter' | 'gemini' | 'anthropic';
export type EngineMode = 'simulator' | 'llm';
export type BotAvatarVariant = 'brand' | 'navy' | 'azure' | 'info';
export type ExternalEventType = 'social_mention' | 'deploy_alert' | 'user_inactive';

export const ARCH_NODE_META: Record<
  ArchNode,
  { label: string; subtitle: string; inspectorTab: InspectorTab }
> = {
  handler: {
    label: 'Handler',
    subtitle: 'Entrada & Fan-out',
    inspectorTab: 'trace',
  },
  eventbox: {
    label: 'Eventbox',
    subtitle: 'Fila Durável',
    inspectorTab: 'eventbox',
  },
  worker: {
    label: 'Worker',
    subtitle: 'Lock & Execução',
    inspectorTab: 'trace',
  },
  agent: {
    label: 'Agente',
    subtitle: 'LLM / Simulador',
    inspectorTab: 'trace',
  },
  tool_sender: {
    label: 'Tool Sender',
    subtitle: 'Gateway de Tools',
    inspectorTab: 'permissions',
  },
  outbox: {
    label: 'Outbox',
    subtitle: 'Efeitos & Aprovação',
    inspectorTab: 'outbox',
  },
  permissions: {
    label: 'Permissões & Credenciais',
    subtitle: 'Governança & Cofre',
    inspectorTab: 'permissions',
  },
  memory: {
    label: 'Memória',
    subtitle: 'Curto & Longo Prazo',
    inspectorTab: 'memory',
  },
  timers: {
    label: 'Timers',
    subtitle: 'Agenda & Heartbeat',
    inspectorTab: 'timers',
  },
  background_job: {
    label: 'Background Job',
    subtitle: 'Polling & Disparo',
    inspectorTab: 'timers',
  },
};

export type InspectorTab =
  | 'trace'
  | 'eventbox'
  | 'outbox'
  | 'memory'
  | 'timers'
  | 'permissions';

export const TOOL_META: Record<
  ToolName,
  {
    label: string;
    description: string;
    category: 'internal' | 'external';
    requiredCredential?: string;
  }
> = {
  send_message: {
    label: 'send_message',
    description: 'Envia resposta no chat via Outbox',
    category: 'internal',
  },
  schedule_timer: {
    label: 'schedule_timer',
    description: 'Agenda lembrete/ação futura em Timers',
    category: 'internal',
  },
  cancel_timer: {
    label: 'cancel_timer',
    description: 'Cancela timer agendado',
    category: 'internal',
  },
  save_memory: {
    label: 'save_memory',
    description: 'Grava fato, preferência ou compromisso na Memória',
    category: 'internal',
  },
  forget_memory: {
    label: 'forget_memory',
    description: 'Remove item da Memória de longo prazo',
    category: 'internal',
  },
  stay_silent: {
    label: 'stay_silent',
    description: 'Decide não responder (NO_OP)',
    category: 'internal',
  },
  post_social: {
    label: 'post_social',
    description: 'Publica post externo (requer X_OAUTH_TOKEN)',
    category: 'external',
    requiredCredential: 'X_OAUTH_TOKEN',
  },
  send_webhook: {
    label: 'send_webhook',
    description: 'Dispara webhook externo (requer OPS_WEBHOOK_SECRET)',
    category: 'external',
    requiredCredential: 'OPS_WEBHOOK_SECRET',
  },
};

export const DEFAULT_MODEL_BY_PROVIDER: Record<LLMProvider, string> = {
  openai: 'gpt-4o-mini',
  openrouter: 'openai/gpt-4o-mini',
  gemini: 'gemini-2.5-flash',
  anthropic: 'claude-3-5-sonnet-latest',
};
