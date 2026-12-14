import { useEffect, useState } from 'react';
import { Check, Trash2, Users, X } from 'lucide-react';
import type { Bot, Conversation, CreateRoomInput } from '@always-on/shared';
import { BotAvatar, StatusBadge } from './ui';

interface CreateRoomModalProps {
  open: boolean;
  bots: Bot[];
  editingRoom?: Conversation | null;
  onClose: () => void;
  onSave: (input: CreateRoomInput, editingRoomId?: string) => Promise<void>;
  onDelete?: (roomId: string) => Promise<void>;
}

export function CreateRoomModal({
  open,
  bots,
  editingRoom,
  onClose,
  onSave,
  onDelete,
}: CreateRoomModalProps) {
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingRoom) {
      setTitle(editingRoom.title);
      setSubtitle(editingRoom.subtitle);
      setSelectedIds(editingRoom.participantBotIds);
    } else {
      setTitle('');
      setSubtitle('');
      setSelectedIds(bots.slice(0, 2).map((b) => b.id));
    }
  }, [open, editingRoom, bots]);

  if (!open) return null;

  function toggleBot(botId: string) {
    setSelectedIds((prev) =>
      prev.includes(botId) ? prev.filter((id) => id !== botId) : [...prev, botId]
    );
  }

  function selectAllBots() {
    setSelectedIds(bots.map((b) => b.id));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || selectedIds.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      await onSave(
        {
          title: title.trim(),
          subtitle: subtitle.trim() || undefined,
          participantBotIds: selectedIds,
        },
        editingRoom?.id
      );
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!editingRoom || !onDelete || deleting) return;
    setDeleting(true);
    try {
      await onDelete(editingRoom.id);
      onClose();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-ink-900/40 flex items-center justify-center p-4">
      <div className="bg-surface-card border border-ink-100 rounded-xl shadow-popover w-full max-w-xl max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-ink-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-ink-900 text-accent-lime flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display font-semibold text-lg text-ink-900">
                {editingRoom ? 'Editar Sala Compartilhada' : 'Nova Sala Compartilhada'}
              </h2>
              <p className="text-xs text-ink-500">
                Escolha quaisquer assistentes para conversar e colaborar no mesmo espaço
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

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink-700 mb-1">
                Nome da Sala
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex: Squad Produto"
                className="w-full bg-surface-card border border-ink-200 rounded-md px-3 py-2 text-sm text-ink-900 placeholder:text-ink-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-700 mb-1">
                Descrição (opcional)
              </label>
              <input
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="Ex: Alinhamento diário e lembretes"
                className="w-full bg-surface-card border border-ink-200 rounded-md px-3 py-2 text-sm text-ink-900 placeholder:text-ink-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-ink-700">
                  Assistentes Participantes
                </span>
                <StatusBadge variant="info">{selectedIds.length} selecionado(s)</StatusBadge>
              </div>
              <button
                type="button"
                onClick={selectAllBots}
                className="text-xs font-medium text-brand-600 hover:text-brand-700 cursor-pointer"
              >
                Selecionar todos
              </button>
            </div>

            {selectedIds.length === 1 && (
              <p className="text-[11px] bg-warning-bg text-warning-text border border-ink-100 rounded-md px-3 py-1.5">
                Selecione 2 ou mais assistentes para testar interações em grupo e menções (@Nome).
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-0.5">
              {bots.map((bot) => {
                const checked = selectedIds.includes(bot.id);
                return (
                  <button
                    key={bot.id}
                    type="button"
                    onClick={() => toggleBot(bot.id)}
                    className={`text-left rounded-lg p-2.5 border transition-colors cursor-pointer flex items-center gap-2.5 ${
                      checked
                        ? 'bg-brand-50 border-brand-500 shadow-card'
                        : 'bg-surface-canvas border-ink-100 hover:bg-surface-subtle'
                    }`}
                  >
                    <BotAvatar name={bot.name} variant={bot.avatarVariant} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="font-display font-semibold text-xs text-ink-900 truncate">
                        {bot.name}
                      </div>
                      <div className="text-[11px] text-ink-500 truncate">{bot.roleTitle}</div>
                    </div>
                    <span
                      className={`w-5 h-5 rounded flex items-center justify-center border shrink-0 ${
                        checked
                          ? 'bg-brand-500 border-brand-500 text-white'
                          : 'bg-surface-card border-ink-200 text-transparent'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-3 border-t border-ink-100">
            <div>
              {editingRoom && onDelete && (
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  disabled={deleting}
                  className="inline-flex items-center gap-1.5 text-danger-text hover:bg-danger-bg border border-transparent hover:border-ink-200 font-medium text-xs rounded-md px-3 py-2 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {deleting ? 'Excluindo...' : 'Excluir sala'}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="bg-surface-card hover:bg-surface-subtle text-ink-900 border border-ink-200 font-medium text-sm rounded-md px-4 py-2 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting || !title.trim() || selectedIds.length === 0}
                className="bg-brand-500 hover:bg-brand-600 active:bg-brand-700 text-white font-medium text-sm rounded-md px-4 py-2 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {submitting
                  ? 'Salvando...'
                  : editingRoom
                    ? 'Salvar Alterações'
                    : 'Criar Sala'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
