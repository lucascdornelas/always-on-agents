import type {
  ArchitectureSnapshot,
  Bot,
  BotAvatarVariant,
  BotCredentialSummary,
  BotPermission,
  Conversation,
  CreateBotInput,
  CreateRoomInput,
  DemoControlsState,
  ExternalEventType,
  LLMProvider,
  LLMRuntimeStatus,
  MemoryItem,
  MemoryKind,
  MemoryScope,
  PermissionPolicy,
  ToolName,
  UpdateBotInput,
  UpdateRoomInput,
} from '@always-on/shared';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Erro HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export const api = {
  getSnapshot: () => request<ArchitectureSnapshot>('/api/snapshot'),

  createBot: (input: CreateBotInput & { addToSharedRoom?: boolean; addToRoomIds?: string[] }) =>
    request<{ bot: Bot; conversation: Conversation }>('/api/bots', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  createRoom: (input: CreateRoomInput) =>
    request<Conversation>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateRoom: (roomId: string, patch: UpdateRoomInput) =>
    request<Conversation>(`/api/conversations/${roomId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteRoom: (roomId: string) =>
    request<{ ok: boolean }>(`/api/conversations/${roomId}`, { method: 'DELETE' }),

  updateBot: (botId: string, patch: UpdateBotInput) =>
    request<Bot>(`/api/bots/${botId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteBot: (botId: string) =>
    request<{ ok: boolean }>(`/api/bots/${botId}`, { method: 'DELETE' }),

  sendMessage: (conversationId: string, content: string, idempotencyKey?: string) =>
    request<{ correlationId: string; enqueuedCount: number; duplicate: boolean }>(
      `/api/conversations/${conversationId}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({ content, idempotencyKey }),
      }
    ),

  injectExternalEvent: (input: {
    conversationId: string;
    botId?: string;
    type: ExternalEventType;
    summaryText?: string;
  }) =>
    request<{ correlationId: string; enqueuedCount: number }>('/api/events/external', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  approveOutbox: (id: string) =>
    request(`/api/outbox/${id}/approve`, { method: 'POST' }),

  rejectOutbox: (id: string) =>
    request(`/api/outbox/${id}/reject`, { method: 'POST' }),

  retryOutbox: (id: string) =>
    request(`/api/outbox/${id}/retry`, { method: 'POST' }),

  fireTimerNow: (id: string) =>
    request<{ ok: boolean }>(`/api/timers/${id}/fire-now`, { method: 'POST' }),

  cancelTimer: (id: string) =>
    request(`/api/timers/${id}/cancel`, { method: 'POST' }),

  toggleHeartbeat: (botId: string, enabled: boolean, intervalSec?: number) =>
    request<{ ok: boolean; enabled: boolean; intervalSec: number }>(
      `/api/bots/${botId}/heartbeat`,
      {
        method: 'POST',
        body: JSON.stringify({ enabled, intervalSec }),
      }
    ),

  createMemory: (input: {
    botId: string;
    conversationId?: string | null;
    scope?: MemoryScope;
    kind?: MemoryKind;
    content: string;
  }) =>
    request<MemoryItem>('/api/memories', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateMemory: (
    id: string,
    patch: { content?: string; kind?: MemoryKind; scope?: MemoryScope }
  ) =>
    request<MemoryItem>(`/api/memories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteMemory: (id: string) =>
    request<{ ok: boolean }>(`/api/memories/${id}`, { method: 'DELETE' }),

  setPermission: (botId: string, toolName: ToolName, policy: PermissionPolicy) =>
    request<BotPermission>(`/api/bots/${botId}/permissions/${toolName}`, {
      method: 'PUT',
      body: JSON.stringify({ policy }),
    }),

  addCredential: (
    botId: string,
    input: { keyName: string; secretValue: string; description?: string }
  ) =>
    request<BotCredentialSummary>(`/api/bots/${botId}/credentials`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  deleteCredential: (botId: string, credId: string) =>
    request<{ ok: boolean }>(`/api/bots/${botId}/credentials/${credId}`, {
      method: 'DELETE',
    }),

  updateControls: (patch: Partial<DemoControlsState>) =>
    request<DemoControlsState>('/api/controls', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  saveLLMSettings: (
    providers: Partial<Record<LLMProvider, { apiKey?: string; defaultModel?: string }>>
  ) =>
    request<LLMRuntimeStatus>('/api/settings/llm', {
      method: 'PUT',
      body: JSON.stringify({ providers }),
    }),

  resetDemo: () =>
    request<ArchitectureSnapshot>('/api/demo/reset', { method: 'POST' }),
};

export type AvatarVariant = BotAvatarVariant;
