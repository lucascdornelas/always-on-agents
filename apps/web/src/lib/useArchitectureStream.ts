import { useCallback, useEffect, useRef, useState } from 'react';
import type { ArchNode, ArchitectureSnapshot, TraceEvent } from '@always-on/shared';
import { api } from './api';

export interface ActiveEdge {
  from: string;
  to: string;
  level: TraceEvent['level'];
  expiresAt: number;
}

export function useArchitectureStream() {
  const [snapshot, setSnapshot] = useState<ArchitectureSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeNodes, setActiveNodes] = useState<Record<string, number>>({});
  const [activeEdges, setActiveEdges] = useState<ActiveEdge[]>([]);
  const cleanupTimerRef = useRef<number | null>(null);

  const pulseFromTrace = useCallback((trace: TraceEvent) => {
    const expiresAt = Date.now() + 1400;
    setActiveNodes((prev) => {
      const next = { ...prev };
      if (trace.fromNode !== 'user' && trace.fromNode !== 'external' && trace.fromNode !== 'chat') {
        next[trace.fromNode] = expiresAt;
      }
      if (trace.toNode !== 'chat') {
        next[trace.toNode] = expiresAt;
      }
      return next;
    });

    setActiveEdges((prev) => [
      ...prev.filter((e) => e.expiresAt > Date.now()).slice(-10),
      {
        from: trace.fromNode,
        to: trace.toNode,
        level: trace.level,
        expiresAt,
      },
    ]);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await api.getSnapshot();
      setSnapshot(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar snapshot');
    }
  }, []);

  useEffect(() => {
    void refresh();

    const source = new EventSource('/api/stream');

    source.addEventListener('open', () => {
      setConnected(true);
      setError(null);
    });

    source.addEventListener('snapshot', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as ArchitectureSnapshot;
        setSnapshot(data);
        setConnected(true);
      } catch {
        // ignore malformed frame
      }
    });

    source.addEventListener('trace', (ev) => {
      try {
        const trace = JSON.parse((ev as MessageEvent).data) as TraceEvent;
        pulseFromTrace(trace);
      } catch {
        // ignore malformed frame
      }
    });

    source.onerror = () => {
      setConnected(false);
    };

    cleanupTimerRef.current = window.setInterval(() => {
      const now = Date.now();
      setActiveNodes((prev) => {
        let changed = false;
        const next: Record<string, number> = {};
        for (const [k, exp] of Object.entries(prev)) {
          if (exp > now) {
            next[k] = exp;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      setActiveEdges((prev) => {
        const filtered = prev.filter((e) => e.expiresAt > now);
        return filtered.length === prev.length ? prev : filtered;
      });
    }, 300);

    return () => {
      source.close();
      if (cleanupTimerRef.current) {
        window.clearInterval(cleanupTimerRef.current);
      }
    };
  }, [pulseFromTrace, refresh]);

  const isNodeActive = useCallback(
    (node: ArchNode) => Boolean(activeNodes[node] && activeNodes[node] > Date.now()),
    [activeNodes]
  );

  const isEdgeActive = useCallback(
    (from: string, to: string) =>
      activeEdges.some((e) => e.from === from && e.to === to && e.expiresAt > Date.now()),
    [activeEdges]
  );

  return {
    snapshot,
    connected,
    error,
    refresh,
    isNodeActive,
    isEdgeActive,
  };
}
