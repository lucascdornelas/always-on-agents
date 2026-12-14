import { useState } from 'react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import {
  DEFAULT_MODEL_BY_PROVIDER,
  TOOL_META,
  TOOL_NAMES,
  type BotAvatarVariant,
  type Conversation,
  type CreateBotInput,
  type EngineMode,
  type LLMProvider,
  type PermissionPolicy,
  type ToolName,
} from '@always-on/shared';

interface CreateBotModalProps {
  open: boolean;
  sharedRooms: Conversation[];
  onClose: () => void;
  onCreate: (input: CreateBotInput & { addToRoomIds?: string[] }) => Promise<void>;
}

const DEFAULT_PERMISSIONS: Record<ToolName, PermissionPolicy> = {
  send_message: 'allow',
  schedule_timer: 'allow',
  cancel_timer: 'allow',
  save_memory: 'allow',
  forget_memory: 'allow',
  stay_silent: 'allow',
  post_social: 'require_approval',
  send_webhook: 'deny',
};

export function CreateBotModal({ open, sharedRooms, onClose, onCreate }: CreateBotModalProps) {
  const [name, setName] = useState('');
  const [roleTitle, setRoleTitle] = useState('Assistente Especialista');
  const [persona, setPersona] = useState(
    'Você é um assistente proativo e objetivo, focado em responder dúvidas e organizar lembretes.'
  );
  const [avatarVariant, setAvatarVariant] = useState<BotAvatarVariant>('azure');
  const [engineMode, setEngineMode] = useState<EngineMode>('simulator');
  const [llmProvider, setLlmProvider] = useState<LLMProvider>('openai');
  const [llmModel, setLlmModel] = useState(DEFAULT_MODEL_BY_PROVIDER.openai);
  const [heartbeatEnabled, setHeartbeatEnabled] = useState(false);
  const [heartbeatIntervalSec, setHeartbeatIntervalSec] = useState(45);
  const [selectedRoomIds, setSelectedRoomIds] = useState<string[]>(() =>
    sharedRooms[0] ? [sharedRooms[0].id] : []
  );
  const [permissions, setPermissions] = useState<Record<ToolName, PermissionPolicy>>({
    ...DEFAULT_PERMISSIONS,
  });
  const [credKey, setCredKey] = useState('');
  const [credSecret, setCredSecret] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  function toggleRoom(roomId: string) {
    setSelectedRoomIds((prev) =>
      prev.includes(roomId) ? prev.filter((id) => id !== roomId) : [...prev, roomId]
    );
  }

  function handleProviderChange(next: LLMProvider) {
    setLlmProvider(next);
    setLlmModel(DEFAULT_MODEL_BY_PROVIDER[next]);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !persona.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onCreate({
        name: name.trim(),
        roleTitle: roleTitle.trim(),
        persona: persona.trim(),
        avatarVariant,
        engineMode,
        llmProvider,
        llmModel: llmModel.trim(),
        heartbeatEnabled,
        heartbeatIntervalSec,
        addToRoomIds: selectedRoomIds,
        permissions,
        credentials:
          credKey.trim() && credSecret.trim()
            ? [{ keyName: credKey.trim(), secretValue: credSecret.trim() }]
            : undefined,
      });
      setName('');
      setCredKey('');
      setCredSecret('');
      setShowAdvanced(false);
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-ink-900/40 flex items-center justify-center p-4">
      <div className="bg-surface-card border border-ink-100 rounded-xl shadow-popover w-full max-w-2xl max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-ink-100 flex items-center justify-between">
          <div>
            <h2 className="font-display font-semibold text-lg text-ink-900">
              Novo Assistente
            </h2>
            <p className="text-xs text-ink-500">
              Defina nome, personalidade e comportamento proativo do assistente
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-surface-subtle text-ink-500 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink-700 mb-1">
                Nome do Assistente
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Dots Concierge"
                className="w-full bg-surface-card border border-ink-200 rounded-md px-3 py-2 text-sm text-ink-900 placeholder:text-ink-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-700 mb-1">
                Papel / Especialidade
              </label>
              <input
                type="text"
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                className="w-full bg-surface-card border border-ink-200 rounded-md px-3 py-2 text-sm text-ink-900 placeholder:text-ink-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-700 mb-1">
              Personalidade e Instruções
            </label>
            <textarea
              rows={2}
              required
              value={persona}
              onChange={(e) => setPersona(e.target.value)}
              className="w-full bg-surface-card border border-ink-200 rounded-md px-3 py-2 text-sm text-ink-900 placeholder:text-ink-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center bg-surface-canvas border border-ink-100 rounded-lg p-3">
            <div>
              <label className="block text-xs font-medium text-ink-700 mb-1">Estilo Avatar</label>
              <select
                value={avatarVariant}
                onChange={(e) => setAvatarVariant(e.target.value as BotAvatarVariant)}
                className="w-full bg-surface-card border border-ink-200 rounded-md px-2.5 py-1.5 text-xs text-ink-900"
              >
                <option value="brand">Azul Onfly</option>
                <option value="navy">Navy + Lime</option>
                <option value="azure">Azure Profundo</option>
                <option value="info">Azul Suave</option>
              </select>
            </div>

            <label className="flex items-center gap-2 text-xs text-ink-900 cursor-pointer pt-4">
              <input
                type="checkbox"
                checked={heartbeatEnabled}
                onChange={(e) => setHeartbeatEnabled(e.target.checked)}
                className="rounded border-ink-200"
              />
              Check-in proativo ({heartbeatIntervalSec}s)
            </label>
          </div>

          {sharedRooms.length > 0 && (
            <div className="bg-surface-canvas border border-ink-100 rounded-lg p-3 space-y-2">
              <span className="block text-xs font-medium text-ink-700">
                Adicionar automaticamente às salas compartilhadas (opcional)
              </span>
              <div className="flex flex-wrap gap-2">
                {sharedRooms.map((room) => {
                  const active = selectedRoomIds.includes(room.id);
                  return (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => toggleRoom(room.id)}
                      className={`text-xs font-medium px-2.5 py-1 rounded-md border transition-colors cursor-pointer ${
                        active
                          ? 'bg-brand-500 text-white border-brand-600'
                          : 'bg-surface-card text-ink-700 border-ink-200 hover:bg-surface-subtle'
                      }`}
                    >
                      {room.title}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {heartbeatEnabled && (
            <div>
              <label className="block text-xs font-medium text-ink-700 mb-1">
                Intervalo do check-in proativo (segundos)
              </label>
              <input
                type="number"
                min={10}
                max={3600}
                value={heartbeatIntervalSec}
                onChange={(e) => setHeartbeatIntervalSec(Number(e.target.value))}
                className="w-36 bg-surface-card border border-ink-200 rounded-md px-3 py-1.5 text-sm text-ink-900"
              />
            </div>
          )}

          {/* Accordion Avançado */}
          <div className="border border-ink-200 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="w-full bg-surface-canvas hover:bg-surface-subtle px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-ink-700 transition-colors cursor-pointer"
            >
              <span>Configurações avançadas (Motor LLM, Permissões e Cofre)</span>
              {showAdvanced ? (
                <ChevronDown className="w-4 h-4 text-ink-500" />
              ) : (
                <ChevronRight className="w-4 h-4 text-ink-500" />
              )}
            </button>

            {showAdvanced && (
              <div className="p-4 space-y-4 bg-surface-card border-t border-ink-100">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-ink-700 mb-1">Motor</label>
                    <select
                      value={engineMode}
                      onChange={(e) => setEngineMode(e.target.value as EngineMode)}
                      className="w-full bg-surface-card border border-ink-200 rounded-md px-3 py-2 text-sm text-ink-900 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500"
                    >
                      <option value="simulator">Simulador (Demo offline)</option>
                      <option value="llm">LLM Real (c/ fallback)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-ink-700 mb-1">
                      Provedor LLM
                    </label>
                    <select
                      value={llmProvider}
                      onChange={(e) => handleProviderChange(e.target.value as LLMProvider)}
                      className="w-full bg-surface-card border border-ink-200 rounded-md px-3 py-2 text-sm text-ink-900 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500"
                    >
                      <option value="openai">OpenAI</option>
                      <option value="openrouter">OpenRouter</option>
                      <option value="gemini">Google Gemini</option>
                      <option value="anthropic">Anthropic Claude</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-ink-700 mb-1">Modelo</label>
                    <input
                      type="text"
                      value={llmModel}
                      onChange={(e) => setLlmModel(e.target.value)}
                      className="w-full bg-surface-card border border-ink-200 rounded-md px-3 py-2 text-sm text-ink-900 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-ink-700 mb-2">
                    Matriz de Permissões (Tool Sender)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {TOOL_NAMES.map((tool) => (
                      <div
                        key={tool}
                        className="flex items-center justify-between gap-2 bg-surface-canvas border border-ink-100 rounded-md px-2.5 py-1.5"
                      >
                        <span className="text-xs font-medium text-ink-900 truncate">
                          {TOOL_META[tool].label}
                        </span>
                        <select
                          value={permissions[tool]}
                          onChange={(e) =>
                            setPermissions((prev) => ({
                              ...prev,
                              [tool]: e.target.value as PermissionPolicy,
                            }))
                          }
                          className="bg-surface-card border border-ink-200 rounded px-2 py-1 text-xs text-ink-900"
                        >
                          <option value="allow">Allow</option>
                          <option value="require_approval">Approval</option>
                          <option value="deny">Deny</option>
                        </select>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-surface-canvas border border-ink-100 rounded-lg p-3 space-y-2">
                  <p className="text-xs font-medium text-ink-700">
                    Credencial inicial opcional no Cofre (mascarada na UI, nunca enviada ao LLM)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={credKey}
                      onChange={(e) => setCredKey(e.target.value)}
                      placeholder="Ex: X_OAUTH_TOKEN"
                      className="bg-surface-card border border-ink-200 rounded-md px-3 py-1.5 text-xs text-ink-900 placeholder:text-ink-500"
                    />
                    <input
                      type="password"
                      value={credSecret}
                      onChange={(e) => setCredSecret(e.target.value)}
                      placeholder="Valor secreto..."
                      className="bg-surface-card border border-ink-200 rounded-md px-3 py-1.5 text-xs text-ink-900 placeholder:text-ink-500"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-ink-100">
            <button
              type="button"
              onClick={onClose}
              className="bg-surface-card hover:bg-surface-subtle text-ink-900 border border-ink-200 font-medium text-sm rounded-md px-4 py-2 transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting || !name.trim()}
              className="bg-brand-500 hover:bg-brand-600 active:bg-brand-700 text-white font-medium text-sm rounded-md px-4 py-2 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Criando...' : 'Criar Assistente'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
