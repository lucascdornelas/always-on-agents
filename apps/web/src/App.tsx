import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ARCH_NODE_META,
  type ArchNode,
  type Bot,
  type Conversation,
  type CreateRoomInput,
  type InspectorTab,
} from '@always-on/shared';
import { api } from './lib/api';
import { useArchitectureStream } from './lib/useArchitectureStream';
import { HeaderBar, type DevLayoutMode } from './components/HeaderBar';
import { BotSidebar } from './components/BotSidebar';
import { ChatPanel } from './components/ChatPanel';
import { DevWorkspace } from './components/DevWorkspace';
import { CreateBotModal } from './components/CreateBotModal';
import { CreateRoomModal } from './components/CreateRoomModal';
import { SettingsModal } from './components/SettingsModal';

function initialDevMode(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('dev') === '1';
  } catch {
    return false;
  }
}

export function App() {
  const { snapshot, connected, error, refresh, isNodeActive, isEdgeActive } =
    useArchitectureStream();

  const [devMode, setDevMode] = useState<boolean>(initialDevMode);
  const [devLayout, setDevLayout] = useState<DevLayoutMode>('split');
  const [selectedConversationId, setSelectedConversationId] = useState<string>('conv_muse');
  const [selectedNode, setSelectedNode] = useState<ArchNode | null>(null);
  const [activeTab, setActiveTab] = useState<InspectorTab>('trace');
  const [createBotOpen, setCreateBotOpen] = useState(false);
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<Conversation | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  const logoClicksRef = useRef<number[]>([]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        setDevMode((prev) => !prev);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleLogoClick = useCallback(() => {
    const now = Date.now();
    const recent = [...logoClicksRef.current.filter((t) => now - t < 2000), now];
    if (recent.length >= 5) {
      logoClicksRef.current = [];
      setDevMode((prev) => !prev);
    } else {
      logoClicksRef.current = recent;
    }
  }, []);

  useEffect(() => {
    if (
      snapshot &&
      snapshot.conversations.length > 0 &&
      !snapshot.conversations.some((c) => c.id === selectedConversationId)
    ) {
      setSelectedConversationId(snapshot.conversations[0].id);
    }
  }, [snapshot, selectedConversationId]);

  const currentConversation =
    snapshot?.conversations.find((c) => c.id === selectedConversationId) ??
    snapshot?.conversations[0] ??
    null;

  function handleSelectNode(node: ArchNode) {
    setSelectedNode(node);
    setActiveTab(ARCH_NODE_META[node].inspectorTab);
  }

  async function handleResetDemo() {
    setResetting(true);
    try {
      await api.resetDemo();
      setSelectedConversationId('conv_muse');
      setSelectedNode(null);
      setActiveTab('trace');
      await refresh();
    } finally {
      setResetting(false);
    }
  }

  async function handleToggleBotEngine(bot: Bot) {
    const nextMode = bot.engineMode === 'simulator' ? 'llm' : 'simulator';
    await api.updateBot(bot.id, { engineMode: nextMode });
  }

  function openNewRoomModal() {
    setEditingRoom(null);
    setRoomModalOpen(true);
  }

  function openEditRoomModal(room: Conversation) {
    setEditingRoom(room);
    setRoomModalOpen(true);
  }

  async function handleSaveRoom(input: CreateRoomInput, editingRoomId?: string) {
    if (editingRoomId) {
      await api.updateRoom(editingRoomId, input);
    } else {
      const created = await api.createRoom(input);
      setSelectedConversationId(created.id);
    }
  }

  async function handleDeleteRoom(roomId: string) {
    await api.deleteRoom(roomId);
    if (selectedConversationId === roomId) {
      const fallback = snapshot?.conversations.find((c) => c.id !== roomId);
      if (fallback) {
        setSelectedConversationId(fallback.id);
      }
    }
  }

  const sharedRooms =
    snapshot?.conversations.filter((c) => c.type === 'shared_room') ?? [];

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-surface-canvas text-ink-900 font-sans antialiased">
      <HeaderBar
        botCount={snapshot?.bots.length ?? 0}
        devMode={devMode}
        devLayout={devLayout}
        onLogoClick={handleLogoClick}
        onChangeDevLayout={setDevLayout}
        onCloseDev={() => setDevMode(false)}
      />

      {error && (
        <div className="mx-4 mt-3 bg-danger-bg text-danger-text border border-ink-200 rounded-md px-4 py-2 text-xs">
          Erro ao conectar no servidor backend: {error}. Verifique se `apps/server` está rodando na porta 3001.
        </div>
      )}

      {!snapshot ? (
        <main className="flex-1 flex items-center justify-center p-8 text-sm text-ink-500">
          Carregando assistentes Always On...
        </main>
      ) : !devMode ? (
        /* === VISÃO DE PRODUTO (PADRÃO) === */
        <main className="max-w-7xl w-full mx-auto flex-1 min-h-0 p-4 flex flex-col lg:flex-row gap-4">
          <BotSidebar
            bots={snapshot.bots}
            conversations={snapshot.conversations}
            messages={snapshot.messages}
            outbox={snapshot.outbox}
            selectedConversationId={currentConversation?.id ?? ''}
            onSelectConversation={(id) => setSelectedConversationId(id)}
            onOpenCreateBot={() => setCreateBotOpen(true)}
            onOpenCreateRoom={openNewRoomModal}
            devMode={false}
          />

          <ChatPanel
            conversation={currentConversation}
            bots={snapshot.bots}
            messages={snapshot.messages}
            eventbox={snapshot.eventbox}
            outbox={snapshot.outbox}
            devMode={false}
            onSendMessage={async (content) => {
              if (!currentConversation) return;
              await api.sendMessage(currentConversation.id, content);
            }}
            onInjectExternalEvent={async (type) => {
              if (!currentConversation) return;
              await api.injectExternalEvent({
                conversationId: currentConversation.id,
                type,
              });
            }}
            onToggleBotEngine={handleToggleBotEngine}
            onApproveOutbox={async (id) => {
              await api.approveOutbox(id);
            }}
            onRejectOutbox={async (id) => {
              await api.rejectOutbox(id);
            }}
            onOpenInspectorTab={(tab) => setActiveTab(tab)}
            onManageRoomParticipants={openEditRoomModal}
          />
        </main>
      ) : devLayout === 'full' ? (
        /* === MODO DEV — ARQUITETURA EM TELA CHEIA === */
        <main className="max-w-[1600px] w-full mx-auto flex-1 min-h-0 p-4 flex flex-col">
          <DevWorkspace
            snapshot={snapshot}
            connected={connected}
            selectedConversationId={currentConversation?.id ?? ''}
            selectedConversationTitle={currentConversation?.title ?? 'Conversa'}
            selectedNode={selectedNode}
            activeTab={activeTab}
            resetting={resetting}
            isNodeActive={isNodeActive}
            isEdgeActive={isEdgeActive}
            onSelectNode={handleSelectNode}
            onTabChange={setActiveTab}
            onUpdateControls={async (patch) => {
              await api.updateControls(patch);
            }}
            onInjectExternalEvent={async (type) => {
              if (!currentConversation) return;
              await api.injectExternalEvent({
                conversationId: currentConversation.id,
                type,
              });
            }}
            onOpenSettings={() => setSettingsOpen(true)}
            onResetDemo={() => void handleResetDemo()}
          />
        </main>
      ) : (
        /* === MODO DEV — SPLIT-SCREEN === */
        <main className="flex-1 min-h-0 p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 flex flex-col gap-3 min-h-0">
            <BotSidebar
              bots={snapshot.bots}
              conversations={snapshot.conversations}
              messages={snapshot.messages}
              outbox={snapshot.outbox}
              selectedConversationId={currentConversation?.id ?? ''}
              onSelectConversation={(id) => setSelectedConversationId(id)}
              onOpenCreateBot={() => setCreateBotOpen(true)}
              onOpenCreateRoom={openNewRoomModal}
              devMode={true}
              compact={true}
            />

            <ChatPanel
              conversation={currentConversation}
              bots={snapshot.bots}
              messages={snapshot.messages}
              eventbox={snapshot.eventbox}
              outbox={snapshot.outbox}
              devMode={true}
              onSendMessage={async (content) => {
                if (!currentConversation) return;
                await api.sendMessage(currentConversation.id, content);
              }}
              onInjectExternalEvent={async (type) => {
                if (!currentConversation) return;
                await api.injectExternalEvent({
                  conversationId: currentConversation.id,
                  type,
                });
              }}
              onToggleBotEngine={handleToggleBotEngine}
              onApproveOutbox={async (id) => {
                await api.approveOutbox(id);
              }}
              onRejectOutbox={async (id) => {
                await api.rejectOutbox(id);
              }}
              onOpenInspectorTab={(tab) => setActiveTab(tab)}
              onManageRoomParticipants={openEditRoomModal}
            />
          </div>

          <div className="lg:col-span-7 flex flex-col min-h-0">
            <DevWorkspace
              snapshot={snapshot}
              connected={connected}
              selectedConversationId={currentConversation?.id ?? ''}
              selectedConversationTitle={currentConversation?.title ?? 'Conversa'}
              selectedNode={selectedNode}
              activeTab={activeTab}
              resetting={resetting}
              isNodeActive={isNodeActive}
              isEdgeActive={isEdgeActive}
              onSelectNode={handleSelectNode}
              onTabChange={setActiveTab}
              onUpdateControls={async (patch) => {
                await api.updateControls(patch);
              }}
              onInjectExternalEvent={async (type) => {
                if (!currentConversation) return;
                await api.injectExternalEvent({
                  conversationId: currentConversation.id,
                  type,
                });
              }}
              onOpenSettings={() => setSettingsOpen(true)}
              onResetDemo={() => void handleResetDemo()}
            />
          </div>
        </main>
      )}

      <CreateBotModal
        open={createBotOpen}
        sharedRooms={sharedRooms}
        onClose={() => setCreateBotOpen(false)}
        onCreate={async (input) => {
          const res = await api.createBot(input);
          setSelectedConversationId(res.conversation.id);
        }}
      />

      <CreateRoomModal
        open={roomModalOpen}
        bots={snapshot?.bots ?? []}
        editingRoom={editingRoom}
        onClose={() => {
          setRoomModalOpen(false);
          setEditingRoom(null);
        }}
        onSave={handleSaveRoom}
        onDelete={handleDeleteRoom}
      />

      <SettingsModal
        open={settingsOpen}
        llmStatus={snapshot?.llmStatus ?? null}
        onClose={() => setSettingsOpen(false)}
        onSave={async (providers) => {
          await api.saveLLMSettings(providers);
        }}
      />
    </div>
  );
}

export default App;
