import { useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import type { LLMProvider, LLMRuntimeStatus } from '@always-on/shared';
import { StatusBadge } from './ui';

interface SettingsModalProps {
  open: boolean;
  llmStatus: LLMRuntimeStatus | null;
  onClose: () => void;
  onSave: (
    providers: Partial<Record<LLMProvider, { apiKey?: string; defaultModel?: string }>>
  ) => Promise<void>;
}

const PROVIDERS: Array<{ id: LLMProvider; label: string }> = [
  { id: 'openai', label: 'OpenAI' },
  { id: 'openrouter', label: 'OpenRouter' },
  { id: 'gemini', label: 'Google Gemini' },
  { id: 'anthropic', label: 'Anthropic Claude' },
];

export function SettingsModal({ open, llmStatus, onClose, onSave }: SettingsModalProps) {
  const [keys, setKeys] = useState<Record<LLMProvider, string>>({
    openai: '',
    openrouter: '',
    gemini: '',
    anthropic: '',
  });
  const [models, setModels] = useState<Record<LLMProvider, string>>({
    openai: llmStatus?.providers.openai.defaultModel ?? 'gpt-4o-mini',
    openrouter: llmStatus?.providers.openrouter.defaultModel ?? 'openai/gpt-4o-mini',
    gemini: llmStatus?.providers.gemini.defaultModel ?? 'gemini-2.5-flash',
    anthropic: llmStatus?.providers.anthropic.defaultModel ?? 'claude-3-5-sonnet-latest',
  });
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Partial<Record<LLMProvider, { apiKey?: string; defaultModel?: string }>> = {};
      for (const p of PROVIDERS) {
        payload[p.id] = {
          ...(keys[p.id].trim() ? { apiKey: keys[p.id].trim() } : {}),
          ...(models[p.id].trim() ? { defaultModel: models[p.id].trim() } : {}),
        };
      }
      await onSave(payload);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-ink-900/40 flex items-center justify-center p-4">
      <div className="bg-surface-card border border-ink-100 rounded-xl shadow-popover w-full max-w-xl flex flex-col">
        <div className="px-6 py-4 border-b border-ink-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-brand-500" />
            <div>
              <h2 className="font-display font-semibold text-lg text-ink-900">
                Provedores LLM (Runtime)
              </h2>
              <p className="text-xs text-ink-500">
                Chaves ficam apenas em memória do backend. Sem chave, o Simulador entra automaticamente.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-surface-subtle text-ink-500 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-4">
          {PROVIDERS.map((p) => {
            const configured = llmStatus?.providers[p.id].configured ?? false;
            return (
              <div
                key={p.id}
                className="bg-surface-canvas border border-ink-100 rounded-lg p-3 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-display font-semibold text-sm text-ink-900">
                    {p.label}
                  </span>
                  <StatusBadge variant={configured ? 'success' : 'neutral'}>
                    {configured ? 'Configurada' : 'Não configurada'}
                  </StatusBadge>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="password"
                    value={keys[p.id]}
                    onChange={(e) =>
                      setKeys((prev) => ({ ...prev, [p.id]: e.target.value }))
                    }
                    placeholder={
                      configured ? '•••• (preencha para substituir)' : 'Cole a API key...'
                    }
                    className="bg-surface-card border border-ink-200 rounded-md px-3 py-1.5 text-xs text-ink-900 placeholder:text-ink-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500"
                  />
                  <input
                    type="text"
                    value={models[p.id]}
                    onChange={(e) =>
                      setModels((prev) => ({ ...prev, [p.id]: e.target.value }))
                    }
                    placeholder="Modelo padrão"
                    className="bg-surface-card border border-ink-200 rounded-md px-3 py-1.5 text-xs text-ink-900 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500"
                  />
                </div>
              </div>
            );
          })}

          <div className="flex justify-end gap-2 pt-2 border-t border-ink-100">
            <button
              type="button"
              onClick={onClose}
              className="bg-surface-card hover:bg-surface-subtle text-ink-900 border border-ink-200 font-medium text-sm rounded-md px-4 py-2 transition-colors cursor-pointer"
            >
              Fechar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="bg-brand-500 hover:bg-brand-600 active:bg-brand-700 text-white font-medium text-sm rounded-md px-4 py-2 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Salvando...' : 'Salvar Configurações'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
