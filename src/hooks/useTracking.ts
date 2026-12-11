import { invoke, isTauri } from '@tauri-apps/api/core';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Summoner } from '@/lib/types';
import { useLcu } from './useLcu';

type TrackedAccount = {
  id: number;
  puuid: string;
  riotId: string;
  region: string;
  lastSyncedAt: number | null;
  profileIconId: number | null;
};

export type SavedAccount = {
  puuid: string;
  name: string;
  region?: string;
  syncedAt: number | null;
  profileIconId?: number | null;
};

const SECTIONS = ['summoner', 'ranked', 'matches', 'masteries', 'challenges', 'challengeSummary', 'eternals', 'skins'] as const;
export type TrackingSection = typeof SECTIONS[number];

export type TrackingSnapshot = {
  account: TrackedAccount;
  summoner: Summoner;
  ranked: unknown | null;
  matches: unknown | null;
  masteries: unknown | null;
  challenges: unknown | null;
  challengeSummary: unknown | null;
  eternals: unknown | null;
  skins: unknown | null;
  masteryTrend?: { observedAt: number; points: number; champions: number }[];
  syncedAt: Partial<Record<TrackingSection, number>>;
};

const SELECTED_ACCOUNT = 'superleague_tracking_account';
const SYNC_INTERVAL = 2 * 60 * 1000;

function toSavedAccount(account: TrackedAccount): SavedAccount {
  return {
    puuid: account.puuid,
    name: account.riotId,
    region: account.region || undefined,
    syncedAt: account.lastSyncedAt,
    profileIconId: account.profileIconId,
  };
}

function readSelected(): string | null {
  try {
    return localStorage.getItem(SELECTED_ACCOUNT);
  } catch {
    return null;
  }
}

export function useTrackingState() {
  const { summoner } = useLcu();
  const [accounts, setAccounts] = useState<SavedAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(isTauri);
  const [selectedPuuid, setSelectedPuuid] = useState(readSelected);
  const [stored, setStored] = useState<TrackingSnapshot | null>(null);
  const [loadedPuuid, setLoadedPuuid] = useState<string | null>(null);
  const [syncingPuuid, setSyncingPuuid] = useState<string | null>(null);
  const [readError, setReadError] = useState<{ puuid: string; message: string } | null>(null);
  const [syncError, setSyncError] = useState<{ puuid: string; message: string } | null>(null);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const requests = useRef(new Set<string>());
  const listRequest = useRef(0);
  const livePuuid = summoner?.puuid || null;
  const selected = accounts.find(account => account.puuid === selectedPuuid);
  const effectivePuuid = selected?.puuid ?? livePuuid ?? accounts[0]?.puuid ?? null;
  const snapshot = stored?.account.puuid === effectivePuuid ? stored : null;
  const isLive = Boolean(livePuuid && livePuuid === effectivePuuid);
  const account = accounts.find(item => item.puuid === effectivePuuid)
    ?? (isLive && summoner ? {
      puuid: summoner.puuid,
      name: summoner.tagLine ? `${summoner.gameName || summoner.displayName}#${summoner.tagLine}` : summoner.gameName || summoner.displayName,
      syncedAt: null,
      profileIconId: summoner.profileIconId,
    } : null);

  const reload = useCallback(async () => {
    if (!isTauri()) return;
    const request = ++listRequest.current;
    try {
      const saved = await invoke<TrackedAccount[]>('list_tracked_accounts');
      if (request === listRequest.current) {
        setAccounts(saved.map(toSavedAccount));
        setAccountsError(null);
      }
    } catch (error) {
      if (request === listRequest.current) setAccountsError(String(error));
    } finally {
      if (request === listRequest.current) setAccountsLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  useEffect(() => {
    if (!effectivePuuid || !isTauri()) return;
    let ignore = false;
    void invoke<TrackingSnapshot | null>('get_tracking_snapshot', { puuid: effectivePuuid })
      .then(
        (value) => {
          if (ignore) return;
          setStored(value);
          setReadError(previous => previous?.puuid === effectivePuuid ? null : previous);
        },
        (error) => { if (!ignore) setReadError({ puuid: effectivePuuid, message: String(error) }); },
      )
      .finally(() => { if (!ignore) setLoadedPuuid(effectivePuuid); });
    return () => { ignore = true; };
  }, [effectivePuuid, revision]);

  const syncLive = useCallback(async (puuid: string, force: boolean) => {
    if (!isTauri() || requests.current.has(puuid)) return;
    requests.current.add(puuid);
    setSyncingPuuid(puuid);
    try {
      await invoke<void>('sync_tracking_snapshot', { expectedPuuid: puuid, force });
      setSyncError(previous => previous?.puuid === puuid ? null : previous);
      await reload();
      setRevision(value => value + 1);
    } catch (error) {
      setSyncError({ puuid, message: String(error) });
    } finally {
      requests.current.delete(puuid);
      setSyncingPuuid(previous => previous === puuid ? null : previous);
    }
  }, [reload]);

  useEffect(() => {
    if (!livePuuid) return;
    const sync = () => { void syncLive(livePuuid, false); };
    sync();
    const timeout = window.setInterval(sync, SYNC_INTERVAL);
    return () => window.clearInterval(timeout);
  }, [livePuuid, syncLive]);

  const selectAccount = useCallback(async (puuid: string | null) => {
    if (puuid) localStorage.setItem(SELECTED_ACCOUNT, puuid);
    else localStorage.removeItem(SELECTED_ACCOUNT);
    setSelectedPuuid(puuid);
  }, []);

  const refresh = useCallback(async () => {
    if (livePuuid) await syncLive(livePuuid, true);
    else {
      await reload();
      setRevision(value => value + 1);
    }
  }, [livePuuid, reload, syncLive]);

  return {
    accounts, account, snapshot, selectedPuuid, selectAccount, isLive, refresh,
    syncing: syncingPuuid !== null && syncingPuuid === effectivePuuid,
    liveSyncing: syncingPuuid !== null && syncingPuuid === livePuuid,
    liveError: syncError?.puuid === livePuuid ? syncError?.message ?? null : null,
    loading: accountsLoading || Boolean(effectivePuuid && loadedPuuid !== effectivePuuid),
    error: (readError?.puuid === effectivePuuid ? readError?.message : undefined)
      ?? (syncError?.puuid === effectivePuuid ? syncError?.message : undefined)
      ?? accountsError,
  };
}

export const TrackingContext = createContext<ReturnType<typeof useTrackingState> | null>(null);

export function useTracking() {
  const tracking = useContext(TrackingContext);
  if (!tracking) throw new Error('Tracked accounts are unavailable.');
  return tracking;
}
