import { Activity, Bug, ChartNoAxesCombined, CircleUserRound, Flag, FlaskConical, Gem, Layers3, LayoutGrid, Settings, Shield, Shuffle, Swords, Trophy, Users, type LucideIcon } from 'lucide-react';
import { lazy, type ComponentType } from 'react';

type Page = {
  label: string;
  icon: LucideIcon;
  group: 'Play' | 'Progress' | 'Account';
  component?: ComponentType;
  requiresAccount?: boolean;
};

export const pages = {
  dashboard: { label: 'Overview', icon: LayoutGrid, group: 'Play', component: lazy(() => import('@/pages/dashboard')) },
  matches: { label: 'Match Activity', icon: Activity, group: 'Play', component: lazy(() => import('@/pages/matches')) },
  lobby: { label: 'Live Lobby', icon: Users, group: 'Play', component: lazy(() => import('@/pages/lobby')), requiresAccount: true },
  builds: { label: 'Builds', icon: FlaskConical, group: 'Play', component: lazy(() => import('@/pages/builds')), requiresAccount: true },
  randomizer: { label: 'Randomizer', icon: Shuffle, group: 'Play', component: lazy(() => import('@/pages/randomizer')) },
  teams: { label: 'Region Builder', icon: Flag, group: 'Play', component: lazy(() => import('@/pages/teams')) },
  mastery: { label: 'Mastery', icon: ChartNoAxesCombined, group: 'Progress', component: lazy(() => import('@/pages/mastery')) },
  challenges: { label: 'Challenges', icon: Trophy, group: 'Progress', component: lazy(() => import('@/pages/challenges')) },
  champion: { label: 'Champions', icon: Swords, group: 'Progress', component: lazy(() => import('@/pages/champion')) },
  eternals: { label: 'Eternals', icon: Gem, group: 'Progress', component: lazy(() => import('@/pages/eternals')) },
  skins: { label: 'Skins', icon: Layers3, group: 'Progress', component: lazy(() => import('@/pages/skins')) },
  profile: { label: 'Profile', icon: CircleUserRound, group: 'Account', component: lazy(() => import('@/pages/profile')), requiresAccount: true },
  accounts: { label: 'Accounts', icon: Shield, group: 'Account', component: lazy(() => import('@/pages/accounts')) },
  settings: { label: 'Settings', icon: Settings, group: 'Account' },
  debug: { label: 'Diagnostics', icon: Bug, group: 'Account', component: import.meta.env.DEV ? lazy(() => import('@/pages/debug')) : undefined },
} satisfies Record<string, Page>;

export type PageKey = keyof typeof pages;
export const groups = ['Play', 'Progress', 'Account'] as const;
export const navigation = (Object.entries(pages) as [PageKey, Page][])
  .filter(([key]) => key !== 'debug' || import.meta.env.DEV);

export function getPage(): PageKey {
  const key = window.location.hash.slice(1);
  return navigation.find(([page]) => page === key)?.[0] ?? 'dashboard';
}
