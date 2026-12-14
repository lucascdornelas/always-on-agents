import type {
  ArchNode,
  BotAvatarVariant,
  EngineMode,
  ExternalEventType,
  LLMProvider,
  PermissionPolicy,
  ToolName,
} from './constants.js';

export interface Bot {
  id: string;
  name: string;
  roleTitle: string;
  persona: string;
  avatarVariant: BotAvatarVariant;
  engineMode: EngineMode;
  llmProvider: LLMProvider;
  llmModel: string;
  heartbeatEnabled: boolean;
  heartbeatIntervalSec: number;
  maxBotHops: number;
  rateLimitPerMin: number;
  createdAt: string;
}

export interface CreateBotInput {
  name: string;
  roleTitle?: string;
  persona: string;
  avatarVariant?: BotAvatarVariant;
  engineMode?: EngineMode;
  llmProvider?: LLMProvider;
  llmModel?: string;
  heartbeatEnabled?: boolean;
  heartbeatIntervalSec?: number;
  maxBotHops?: number;
  rateLimitPerMin?: number;
  addToSharedRoom?: boolean;
  addToRoomIds?: string[];
  permissions?: Partial<Record<ToolName, PermissionPolicy>>;
  credentials?: Array<{ keyName: string; secretValue: string; description?: string }>;
}

export interface UpdateBotInput {
  name?: string;
  roleTitle?: string;
  persona?: string;
  avatarVariant?: BotAvatarVariant;
  engineMode?: EngineMode;
  llmProvider?: LLMProvider;
  llmModel?: string;
  heartbeatEnabled?: boolean;
  heartbeatIntervalSec?: number;
  maxBotHops?: number;
  rateLimitPerMin?: number;
}

export type ConversationType = 'direct' | 'shared_room';

export interface Conversation {
  id: string;
  title: string;
  subtitle: string;
  type: ConversationType;
  participantBotIds: string[];
  createdAt: string;
}

export interface CreateRoomInput {
  title: string;
  subtitle?: string;
  participantBotIds: string[];
}

export interface UpdateRoomInput {
  title?: string;
  subtitle?: string;
  participantBotIds?: string[];
}

export type MessageSenderType = 'user' | 'bot' | 'system';

export interface MessageMetadata {
  kind?: 'chat' | 'no_op' | 'external_event' | 'outbox_action' | 'approval_notice' | 'timer_notice';
  outboxId?: string;
  toolName?: ToolName;
  status?: string;
  hopDepth?: number;
  correlationId?: string;
  externalType?: ExternalEventType;
}

export interface Message {
  id: string;
  conversationId: string;
  senderType: MessageSenderType;
  senderBotId: string | null;
  senderName: string;
  content: string;
  metadata: MessageMetadata | null;
  createdAt: string;
}

export type EventboxStatus = 'pending' | 'processing' | 'done' | 'failed' | 'dead_letter';

export type EventType =
  | 'user.message'
  | 'bot.message'
  | 'timer.fired'
  | 'external.webhook';

export interface EventboxItem {
  id: string;
  idempotencyKey: string;
  correlationId: string;
  conversationId: string;
  botId: string;
  eventType: EventType;
  payload: Record<string, unknown>;
  status: EventboxStatus;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: string;
  lockedBy: string | null;
  lockedUntil: string | null;
  hopDepth: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export type OutboxStatus =
  | 'pending'
  | 'awaiting_approval'
  | 'delivering'
  | 'delivered'
  | 'failed'
  | 'rejected';

export interface OutboxItem {
  id: string;
  correlationId: string;
  conversationId: string;
  botId: string;
  toolName: ToolName;
  payload: Record<string, unknown>;
  status: OutboxStatus;
  attempts: number;
  hopDepth: number;
  credentialKey: string | null;
  deliveryResult: Record<string, unknown> | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export type MemoryKind = 'fact' | 'preference' | 'commitment';
export type MemoryScope = 'global' | 'conversation';

export interface MemoryItem {
  id: string;
  botId: string;
  conversationId: string | null;
  scope: MemoryScope;
  kind: MemoryKind;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export type TimerKind = 'one_shot' | 'heartbeat';
export type TimerStatus = 'scheduled' | 'fired' | 'cancelled';

export interface TimerItem {
  id: string;
  botId: string;
  conversationId: string;
  kind: TimerKind;
  label: string;
  payload: Record<string, unknown>;
  runAt: string;
  intervalSec: number | null;
  status: TimerStatus;
  createdAt: string;
  firedAt: string | null;
}

export interface BotPermission {
  botId: string;
  toolName: ToolName;
  policy: PermissionPolicy;
}

export interface BotCredentialSummary {
  id: string;
  botId: string;
  keyName: string;
  maskedValue: string;
  description: string;
  createdAt: string;
}

export type TraceLevel = 'info' | 'success' | 'warning' | 'error';

export interface TraceEvent {
  id: string;
  correlationId: string;
  botId: string | null;
  conversationId: string | null;
  fromNode: ArchNode | 'user' | 'external' | 'chat';
  toNode: ArchNode | 'chat';
  action: string;
  level: TraceLevel;
  summary: string;
  latencyMs: number | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface DemoControlsState {
  workerPaused: boolean;
  outboxPaused: boolean;
  simulateOutboxFailure: boolean;
  slowMoMs: number;
}

export interface LLMRuntimeStatus {
  providers: Record<
    LLMProvider,
    {
      configured: boolean;
      defaultModel: string;
    }
  >;
}

export interface ArchitectureSnapshot {
  bots: Bot[];
  conversations: Conversation[];
  messages: Message[];
  eventbox: EventboxItem[];
  outbox: OutboxItem[];
  memories: MemoryItem[];
  timers: TimerItem[];
  permissions: BotPermission[];
  credentials: BotCredentialSummary[];
  traces: TraceEvent[];
  controls: DemoControlsState;
  llmStatus: LLMRuntimeStatus;
  serverTime: string;
}
