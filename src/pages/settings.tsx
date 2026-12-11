import { isTauri } from '@tauri-apps/api/core';
import { ArrowDownToLine, Check, Database, Radio, RefreshCw, Save, Webhook } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { AppUpdater } from '@/hooks/useUpdater';
import { testDiscordWebhook } from '@/lib/lcu-api';
import type { AppSettings } from '@/lib/types';

type SettingsProps = {
  settings: AppSettings;
  save: (next: AppSettings) => void;
  updater: AppUpdater;
};

function UpdateControls({ updater, channelChanged }: { updater: AppUpdater; channelChanged: boolean }) {
  const { status, version, check, install } = updater;
  const downloading = status.kind === 'downloading';
  const installing = status.kind === 'installing' || status.kind === 'restarting';
  const busy = status.kind === 'checking' || downloading || installing;
  const canCheck = status.kind !== 'unsupported' && !busy && !channelChanged;

  let message = '';
  if (channelChanged) {
    message = 'Save your settings to check the selected channel.';
  } else {
    switch (status.kind) {
      case 'unsupported': message = 'Updates are available in installed desktop releases.'; break;
      case 'idle': message = 'SuperLeague checks for updates automatically.'; break;
      case 'checking': message = 'Checking for updates…'; break;
      case 'current': message = 'You’re up to date on this channel.'; break;
      case 'available': message = `Version ${status.update.version} is available.`; break;
      case 'downloading': message = `Downloading version ${status.update.version}…`; break;
      case 'installing': message = `Verifying and installing version ${status.update.version}…`; break;
      case 'restarting': message = 'Restarting SuperLeague…'; break;
      case 'error': message = 'The update could not be completed. Check again to retry.'; break;
    }
  }

  return (
    <div className="space-y-3">
      {version && <p className="text-sm text-ink-dim">Installed version <strong className="ml-1 font-mono font-medium text-ink-bright">{version}</strong></p>}
      <div role="status" className="space-y-2">
        <p className={status.kind === 'error' && !channelChanged ? 'text-sm text-ruby' : 'text-sm text-ink-dim'}>
          {message}
        </p>
        {downloading && (
          <progress
            aria-label="Update download progress"
            className="h-2 w-full accent-accent"
            value={status.progress.total ? Math.min(status.progress.bytes, status.progress.total) : undefined}
            max={status.progress.total ?? undefined}
          />
        )}
      </div>
      {status.kind === 'error' && !channelChanged && (
        <details className="text-sm text-ink-dim">
          <summary className="cursor-pointer rounded-sm">Error details</summary>
          <p className="mt-2 break-words">{status.message}</p>
        </details>
      )}
      {status.kind === 'available' && !channelChanged && status.update.notes?.trim() && (
        <details className="text-sm text-ink-dim">
          <summary className="cursor-pointer rounded-sm">Release notes</summary>
          <div className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-dark p-3" tabIndex={0} aria-label="Release notes">
            {status.update.notes}
          </div>
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        {status.kind === 'available' && !channelChanged && (
          <button type="button" className="btn-primary min-h-9" onClick={install}>
            <ArrowDownToLine size={16} aria-hidden="true" />
            Install and restart
          </button>
        )}
        {status.kind !== 'unsupported' && (
          <button type="button" className="btn-ghost min-h-9" onClick={check} disabled={!canCheck}>
            <RefreshCw size={15} aria-hidden="true" className={status.kind === 'checking' ? 'animate-spin' : undefined} />
            Check for updates
          </button>
        )}
      </div>
    </div>
  );
}

export default function SettingsPage({ settings, save, updater }: SettingsProps) {
  const [draft, setDraft] = useState({
    autoConnect: settings.autoConnect,
    refreshInterval: String(settings.refreshInterval),
    releaseChannel: settings.releaseChannel,
    discordWebhookUrl: settings.discordWebhookUrl,
  });
  const [saveMessage, setSaveMessage] = useState('');
  const [webhookStatus, setWebhookStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle');

  const discordWebhookUrl = draft.discordWebhookUrl.trim();
  const refreshInterval = Number(draft.refreshInterval);
  const channelChanged = settings.releaseChannel !== draft.releaseChannel;
  const canSelectChannel = !['downloading', 'installing', 'restarting'].includes(updater.status.kind);
  const dirty = settings.autoConnect !== draft.autoConnect
    || settings.refreshInterval !== refreshInterval
    || settings.discordWebhookUrl !== discordWebhookUrl
    || channelChanged;

  function updateDraft<Key extends keyof typeof draft>(key: Key, value: (typeof draft)[Key]) {
    setDraft(previous => ({ ...previous, [key]: value }));
    setSaveMessage('');
  }

  const handleSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!dirty || (channelChanged && !canSelectChannel)) return;
    try {
      save({ ...settings, ...draft, refreshInterval, discordWebhookUrl });
      setSaveMessage('Settings saved.');
    } catch {
      setSaveMessage('SuperLeague couldn’t save your settings.');
    }
  };

  const handleWebhookTest = async () => {
    if (!discordWebhookUrl || webhookStatus === 'testing') return;
    setWebhookStatus('testing');
    const sent = await testDiscordWebhook(discordWebhookUrl);
    setWebhookStatus(sent ? 'success' : 'error');
  };

  return (
    <form className="pb-6" onSubmit={handleSave}>
      <div className="mb-4 flex min-h-9 flex-wrap items-center justify-end gap-x-3 gap-y-2">
        <p role="status" className="text-sm text-ink-dim">{saveMessage}</p>
        <button type="submit" className="btn-primary min-h-9" disabled={!dirty || (channelChanged && !canSelectChannel)}>
          {saveMessage === 'Settings saved.' ? <Check size={16} aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
          Save settings
        </button>
      </div>

      <div className="grid items-start gap-4 min-[1100px]:grid-cols-2">
        <section className="card min-w-0 space-y-4 p-5" aria-labelledby="updates-heading">
          <h2 id="updates-heading" className="subheading flex items-center gap-2">
            <ArrowDownToLine size={17} className="text-accent" aria-hidden="true" />
            App updates
          </h2>
          <div className="space-y-2">
            <label htmlFor="settings-channel" className="block text-sm font-medium text-ink">Release channel</label>
            <select
              id="settings-channel"
              className="input min-h-9 max-w-56"
              value={draft.releaseChannel}
              disabled={!canSelectChannel}
              aria-describedby="settings-channel-hint"
              onChange={(event) => updateDraft('releaseChannel', event.target.value === 'beta' ? 'beta' : 'stable')}
            >
              <option value="stable">Stable</option>
              <option value="beta">Beta</option>
            </select>
            <p className="text-sm text-ink-dim" id="settings-channel-hint">Beta includes early features and may be less reliable.</p>
          </div>
          <div className="border-t border-white/10 pt-4">
            <UpdateControls updater={updater} channelChanged={channelChanged} />
          </div>
        </section>

        <div className="grid min-w-0 gap-4">
          <section className="card space-y-4 p-5" aria-labelledby="connection-heading">
            <h2 id="connection-heading" className="subheading flex items-center gap-2">
              <Radio size={17} className="text-accent" aria-hidden="true" />
              League connection
            </h2>
            <div className="space-y-1">
              <label className="inline-flex min-h-8 cursor-pointer items-center gap-3 text-sm text-ink">
                <input
                  type="checkbox"
                  className="size-4 accent-accent"
                  checked={draft.autoConnect}
                  aria-describedby="settings-auto-connect-hint"
                  onChange={(event) => updateDraft('autoConnect', event.target.checked)}
                />
                Connect automatically
              </label>
              <p className="text-sm text-ink-dim" id="settings-auto-connect-hint">Detect League of Legends when it opens.</p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-4">
              <div>
                <label htmlFor="settings-refresh" className="block text-sm font-medium text-ink">Refresh interval</label>
                <p className="mt-1 text-sm text-ink-dim" id="settings-refresh-hint">Time between connection checks.</p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="settings-refresh"
                  type="number"
                  value={draft.refreshInterval}
                  onChange={(event) => updateDraft('refreshInterval', event.target.value)}
                  className="input min-h-9 w-20"
                  aria-describedby="settings-refresh-hint settings-refresh-unit"
                  min={2}
                  max={60}
                  step="any"
                  required
                />
                <span id="settings-refresh-unit" className="text-sm text-ink-dim">seconds</span>
              </div>
            </div>
          </section>

          <section className="card space-y-3 p-5" aria-labelledby="discord-heading">
            <h2 id="discord-heading" className="subheading flex items-center gap-2">
              <Webhook size={17} className="text-accent" aria-hidden="true" />
              Discord
            </h2>
            <p id="settings-discord-hint" className="text-sm text-ink-dim">Send a test message to the Discord channel connected to this webhook.</p>
            <label htmlFor="settings-webhook" className="block text-sm font-medium text-ink">Webhook URL</label>
            <input
              id="settings-webhook"
              type="password"
              value={draft.discordWebhookUrl}
              onChange={(event) => {
                updateDraft('discordWebhookUrl', event.target.value);
                setWebhookStatus('idle');
              }}
              autoComplete="off"
              spellCheck={false}
              aria-describedby="settings-discord-hint"
              placeholder="https://discord.com/api/webhooks/…"
              className="input min-h-9 font-mono"
              disabled={webhookStatus === 'testing'}
            />
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleWebhookTest}
                className="btn-ghost min-h-9"
                disabled={!isTauri() || !discordWebhookUrl || webhookStatus === 'testing'}
              >
                {webhookStatus === 'testing' && <RefreshCw size={15} aria-hidden="true" className="animate-spin" />}
                Send test message
              </button>
              <p role="status" className={`text-sm ${webhookStatus === 'error' ? 'text-ruby' : 'text-ink-dim'}`}>
                {webhookStatus === 'testing' && 'Sending…'}
                {webhookStatus === 'success' && 'Test message sent.'}
                {webhookStatus === 'error' && 'Sending failed. Check your webhook URL and connection.'}
              </p>
            </div>
          </section>
        </div>

        <section className="card space-y-3 p-5 min-[1100px]:col-span-2" aria-labelledby="data-heading">
          <h2 id="data-heading" className="subheading flex items-center gap-2">
            <Database size={17} className="text-accent" aria-hidden="true" />
            Data and privacy
          </h2>
          <p className="max-w-prose text-sm text-ink-dim">
            SuperLeague stores account progress on this device so you can view the last saved data while League is closed.
            Lobby challenge lookups can send visible Riot player identifiers to the SuperLeague service.
            Update checks contact GitHub, and webhook tests send a message to Discord.
          </p>
          <p className="max-w-prose border-t border-white/10 pt-3 text-sm text-ink-dim">
            SuperLeague is an independent companion app. Riot Games does not endorse it.
            SuperLeague represents its own views, separate from Riot Games and anyone involved in producing or managing its properties.
            Riot Games and its properties are trademarks or registered trademarks of Riot Games, Inc.
          </p>
        </section>
      </div>
    </form>
  );
}
