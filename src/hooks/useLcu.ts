import { invoke, isTauri } from '@tauri-apps/api/core';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Summoner } from '@/lib/types';

export function useLcuConnection(pollInterval: number, autoConnect: boolean) {
  const [connected, setConnected] = useState(false);
  const [summoner, setSummoner] = useState<Summoner | null>(null);
  const [loading, setLoading] = useState(autoConnect && isTauri());
  const [revision, setRevision] = useState(0);
  const connection = useRef(false);
  const operation = useRef(0);
  const active = useRef(false);

  const detect = useCallback(async (manual = false) => {
    if (!isTauri() || (active.current && !manual)) return;
    const request = ++operation.current;
    active.current = true;
    if (manual) setLoading(true);
    try {
      const state = await invoke<{ connected: boolean; summoner: Summoner | null }>('get_client_state')
        .catch(() => ({ connected: false, summoner: null }));
      const { connected, summoner: current } = state;
      if (request !== operation.current) return;
      connection.current = connected;
      setConnected(connected);
      setSummoner(previous => (
        previous?.puuid === current?.puuid
        && previous?.displayName === current?.displayName
        && previous?.gameName === current?.gameName
        && previous?.tagLine === current?.tagLine
        && previous?.summonerLevel === current?.summonerLevel
        && previous?.profileIconId === current?.profileIconId
          ? previous : current
      ));
      if (manual) setRevision(value => value + 1);
    } finally {
      if (request === operation.current) {
        active.current = false;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    if (autoConnect || connection.current) void detect();
    else setLoading(false);
    const interval = window.setInterval(() => {
      if (autoConnect || connection.current) void detect();
    }, pollInterval);
    return () => {
      operation.current++;
      active.current = false;
      window.clearInterval(interval);
    };
  }, [autoConnect, detect, pollInterval]);

  return { connected, summoner, loading, revision, refresh: () => detect(true) };
}

export const LcuContext = createContext<ReturnType<typeof useLcuConnection> | null>(null);

export function useLcu() {
  const connection = useContext(LcuContext);
  if (!connection) throw new Error('League connection is unavailable.');
  return connection;
}
