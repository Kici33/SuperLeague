import { getVersion } from '@tauri-apps/api/app';
import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppSettings } from '@/lib/types';

type ChannelName = AppSettings['releaseChannel'];
type UpdateInfo = { version: string; notes?: string | null };
type DownloadProgress = { bytes: number; total: number | null; installing: boolean };
type UpdateStatus =
  | { kind: 'idle' | 'checking' | 'current' | 'unsupported' }
  | { kind: 'available'; update: UpdateInfo }
  | { kind: 'downloading'; update: UpdateInfo; progress: DownloadProgress }
  | { kind: 'installing'; update: UpdateInfo }
  | { kind: 'restarting'; update: UpdateInfo }
  | { kind: 'error'; message: string };

const SIX_HOURS = 6 * 60 * 60 * 1000;

export function useUpdater(channel: ChannelName) {
  const enabled = isTauri() && import.meta.env.PROD;
  const [version, setVersion] = useState('');
  const [result, setResult] = useState<{ channel: ChannelName; status: UpdateStatus } | null>(null);
  const latestOperation = useRef(0);
  const installing = useRef(false);
  const status: UpdateStatus = result?.channel === channel
    ? result.status
    : enabled ? { kind: 'idle' } : { kind: 'unsupported' };

  useEffect(() => {
    if (isTauri()) void getVersion().then(setVersion, () => undefined);
  }, []);

  const check = useCallback(async () => {
    if (!enabled || installing.current) return;
    const operation = ++latestOperation.current;
    setResult({ channel, status: { kind: 'checking' } });
    try {
      const update = await invoke<UpdateInfo | null>('check_app_update', { channel });
      if (operation === latestOperation.current) {
        setResult({ channel, status: update ? { kind: 'available', update } : { kind: 'current' } });
      }
    } catch (error) {
      if (operation === latestOperation.current) {
        setResult({ channel, status: { kind: 'error', message: String(error) } });
      }
    }
  }, [channel, enabled]);

  useEffect(() => {
    if (!enabled) return;
    const startup = window.setTimeout(check, 1200);
    const interval = window.setInterval(check, SIX_HOURS);
    return () => {
      latestOperation.current++;
      window.clearTimeout(startup);
      window.clearInterval(interval);
    };
  }, [check, enabled]);

  const install = async () => {
    if (status.kind !== 'available' || installing.current) return;
    const { update } = status;
    installing.current = true;
    const progress = new Channel<DownloadProgress>();
    const show = (status: UpdateStatus) => setResult({ channel, status });
    progress.onmessage = (event) => {
      show(event.installing ? { kind: 'installing', update } : { kind: 'downloading', update, progress: event });
    };
    show({ kind: 'downloading', update, progress: { bytes: 0, total: null, installing: false } });
    try {
      await invoke('install_app_update', { channel, version: update.version, progress });
      show({ kind: 'restarting', update });
    } catch (error) {
      installing.current = false;
      show({ kind: 'error', message: String(error) });
    }
  };

  return { status, version, check, install };
}

export type AppUpdater = ReturnType<typeof useUpdater>;
