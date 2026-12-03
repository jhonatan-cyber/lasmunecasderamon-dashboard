'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSharedSSE } from '@/hooks/shared/useSharedSSE';
import { useCurrentUser } from '@/hooks/auth/useCurrentUser';
import { realtimeTargets, matchesTarget } from '@/lib/utils/realtimeTargets';

export function useRealtimeInvalidation(): void {
  const queryClient = useQueryClient();
  const { user } = useCurrentUser();

  const pending = useRef<Set<string>>(new Set());
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconcileTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(() => {
    flushTimer.current = null;
    if (pending.current.size === 0) return;
    const targets = Array.from(pending.current);
    pending.current.clear();
    queryClient.invalidateQueries({ predicate: query => matchesTarget(query.queryKey, targets) });
  }, [queryClient]);

  const schedule = useCallback(
    (targets: readonly string[]) => {
      if (targets.length === 0) return;
      for (const target of targets) pending.current.add(target);

      if (flushTimer.current) return;
      flushTimer.current = setTimeout(flush, 250);
    },
    [flush]
  );

  const scheduleReconciliation = useCallback(() => {
    if (reconcileTimer.current) return;
    reconcileTimer.current = setTimeout(() => {
      reconcileTimer.current = null;
      if (flushTimer.current) {
        clearTimeout(flushTimer.current);
        flushTimer.current = null;
      }
      pending.current.clear();
      void queryClient.invalidateQueries({ refetchType: 'active' });
    }, 250);
  }, [queryClient]);

  useEffect(
    () => () => {
      if (flushTimer.current) {
        clearTimeout(flushTimer.current);
        flushTimer.current = null;
      }
      if (reconcileTimer.current) {
        clearTimeout(reconcileTimer.current);
        reconcileTimer.current = null;
      }
      pending.current.clear();
    },
    []
  );

  useEffect(() => {
    if (!user || typeof window === 'undefined') return;

    const handleFocus = () => scheduleReconciliation();
    const handleVisibility = () => {
      if (!document.hidden) scheduleReconciliation();
    };

    window.addEventListener('focus', handleFocus);
    window.addEventListener('online', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [scheduleReconciliation, user]);

  const sseUrl = user ? '/api/notifications/sse' : null;

  useSharedSSE(sseUrl, payload => {
    if (typeof payload?.type !== 'string') return;

    // El servidor envía `connected` al establecer o recuperar el SSE. Como no hay
    // replay de eventos, se reconcilian las consultas activas antes de continuar.
    if (payload.type === 'connected') {
      scheduleReconciliation();
      return;
    }
    const targets = realtimeTargets(payload);
    if (targets.includes('*')) {
      scheduleReconciliation();
      return;
    }
    schedule(targets);
  });
}
