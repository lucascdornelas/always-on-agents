import {
  DEFAULT_MODEL_BY_PROVIDER,
  type DemoControlsState,
  type LLMProvider,
  type LLMRuntimeStatus,
} from '@always-on/shared';

export interface RuntimeControls {
  getControls(): DemoControlsState;
  updateControls(patch: Partial<DemoControlsState>): DemoControlsState;
  resetControls(): DemoControlsState;
  paceStep(): Promise<void>;
  getProviderKey(provider: LLMProvider): string | null;
  getProviderDefaultModel(provider: LLMProvider): string;
  setProviderSettings(
    provider: LLMProvider,
    settings: { apiKey?: string; defaultModel?: string }
  ): void;
  getLLMStatus(): LLMRuntimeStatus;
}

const ENV_KEY_BY_PROVIDER: Record<LLMProvider, string> = {
  openai: 'OPENAI_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  gemini: 'GEMINI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
};

export function createRuntimeControls(): RuntimeControls {
  let controls: DemoControlsState = {
    workerPaused: false,
    outboxPaused: false,
    simulateOutboxFailure: false,
    slowMoMs: 0,
  };

  const apiKeys: Partial<Record<LLMProvider, string>> = {};
  const defaultModels: Record<LLMProvider, string> = { ...DEFAULT_MODEL_BY_PROVIDER };

  function readEnvKey(provider: LLMProvider): string | null {
    const override = apiKeys[provider];
    if (override !== undefined) {
      return override.trim() || null;
    }
    const envVal = process.env[ENV_KEY_BY_PROVIDER[provider]];
    return envVal?.trim() || null;
  }

  return {
    getControls() {
      return { ...controls };
    },
    updateControls(patch) {
      controls = {
        ...controls,
        ...patch,
        slowMoMs:
          patch.slowMoMs !== undefined
            ? Math.max(0, Math.min(3000, Math.round(patch.slowMoMs)))
            : controls.slowMoMs,
      };
      return { ...controls };
    },
    resetControls() {
      controls = {
        workerPaused: false,
        outboxPaused: false,
        simulateOutboxFailure: false,
        slowMoMs: 0,
      };
      return { ...controls };
    },
    async paceStep() {
      if (controls.slowMoMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, controls.slowMoMs));
      }
    },
    getProviderKey(provider) {
      return readEnvKey(provider);
    },
    getProviderDefaultModel(provider) {
      return defaultModels[provider];
    },
    setProviderSettings(provider, settings) {
      if (settings.apiKey !== undefined) {
        apiKeys[provider] = settings.apiKey;
      }
      if (settings.defaultModel !== undefined && settings.defaultModel.trim()) {
        defaultModels[provider] = settings.defaultModel.trim();
      }
    },
    getLLMStatus() {
      return {
        providers: {
          openai: {
            configured: Boolean(readEnvKey('openai')),
            defaultModel: defaultModels.openai,
          },
          openrouter: {
            configured: Boolean(readEnvKey('openrouter')),
            defaultModel: defaultModels.openrouter,
          },
          gemini: {
            configured: Boolean(readEnvKey('gemini')),
            defaultModel: defaultModels.gemini,
          },
          anthropic: {
            configured: Boolean(readEnvKey('anthropic')),
            defaultModel: defaultModels.anthropic,
          },
        },
      };
    },
  };
}
