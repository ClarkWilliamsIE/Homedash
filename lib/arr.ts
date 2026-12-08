// lib/arr.ts
// Shared plumbing for Sonarr (TV) and Radarr (films). Home Assistant talks to them with
// rest_command services (sonarr_get / sonarr_post / radarr_get / radarr_post, set up in
// configuration.yaml, see the README), so their API keys stay in Home Assistant and never
// reach the browser. Works inside Home Assistant and over Tailscale alike.

import { hassStore } from './hass';

export type ArrApp = 'sonarr' | 'radarr';

const NAMES: Record<ArrApp, string> = { sonarr: 'Sonarr', radarr: 'Radarr' };

/** Thrown when the rest_command services haven't been added to Home Assistant yet. */
export class ArrNotSetUp extends Error {
  constructor(public app: ArrApp) { super(`${NAMES[app]} isn't connected to Home Assistant yet.`); }
}

const errorText = (app: ArrApp, content: any, status: number) => {
  if (Array.isArray(content) && content[0]?.errorMessage) return content.map((c: any) => c.errorMessage).join(' ');
  if (content?.message) return content.message;
  if (status === 401) return `${NAMES[app]} refused the API key. Check ${app}_api_key in secrets.yaml.`;
  return `${NAMES[app]} said ${status}`;
};

async function call(app: ArrApp, method: 'get' | 'post', data: Record<string, any>, timeoutMs?: number) {
  const hass = hassStore.get();
  if (!hass) throw new Error('This needs Home Assistant. Connect to home and try again.');
  let r: any;
  try {
    const msg: Record<string, any> = { type: 'call_service', domain: 'rest_command', service: `${app}_${method}`, service_data: data, return_response: true };
    // Over Tailscale Homedash waits 30 s for an answer by default; searches can take longer.
    if (hass.remote && timeoutMs) msg.__timeout = timeoutMs;
    r = await hass.callWS(msg);
  } catch (e: any) {
    const m = `${e?.code || ''} ${e?.message || e}`;
    if (/not.?found|unknown (service|action)/i.test(m)) throw new ArrNotSetUp(app);
    if (/timeout|cannot connect|client ?error/i.test(m)) throw new Error(`Home Assistant couldn't reach ${NAMES[app]}. Is the add-on running?`);
    throw new Error(e?.message || `Couldn't reach ${NAMES[app]}`);
  }
  const res = r?.response || {};
  let content = res.content;
  if (typeof content === 'string') { try { content = JSON.parse(content); } catch { /* leave as text */ } }
  const status = Number(res.status || 0);
  if (status >= 400) throw new Error(errorText(app, content, status));
  return content;
}

export const arrGet = (app: ArrApp, path: string, timeoutMs?: number) => call(app, 'get', { path }, timeoutMs);
export const arrPost = (app: ArrApp, path: string, body: any) => call(app, 'post', { path, body });

/** A poster address from a Sonarr/Radarr lookup record. */
export const posterOf = (s: any): string | undefined =>
  s.remotePoster || (s.images || []).find((i: any) => i.coverType === 'poster')?.remoteUrl || undefined;

/** The quality profile to use: `prefer` (by name) if it exists, else the one the family already
 *  picks most, else the app's first one. */
export async function pickProfile(app: ArrApp, library: any[], prefer?: string) {
  const profiles = await arrGet(app, 'qualityprofile');
  if (!profiles?.length) throw new Error(`${NAMES[app]} has no quality profiles.`);
  const named = prefer && profiles.find((p: any) => p.name.toLowerCase() === prefer.toLowerCase());
  if (named) return named.id;
  const counts = new Map<number, number>();
  (library || []).forEach((s: any) => counts.set(s.qualityProfileId, (counts.get(s.qualityProfileId) || 0) + 1));
  const used = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return profiles.some((p: any) => p.id === used) ? used : profiles[0].id;
}

export async function rootFolder(app: ArrApp) {
  const folders = await arrGet(app, 'rootfolder');
  if (!folders?.length) throw new Error(`${NAMES[app]} has no folder set up yet.`);
  return folders[0].path as string;
}

// --- Choosing a download -------------------------------------------------------------------
// Sonarr and Radarr can search every indexer and list what they find ("interactive search"), so
// the family can pick a release themselves instead of letting the app choose.

/** One download that could be grabbed, in plain terms. */
export interface Release {
  guid: string;
  indexerId: number;
  title: string;
  sizeGB: number;
  quality: string;
  /** Languages in the release, e.g. ['English'] or ['Portuguese', 'English'] */
  languages: string[];
  /** Has a soundtrack in a language other than English (alone or alongside English) */
  otherLanguage: boolean;
  noEnglish: boolean;
  seeders?: number;
  indexer: string;
  ageDays: number;
  score: number;
  /** Fits the family's settings (Sonarr/Radarr would pick it themselves) */
  ok: boolean;
  /** Why it doesn't fit, in plain words */
  problems: string[];
  /** TV only: a whole-season pack, or which episodes */
  fullSeason?: boolean;
  episodes?: string;
}

const plainReason = (text: string, quality: string): string => {
  if (/not wanted in profile/i.test(text)) return `${quality} isn't one of your qualities`;
  if (/seeders/i.test(text)) return 'Not enough people sharing it';
  if (/Not English/i.test(text) || (/custom format/i.test(text) && /-1\d{4}|minimum/i.test(text))) return 'Not in English';
  if (/maximum size|too large|larger than/i.test(text)) return 'Bigger than your size limit';
  if (/smaller than|minimum size/i.test(text)) return 'Suspiciously small';
  if (/existing file|already|upgrade|cutoff/i.test(text)) return 'You already have a copy';
  if (/blocklist/i.test(text)) return 'Blocked before (it failed)';
  if (/not yet|release date|available/i.test(text)) return 'Not out yet';
  return text;
};

const NOT_FOREIGN = ['English', 'Unknown', 'Original'];

export function toRelease(x: any): Release {
  const quality = x.quality?.quality?.name || 'Unknown quality';
  const languages: string[] = (x.languages || []).map((l: any) => l.name).filter((n: string) => n && n !== 'Unknown');
  const formats: string[] = (x.customFormats || []).map((c: any) => c.name);
  const reasons: string[] = (x.rejections || []).map((r: any) => (typeof r === 'string' ? r : r?.reason || r?.message || ''));
  const problems = [...new Set(reasons.filter(Boolean).map(r => plainReason(r, quality)))];
  const nums: number[] = x.episodeNumbers || [];
  return {
    guid: x.guid,
    indexerId: x.indexerId,
    title: x.title,
    sizeGB: Number(x.size || 0) / 1e9,
    quality,
    languages: languages.length ? languages : ['English'],
    otherLanguage: languages.some(l => !NOT_FOREIGN.includes(l)) || formats.includes('Dual / multi-language'),
    noEnglish: formats.includes('Not English'),
    seeders: x.protocol === 'torrent' ? Number(x.seeders || 0) : undefined,
    indexer: String(x.indexer || '').replace(/\s*\(Prowlarr\)$/, ''),
    ageDays: Number(x.age || 0),
    score: Number(x.customFormatScore || 0),
    ok: !x.rejected,
    problems,
    fullSeason: x.fullSeason,
    episodes: x.fullSeason ? 'Whole season' : nums.length ? `Episode${nums.length > 1 ? 's' : ''} ${nums.join(', ')}` : undefined,
  };
}

/** Best first: ones that fit your settings, then English-only, more people sharing, newer. */
export function sortReleases(list: Release[]): Release[] {
  return [...list].sort((a, b) =>
    Number(b.ok) - Number(a.ok)
    || Number(a.noEnglish) - Number(b.noEnglish)
    || Number(a.otherLanguage) - Number(b.otherLanguage)
    || b.score - a.score
    || (b.seeders ?? 0) - (a.seeders ?? 0)
    || a.ageDays - b.ageDays);
}

/** Search every indexer now and list what's out there (takes a few seconds). */
export async function findReleases(app: ArrApp, query: string): Promise<Release[]> {
  const list = await arrGet(app, `release?${query}`, 120000);
  return sortReleases((Array.isArray(list) ? list : []).filter((x: any) => x.downloadAllowed !== false).map(toRelease));
}

/** Download this one. It goes to qBittorrent and is imported like any other. */
export const grabRelease = (app: ArrApp, r: Release) => arrPost(app, 'release', { guid: r.guid, indexerId: r.indexerId });
