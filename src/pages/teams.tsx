import { useEffect, useMemo, useState } from 'react';
import { Copy, Check } from 'lucide-react';
import TrackingSection from '@/components/TrackingSection';
import { useTracking } from '@/hooks/useTracking';
import { normalizeChallenges } from '@/lib/challenge-progress';
import { useChampionCatalog } from '@/lib/champion-catalog';
import { getChampionIconUrl } from '@/lib/lcu-api';
import { trackingCount, trackingRecords } from '@/lib/tracking-records';

const M_COLOR: Record<number, string> = {
  1: '#5B5A56', 2: '#5B5A56', 3: '#5B5A56', 4: '#5B5A56',
  5: '#E84057', 6: '#9D48E0', 7: '#C89B3C', 8: '#C89B3C',
  9: '#C89B3C', 10: '#F4C874',
};

/* Region filters (source of truth provided by user) */
const REGION_CHAMPION_NAMES: Record<string, string[]> = {
  'Bandle City': ['Fizz', 'Gnar', 'Heimerdinger', 'Kled', 'Corki', 'Lulu', 'Poppy', 'Rumble', 'Teemo', 'Tristana', 'Veigar', 'Vex', 'Yuumi', 'Ziggs'],
  Bilgewater: ['Fizz', 'Gangplank', 'Graves', 'Illaoi', 'Miss Fortune', 'Nautilus', 'Pyke', 'Tahm Kench', 'Twisted Fate'],
  Noxus: ['Cassiopeia', 'Darius', 'Draven', 'Kled', 'LeBlanc', 'Katarina', 'Riven', 'Sion', 'Swain', 'Talon', 'Vladimir'],
  Ionia: ['Ahri', 'Akali', 'Irelia', 'Jhin', 'Karma', 'Kennen', 'Lee Sin', 'Lillia', 'Master Yi', 'Sett', 'Shen', 'Syndra', 'Varus', 'Wukong', 'Xayah', 'Yasuo', 'Yone', 'Zed'],
  Piltover: ['Caitlyn', 'Corki', 'Ezreal', 'Heimerdinger', 'Jayce', 'Orianna', 'Seraphine', 'Vi'],
  Zaun: ['Blitzcrank', 'Dr. Mundo', 'Ekko', 'Jinx', 'Singed', 'Twitch', 'Urgot', 'Viktor', 'Warwick', 'Zac', 'Zeri'],
  'Shadow Isles': ['Elise', 'Evelynn', 'Fiddlesticks', 'Hecarim', 'Kalista', 'Karthus', 'Maokai', 'Senna', 'Thresh', 'Viego', 'Yorick'],
  Shurima: ['Akshan', 'Amumu', 'Azir', 'Nasus', 'Rammus', 'Renekton', 'Sivir', 'Taliyah', 'Xerath'],
  Freljord: ['Anivia', 'Ashe', 'Braum', 'Lissandra', 'Olaf', 'Ornn', 'Sejuani', 'Trundle', 'Tryndamere', 'Udyr', 'Volibear'],
  Targon: ['Aphelios', 'Aurelion Sol', 'Diana', 'Leona', 'Pantheon', 'Soraka', 'Taric', 'Zoe'],
};

const GLOBETROTTER_REGIONS = Object.keys(REGION_CHAMPION_NAMES);

function normalizeChampionName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizeChallengeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/* Harmony filters (source of truth provided by user) */
const HARMONY_CHAMPION_NAMES: Record<string, string[]> = {
  'Nowhere to Hide': ['Akshan', 'Ashe', 'Aurelion Sol', 'Bard', 'Briar', 'Caitlyn', 'Draven', 'Ezreal', 'Galio', 'Gangplank', 'Jhin', 'Jinx', "Kai'Sa", 'Karthus', 'Kled', 'Lillia', 'Lux', 'Maokai', 'Mel', 'Nocturne', 'Pantheon', 'Ryze', 'Senna', 'Shen', 'Sion', 'Smolder', 'Soraka', 'Swain', 'Taliyah', 'Twisted Fate', 'Vex', 'Xerath', 'Yunara', 'Ziggs'],
  'It Has Ultimate In The Name': ['Amumu', 'Anivia', 'Annie', 'Aurelion Sol', 'Aurora', 'Azir', 'Bard', "Bel'Veth", 'Blitzcrank', 'Braum', 'Briar', 'Cassiopeia', 'Corki', 'Diana', 'Draven', 'Ekko', 'Evelynn', 'Ezreal', 'Fiddlesticks', 'Fizz', 'Galio', 'Gangplank', 'Gnar', 'Gragas', 'Graves', 'Hecarim', 'Heimerdinger', 'Hwei', 'Illaoi', 'Janna', 'Jarvan IV', 'Jinx', 'Karthus', 'Katarina', 'Kayle', 'Kennen', 'Leona', 'Lissandra', 'Lux', 'Malphite', 'Maokai', 'Mel', 'Milio', 'Miss Fortune', 'Morgana', 'Nami', 'Neeko', 'Nilah', 'Nunu & Willump', 'Orianna', 'Ornn', 'Pantheon', 'Qiyana', 'Rakan', 'Rammus', 'Rell', 'Renata Glasc', 'Riven', 'Rumble', 'Samira', 'Sejuani', 'Senna', 'Seraphine', 'Sett', 'Skarner', 'Smolder', 'Sona', 'Swain', 'Talon', 'Twitch', "Vel'Koz", 'Viktor', 'Vladimir', 'Volibear', 'Xayah', 'Xin Zhao', 'Yone', 'Yuumi', 'Zac', 'Zeri', 'Ziggs', 'Zyra'],
  'We Protec': ['Alistar', 'Annie', 'Bard', 'Briar', 'Fiora', 'Galio', 'Hwei', 'Ivern', 'Janna', "K'Sante", 'Karma', 'Kayle', 'Kindred', 'Lee Sin', 'Lulu', 'Lux', 'Milio', 'Morgana', 'Naafiri', 'Nami', 'Nidalee', 'Nilah', 'Orianna', 'Rakan', 'Renata Glasc', 'Senna', 'Seraphine', 'Shen', 'Skarner', 'Sona', 'Soraka', 'Tahm Kench', 'Taric', 'Thresh', 'Yuumi', 'Zilean'],
  "They Just... Don't... DIE!": ['Akshan', 'Alistar', 'Anivia', 'Bard', "Bel'Veth", 'Braum', 'Ekko', 'Elise', 'Evelynn', 'Fiora', 'Fizz', 'Gwen', 'Jax', "K'Sante", 'Kalista', 'Karthus', 'Kayle', 'Kayn', 'Kindred', 'Kled', "Kog'Maw", 'Lissandra', 'Malzahar', 'Maokai', 'Master Yi', 'Mel', 'Olaf', 'Pantheon', 'Renata Glasc', 'Sion', 'Tahm Kench', 'Taric', 'Tryndamere', 'Vladimir', 'Xin Zhao', 'Yuumi', 'Zac', 'Zed', 'Zilean'],
  "Where'd They Go?": ['Akali', 'Akshan', 'Evelynn', "Kai'Sa", "Kha'Zix", 'LeBlanc', 'Neeko', 'Nocturne', 'Pyke', 'Qiyana', 'Rengar', 'Senna', 'Shaco', 'Talon', 'Teemo', 'Twitch', 'Vayne', 'Viego', 'Wukong'],
  "We're Good Over Here": ['Akshan', 'Ashe', 'Aurora', 'Azir', 'Caitlyn', "Cho'Gath", 'Corki', 'Dr. Mundo', 'Ezreal', 'Gangplank', 'Hwei', 'Jayce', 'Jhin', 'Jinx', "Kai'Sa", 'Karma', 'Kled', "Kog'Maw", 'Lux', 'Maokai', 'Mel', 'Milio', 'Nidalee', 'Pantheon', 'Senna', 'Seraphine', 'Shyvana', 'Sivir', 'Smolder', 'Taliyah', 'Twisted Fate', 'Varus', "Vel'Koz", 'Vex', 'Viktor', 'Xayah', 'Xerath', 'Yuumi', 'Zeri', 'Ziggs', 'Zoe'],
  'Summoners on the Rift': ['Annie', 'Azir', "Bel'Veth", 'Elise', 'Fiddlesticks', 'Heimerdinger', 'Illaoi', 'Ivern', 'Kalista', 'Kindred', 'Lissandra', 'Malzahar', 'Maokai', 'Naafiri', 'Neeko', 'Orianna', 'Shaco', 'Yorick', 'Yunara', 'Zed', 'Zyra'],
  'Get Over Here': ['Alistar', 'Azir', 'Blitzcrank', 'Darius', 'Gnar', 'Gragas', 'Hecarim', 'Janna', 'Jayce', "K'Sante", 'Kled', 'Lee Sin', 'Maokai', 'Mordekaiser', 'Nautilus', 'Nilah', 'Orianna', 'Poppy', 'Pyke', 'Rell', 'Sett', 'Singed', 'Skarner', 'Swain', 'Tahm Kench', 'Taliyah', 'Thresh', 'Tristana', 'Urgot', 'Vayne', 'Xin Zhao', 'Yone', 'Zac', 'Ziggs'],
  "It's a Trap!": ['Caitlyn', 'Gangplank', 'Jhin', 'Jinx', 'Maokai', 'Nidalee', 'Shaco', 'Ziggs', 'Zyra'],
  "I'm Helping": ['Anivia', 'Aurora', 'Azir', 'Irelia', 'Ivern', 'Jarvan IV', 'Ornn', 'Taliyah', 'Trundle', 'Veigar', 'Yorick'],
  'Hold That Pose': ['Aatrox', 'Alistar', 'Amumu', 'Anivia', 'Bard', 'Blitzcrank', 'Braum', 'Briar', 'Camille', 'Galio', 'Gnar', 'Gragas', 'Hecarim', 'Ivern', 'Janna', 'Jarvan IV', "K'Sante", 'Kled', 'LeBlanc', 'Leona', 'Lissandra', 'Lulu', 'Maokai', 'Morgana', 'Nami', 'Nautilus', 'Neeko', 'Nunu & Willump', 'Ornn', 'Poppy', 'Pyke', 'Qiyana', 'Rakan', 'Rammus', 'Rell', 'Renata Glasc', 'Riven', 'Sejuani', 'Seraphine', 'Sett', 'Shaco', 'Singed', 'Sion', 'Skarner', 'Tahm Kench', 'Thresh', 'Urgot', 'Vi', 'Warwick', 'Xin Zhao', 'Yasuo', 'Yone', 'Zac', 'Zyra'],
  "Variety's Overrated Assassin": ['Ahri', 'Akali', 'Akshan', 'Ambessa', 'Aurora', 'Briar', 'Camille', 'Diana', 'Ekko', 'Elise', 'Evelynn', 'Fiora', 'Fizz', 'Irelia', 'Kassadin', 'Katarina', 'Kayn', "Kha'Zix", 'LeBlanc', 'Lee Sin', 'Lucian', 'Master Yi', 'Naafiri', 'Nidalee', 'Nilah', 'Nocturne', 'Pantheon', 'Pyke', 'Qiyana', 'Quinn', 'Rengar', 'Riven', 'Samira', 'Shaco', 'Sylas', 'Talon', 'Tristana', 'Tryndamere', 'Twitch', 'Vayne', 'Vi', 'Viego', 'Yasuo', 'Yone', 'Zaahen', 'Zed'],
  "Variety's Overrated Fighter": ['Aatrox', 'Ambessa', "Bel'Veth", 'Briar', 'Camille', 'Darius', 'Diana', 'Dr. Mundo', 'Fiora', 'Fizz', 'Gangplank', 'Garen', 'Gnar', 'Gragas', 'Gwen', 'Hecarim', 'Illaoi', 'Irelia', 'Jarvan IV', 'Jax', 'Jayce', 'Kayn', 'Kled', "K'Sante", 'Lee Sin', 'Lillia', 'Master Yi', 'Mordekaiser', 'Naafiri', 'Nasus', 'Nilah', 'Nocturne', 'Olaf', 'Pantheon', 'Poppy', "Rek'Sai", 'Renekton', 'Rengar', 'Riven', 'Rumble', 'Sett', 'Shyvana', 'Sion', 'Skarner', 'Trundle', 'Tryndamere', 'Udyr', 'Urgot', 'Vi', 'Viego', 'Vladimir', 'Volibear', 'Warwick', 'Wukong', 'Xin Zhao', 'Yasuo', 'Yone', 'Yorick', 'Zaahen', 'Zac'],
  "Variety's Overrated Mage": ['Ahri', 'Anivia', 'Annie', 'Aurelion Sol', 'Aurora', 'Azir', 'Bard', 'Brand', 'Cassiopeia', "Cho'Gath", 'Corki', 'Ekko', 'Elise', 'Evelynn', 'Ezreal', 'Fiddlesticks', 'Galio', 'Gragas', 'Heimerdinger', 'Hwei', 'Ivern', 'Janna', 'Jhin', "Kai'Sa", 'Karma', 'Karthus', 'Kassadin', 'Katarina', 'Kayle', 'Kennen', "Kog'Maw", 'LeBlanc', 'Lillia', 'Lissandra', 'Lulu', 'Lux', 'Malphite', 'Malzahar', 'Mel', 'Milio', 'Miss Fortune', 'Mordekaiser', 'Morgana', 'Nami', 'Neeko', 'Nidalee', 'Nunu & Willump', 'Orianna', 'Renata Glasc', 'Rumble', 'Ryze', 'Seraphine', 'Shyvana', 'Singed', 'Smolder', 'Sona', 'Soraka', 'Swain', 'Sylas', 'Syndra', 'Taliyah', 'Teemo', 'Twisted Fate', 'Varus', 'Veigar', "Vel'Koz", 'Vex', 'Viktor', 'Vladimir', 'Xerath', 'Yuumi', 'Ziggs', 'Zilean', 'Zoe', 'Zyra'],
  "Variety's Overrated Marksman": ['Akshan', 'Aphelios', 'Ashe', 'Azir', 'Caitlyn', 'Corki', 'Draven', 'Ezreal', 'Graves', 'Jayce', 'Jhin', 'Jinx', "Kai'Sa", 'Kalista', 'Kayle', 'Kindred', "Kog'Maw", 'Lucian', 'Miss Fortune', 'Quinn', 'Samira', 'Senna', 'Sivir', 'Smolder', 'Teemo', 'Tristana', 'Twisted Fate', 'Twitch', 'Varus', 'Vayne', 'Xayah', 'Yunara', 'Zeri'],
  "Variety's Overrated Support": ['Alistar', 'Amumu', 'Annie', 'Ashe', 'Bard', 'Blitzcrank', 'Brand', 'Braum', 'Fiddlesticks', 'Heimerdinger', 'Hwei', 'Ivern', 'Janna', 'Karma', 'Leona', 'Lulu', 'Lux', 'Maokai', 'Mel', 'Milio', 'Morgana', 'Nami', 'Nautilus', 'Neeko', 'Orianna', 'Pyke', 'Rakan', 'Rell', 'Renata Glasc', 'Senna', 'Seraphine', 'Sona', 'Soraka', 'Swain', 'Tahm Kench', 'Taliyah', 'Taric', 'Thresh', "Vel'Koz", 'Xerath', 'Yuumi', 'Zilean', 'Zyra'],
  "Variety's Overrated Tank": ['Alistar', 'Amumu', 'Blitzcrank', 'Braum', "Cho'Gath", 'Darius', 'Dr. Mundo', 'Galio', 'Garen', 'Gnar', 'Hecarim', 'Illaoi', 'Jarvan IV', "K'Sante", 'Leona', 'Malphite', 'Maokai', 'Nasus', 'Nautilus', 'Nunu & Willump', 'Olaf', 'Ornn', 'Poppy', 'Rammus', "Rek'Sai", 'Rell', 'Renekton', 'Sejuani', 'Sett', 'Shen', 'Singed', 'Sion', 'Skarner', 'Tahm Kench', 'Taric', 'Thresh', 'Trundle', 'Udyr', 'Urgot', 'Volibear', 'Warwick', 'Wukong', 'Xin Zhao', 'Yorick', 'Zac'],
};

const HARMONY_CHALLENGES = Object.keys(HARMONY_CHAMPION_NAMES);

const TIER_C: Record<string, string> = {
  IRON: '#6B6B6B', BRONZE: '#CD7F32', SILVER: '#C0C8D4', GOLD: '#C89B3C',
  PLATINUM: '#4E9996', EMERALD: '#10D48A', DIAMOND: '#576BCE', MASTER: '#9D48E0',
  GRANDMASTER: '#E84057', CHALLENGER: '#F4C874',
};

export default function Teams() {
  const { snapshot } = useTracking();
  const catalog = useChampionCatalog();
  const [selectedRegion, setSelectedRegion] = useState<string | null>(null);
  const [selectedHarmony, setSelectedHarmony] = useState<Set<string>>(new Set());
  const [copyStatus, setCopyStatus] = useState('');
  const championNames = useMemo(() => new Map(catalog.map(champion => [champion.id, champion.name])), [catalog]);
  const masteries = useMemo(() => trackingRecords(snapshot?.masteries).flatMap(row => {
    const championId = trackingCount(row.championId);
    if (!championId || !Number.isSafeInteger(championId)) return [];
    return [{ championId, level: trackingCount(row.championLevel), points: trackingCount(row.championPoints) }];
  }).sort((a, b) => (b.points ?? 0) - (a.points ?? 0)), [snapshot?.masteries]);

  const challengeTokens = useMemo(() => new Map(normalizeChallenges(snapshot?.challenges).map(token =>
    [normalizeChallengeName(token.name), token.level],
  )), [snapshot?.challenges]);

  const filteredChampions = useMemo(() => {
    const groups = [...selectedHarmony].map(name => HARMONY_CHAMPION_NAMES[name]);
    if (selectedRegion) groups.unshift(REGION_CHAMPION_NAMES[selectedRegion]);
    if (!groups.length) return new Set(masteries.map(row => row.championId));
    const eligible = groups.map(group => new Set(group.map(normalizeChampionName)));
    return new Set(masteries.flatMap(({ championId }) => {
      const name = championNames.get(championId);
      if (!name) return [];
      const key = normalizeChampionName(name);
      return eligible.every(group => group.has(key)) ? [championId] : [];
    }));
  }, [championNames, masteries, selectedRegion, selectedHarmony]);

  useEffect(() => {
    if (!copyStatus) return;
    const timeout = window.setTimeout(() => setCopyStatus(''), 2000);
    return () => window.clearTimeout(timeout);
  }, [copyStatus]);

  const getChampionName = (id: number) => championNames.get(id) ?? `Champion #${id}`;

  const toggleHarmony = (name: string) => {
    const next = new Set(selectedHarmony);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    setSelectedHarmony(next);
  };

  const selectRegion = (name: string) => {
    if (selectedRegion === name) {
      setSelectedRegion(null); // Deselect if clicking same region
    } else {
      setSelectedRegion(name); // Switch to new region
    }
  };

  const handleCopy = async () => {
    const names = masteries
      .filter(m => filteredChampions.has(m.championId))
      .map(m => getChampionName(m.championId))
      .join(', ');
    try {
      await navigator.clipboard.writeText(names);
      setCopyStatus('Copied!');
    } catch {
      setCopyStatus('Clipboard unavailable');
    }
  };

  const displayedMasteries = useMemo(() => {
    // Keep original mastery order, but surface filtered picks first for faster scanning.
    if (!selectedRegion && selectedHarmony.size === 0) return masteries;
    return [...masteries].sort((a, b) => {
      const aLit = filteredChampions.has(a.championId) ? 1 : 0;
      const bLit = filteredChampions.has(b.championId) ? 1 : 0;
      return bLit - aLit;
    });
  }, [masteries, filteredChampions, selectedRegion, selectedHarmony]);

  return (
    <TrackingSection resource="masteries">
      <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_clamp(225px,28%,310px)]">
        {/* Left: Champion grid */}
        <div className="card min-w-0 p-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="subheading">Champion pool</h2>
            <span className="text-xs text-ink-muted tabular-nums">{filteredChampions.size} eligible</span>
          </div>

          {/* Champion icon grid */}
          <div>
            {displayedMasteries.length === 0 ? (
              <p className="py-4 text-sm text-ink-muted">No recorded mastery for this account.</p>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(2.5rem,1fr))] gap-2.5">
                {displayedMasteries.map(m => {
                  const lvl = m.level ?? 0;
                  const isLit = filteredChampions.has(m.championId);
                  const color = M_COLOR[Math.min(lvl, 10)] ?? '#5B5A56';
                
                  return (
                    <div key={m.championId} className="relative group">
                      <img
                        src={getChampionIconUrl(m.championId)}
                        alt={getChampionName(m.championId)}
                        title={getChampionName(m.championId)}
                        loading="lazy"
                        decoding="async"
                        className={`w-full aspect-square rounded object-cover border transition-colors ${
                          isLit
                            ? 'border-accent/40'
                            : 'border-line opacity-60 grayscale'
                        }`}
                        onError={(e) => { (e.target as HTMLImageElement).style.opacity = '0.3'; }}
                      />
                      {lvl > 0 && (
                        <span
                          className="absolute -bottom-0.5 -right-0.5 min-w-4 h-4 px-0.5 rounded text-[9px] font-bold flex items-center justify-center"
                          style={{
                            background: isLit ? color : '#1C2438',
                            color: isLit ? (lvl >= 5 ? '#0D1221' : '#fff') : '#5B5A56',
                            border: `1px solid ${isLit ? color : '#2A3548'}40`
                          }}
                        >
                          {lvl}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Copy button */}
          <div className="mt-3">
            <button type="button" onClick={() => void handleCopy()} disabled={filteredChampions.size === 0} className="btn-ghost w-full text-sm justify-center">
              {copyStatus === 'Copied!' ? <Check size={13} className="text-emerald" /> : <Copy size={13} />}
              Copy champion names
            </button>
            <span role="status" className="mt-1 block text-xs text-ink-muted">{copyStatus}</span>
          </div>
        </div>

        {/* Right: Filters */}
        <div className="min-w-0 space-y-4 max-sm:row-start-1">
          {/* Globetrotter (single selection) */}
          <div className="card p-4">
            <h3 className="subheading mb-1">Globetrotter regions</h3>
            <p className="text-xs text-ink-muted mb-3">Select one region</p>
            <div className="grid grid-cols-2 gap-1.5">
              {GLOBETROTTER_REGIONS.map((name) => {
                const tier = challengeTokens.get(normalizeChallengeName(name)) ?? 'NONE';
                const color = TIER_C[tier] ?? '#5B5A56';
                const isSelected = selectedRegion === name;
              
                return (
                  <button
                    key={name}
                    onClick={() => selectRegion(name)}
                    aria-pressed={isSelected}
                    className={`px-2 py-1.5 rounded text-xs font-medium border transition-colors ${
                      isSelected
                        ? 'bg-accent/10 border-accent/30 text-accent'
                        : 'bg-dark border-line text-ink-muted hover:bg-raised'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <div
                        className="w-2 h-2 rounded-full flex-shrink-0"
                        style={{ background: isSelected ? color : '#5B5A56' }}
                      />
                      <span className="min-w-0 break-words text-left">{name}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Harmony (multiple selection) */}
          <div className="card p-4">
            <h3 className="subheading mb-1">Harmony challenges</h3>
            <p className="text-xs text-ink-muted mb-3">Select any combination</p>
            <div className="space-y-1.5">
              {HARMONY_CHALLENGES.map((name) => {
                const tier = challengeTokens.get(normalizeChallengeName(name)) ?? 'NONE';
                const color = TIER_C[tier] ?? '#5B5A56';
                const isSelected = selectedHarmony.has(name);
              
                return (
                  <button
                    key={name}
                    onClick={() => toggleHarmony(name)}
                    aria-pressed={isSelected}
                    className={`w-full px-2 py-1.5 rounded text-xs font-medium border transition-colors text-left ${
                      isSelected
                        ? 'bg-accent/10 border-accent/30 text-accent'
                        : 'bg-dark border-line text-ink-muted hover:bg-raised'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <div
                        className="w-2 h-2 rounded-full flex-shrink-0"
                        style={{ background: isSelected ? color : '#5B5A56' }}
                      />
                      <span className="min-w-0 flex-1 break-words">{name}</span>
                      {isSelected && <Check size={10} className="flex-shrink-0" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </TrackingSection>
  );
}
