import { useState } from 'react';
import { Camera, Edit3, Save, Trophy } from 'lucide-react';
import { setStatus, setProfileIcon, setRankedDisplay, getProfileIconUrl } from '@/lib/lcu-api';

const QUEUES = ['RANKED_SOLO_5x5', 'RANKED_FLEX_SR'];
const QUEUE_LABELS: Record<string, string> = {
  RANKED_SOLO_5x5: 'Solo/Duo Queue',
  RANKED_FLEX_SR: 'Flex Queue',
};

const STATUS_PRESETS = [
  '🎮 Grinding ranked',
  '🏆 Chasing Challenger',
  '🔥 On a hot streak',
  '🛡️ Tanking for the team',
  '🌙 Late night sessions',
];

export default function Profile() {
  const [status, setStatusText] = useState('');
  const [iconId, setIconId] = useState('1');
  const [displayedQueue, setDisplayedQueue] = useState(QUEUES[0]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [editIcon, setEditIcon] = useState(false);

  const handleSave = async () => {
    const trimmedStatus = status.trim();
    const numericIconId = parseInt(iconId.trim(), 10);
    if (isNaN(numericIconId) || numericIconId < 1) return;

    setSaving(true);
    await Promise.all([
      setStatus(trimmedStatus),
      setProfileIcon(numericIconId),
      setRankedDisplay(displayedQueue.trim()),
    ]);
    setSaving(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const parsedIconId = parseInt(iconId.trim(), 10) || 1;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-end">
        <button onClick={handleSave} disabled={saving} className="btn-primary">
          <Save size={14} />
          {saving ? 'Saving…' : saved ? '✓ Saved!' : 'Save Changes'}
        </button>
      </div>

      <div className="page-grid items-start">
        {/* Profile Icon */}
        <div className="card p-4 space-y-4">
          <h2 className="subheading flex items-center gap-2">
            <Camera size={15} className="text-accent" /> Profile icon
          </h2>
          <div className="flex items-center gap-4">
            <div className="relative flex-shrink-0">
              <img
                src={getProfileIconUrl(parsedIconId)}
                alt="Profile Icon"
                className="w-12 h-12 rounded-lg border border-gold/30 object-cover"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = getProfileIconUrl(29);
                }}
              />
              <button
                onClick={() => setEditIcon(!editIcon)}
                aria-label="Choose a profile icon"
                aria-expanded={editIcon}
                className="absolute -bottom-1 -right-1 bg-accent text-void w-6 h-6 rounded-full flex items-center justify-center"
              >
                <Edit3 size={10} />
              </button>
            </div>
            <div className="flex-1 min-w-0">
              <label htmlFor="profile-icon-id" className="block text-xs text-ink-muted mb-1.5">Icon ID</label>
              <input
                id="profile-icon-id"
                type="text"
                inputMode="numeric"
                value={iconId}
                onChange={(e) => setIconId(e.target.value.replace(/\s/g, ''))}
                className="input w-24 text-sm"
                placeholder="1"
              />
            </div>
          </div>

          {editIcon && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(2rem,1fr))] gap-1.5 max-h-40 overflow-y-auto px-0.5 pt-3 border-t border-line">
              {Array.from({ length: 32 }, (_, i) => i + 1).map((id) => (
                <button
                  key={id}
                  onClick={() => { setIconId(String(id)); setEditIcon(false); }}
                  aria-pressed={parsedIconId === id}
                  className={`rounded-lg border-2 transition-colors overflow-hidden ${
                    parsedIconId === id ? 'border-accent' : 'border-line hover:border-accent/40'
                  }`}
                >
                  <img
                    src={getProfileIconUrl(id)}
                    alt={`Icon ${id}`}
                    className="w-full aspect-square object-cover"
                    onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Status */}
        <div className="card p-4 space-y-3">
          <h2 className="subheading flex items-center gap-2">
            <Edit3 size={15} className="text-accent" /> Custom status
          </h2>
          <textarea
            aria-label="Custom status"
            value={status}
            onChange={(e) => setStatusText(e.target.value)}
            placeholder="Set a custom status message…"
            className="textarea text-sm"
            rows={3}
            maxLength={200}
          />
          <p className="text-xs text-ink-muted text-right tabular-nums">{status.trim().length}/200</p>
          <div className="space-y-1.5">
            <p className="text-xs text-ink-muted">Presets</p>
            <div className="flex flex-wrap gap-1.5">
              {STATUS_PRESETS.map((preset) => (
                <button
                  key={preset}
                  onClick={() => setStatusText(preset)}
                  className="text-xs px-2 py-1.5 rounded bg-dark border border-line text-ink-dim hover:bg-raised hover:text-ink transition-colors"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Displayed Rank */}
        <div className="card p-4 space-y-3">
          <h2 className="subheading flex items-center gap-2">
            <Trophy size={14} className="text-gold" /> Displayed Rank
          </h2>
          <p className="text-xs text-ink-ghost">Choose which ranked queue to display</p>
          <div className="space-y-2">
            {QUEUES.map((queue) => (
              <label key={queue} className="flex min-h-8 items-center gap-3 cursor-pointer">
                <input type="radio" name="displayed-rank" value={queue} checked={displayedQueue === queue}
                  onChange={() => setDisplayedQueue(queue)} className="w-4 h-4 accent-accent" />
                <span className="text-sm text-ink">{QUEUE_LABELS[queue]}</span>
              </label>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
