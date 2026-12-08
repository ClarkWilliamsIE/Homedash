// components/home/ReleasePicker.tsx
// "Choose a download": lists what the indexers have for a film or a season of a show, best first,
// with the things that matter in plain words (language, size, quality, how many people share it),
// and downloads the one you pick. Ones that don't fit your settings (wrong language, too big, no
// one sharing…) are tucked away below, and can still be picked on purpose.

import React, { useEffect, useState } from 'react';
import { ArrApp, Release, grabRelease } from '../../lib/arr';
import { autoGetShow, showReleases } from '../../lib/sonarr';
import { autoGetMovie, movieReleases } from '../../lib/radarr';
import { HomeIcons } from './icons';

const APP_NAME: Record<ArrApp, string> = { sonarr: 'Sonarr', radarr: 'Radarr' };

const fmtSize = (gb: number) => (gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.max(1, Math.round(gb * 1000))} MB`);
const fmtAge = (days: number) =>
  days < 2 ? 'New' : days < 60 ? `${Math.round(days)} days old` : days < 730 ? `${Math.round(days / 30)} months old` : `${Math.round(days / 365)} years old`;

const Chip: React.FC<{ tone?: 'plain' | 'good' | 'warn' | 'bad'; children: React.ReactNode }> = ({ tone = 'plain', children }) => {
  const cls = {
    plain: 'bg-slate-100 text-slate-700',
    good: 'bg-emerald-50 text-emerald-800',
    warn: 'bg-amber-50 text-amber-800',
    bad: 'bg-rose-50 text-rose-700',
  }[tone];
  return <span className={`inline-flex items-center h-7 px-2.5 rounded-lg text-xs font-semibold ${cls}`}>{children}</span>;
};

const ReleaseRow: React.FC<{ r: Release; best: boolean; app: ArrApp }> = ({ r, best, app }) => {
  const [state, setState] = useState<'idle' | 'confirm' | 'getting' | 'got'>('idle');
  const [error, setError] = useState('');

  const get = async () => {
    if (!r.ok && state !== 'confirm') { setState('confirm'); return; }
    setState('getting');
    setError('');
    try {
      await grabRelease(app, r);
      setState('got');
    } catch (e: any) {
      setError(e?.message || 'Couldn\'t start it');
      setState('idle');
    }
  };

  const seedTone = r.seeders === undefined ? 'plain' : r.seeders === 0 ? 'bad' : r.seeders < 5 ? 'warn' : 'good';
  const langTone = r.noEnglish ? 'bad' : r.otherLanguage ? 'warn' : 'good';
  const langLabel = r.noEnglish ? `${r.languages.join(' + ')} only` : r.languages.join(' + ');

  return (
    <li className={`p-3 rounded-2xl border ${best ? 'border-indigo-200 bg-indigo-50/50' : 'border-slate-200 bg-white'}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {best && <p className="text-xs font-bold uppercase tracking-wide text-indigo-700 mb-0.5">Best match</p>}
          <p className="text-sm font-semibold text-slate-900 break-words">{r.title}</p>
        </div>
        <div className="shrink-0">
          {state === 'got' ? (
            <span className="h-10 px-3 rounded-xl bg-emerald-50 text-emerald-800 text-sm font-semibold inline-flex items-center gap-1.5">
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
              Downloading
            </span>
          ) : (
            <button onClick={get} disabled={state === 'getting'}
              className={`h-10 px-4 rounded-xl text-sm font-semibold disabled:opacity-60 ${r.ok ? 'bg-indigo-700 text-white' : state === 'confirm' ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>
              {state === 'getting' ? 'Starting…' : r.ok ? 'Get this' : state === 'confirm' ? 'Tap again to get it' : 'Get anyway'}
            </button>
          )}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {r.episodes && <Chip tone={r.fullSeason ? 'good' : 'plain'}>{r.episodes}</Chip>}
        <Chip tone={langTone}>{langLabel}</Chip>
        <Chip>{r.quality}</Chip>
        <Chip>{fmtSize(r.sizeGB)}</Chip>
        {r.seeders !== undefined && <Chip tone={seedTone}>{r.seeders === 0 ? 'No one sharing' : `${r.seeders} sharing`}</Chip>}
        <Chip>{fmtAge(r.ageDays)}</Chip>
        {r.indexer && <Chip>{r.indexer}</Chip>}
      </div>
      {!r.ok && r.problems.length > 0 && (
        <p className="mt-2 text-sm text-rose-700">{r.problems.join(' · ')}</p>
      )}
      {state === 'confirm' && <p className="mt-1 text-sm text-slate-500">This one doesn't fit your settings. Tap again if you're sure.</p>}
      {error && <p className="mt-1 text-sm font-semibold text-rose-700">{error}</p>}
    </li>
  );
};

export interface PickerTarget {
  app: ArrApp;
  /** Sonarr series id / Radarr movie id */
  libraryId: number;
  title: string;
  /** TV only: the seasons to choose from, and which to open on */
  seasons?: number[];
  startSeason?: number;
}

const ReleasePicker: React.FC<{ target: PickerTarget; onClose: () => void }> = ({ target, onClose }) => {
  const { app, libraryId, title, seasons } = target;
  const [season, setSeason] = useState<number | undefined>(target.startSeason ?? seasons?.[0]);
  const [releases, setReleases] = useState<Release[] | null>(null);
  const [error, setError] = useState('');
  const [showOthers, setShowOthers] = useState(false);
  const [auto, setAuto] = useState<'idle' | 'busy' | 'done'>('idle');

  useEffect(() => {
    let live = true;
    setReleases(null);
    setError('');
    setShowOthers(false);
    const load = app === 'sonarr' ? showReleases(libraryId, season ?? 1) : movieReleases(libraryId);
    load.then(list => { if (live) setReleases(list); })
      .catch(e => { if (live) setError(e?.message || 'Couldn\'t search'); });
    return () => { live = false; };
  }, [app, libraryId, season]);

  const letAppChoose = async () => {
    setAuto('busy');
    try {
      await (app === 'sonarr' ? autoGetShow(libraryId) : autoGetMovie(libraryId));
      setAuto('done');
    } catch (e: any) {
      setError(e?.message || 'Couldn\'t start it');
      setAuto('idle');
    }
  };

  const good = (releases || []).filter(r => r.ok);
  const others = (releases || []).filter(r => !r.ok);

  return (
    <div className="fixed inset-0 z-[150] bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-6" onClick={onClose}>
      <div className="w-full sm:max-w-3xl max-h-[92vh] bg-slate-50 rounded-t-3xl sm:rounded-3xl shadow-xl flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="p-4 md:p-5 border-b border-slate-200">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-500">Choose a download</p>
              <h2 className="font-display text-2xl text-slate-900 truncate">{title}</h2>
            </div>
            <button onClick={onClose} aria-label="Close" className="w-10 h-10 rounded-full text-slate-500 hover:bg-slate-200 flex items-center justify-center shrink-0"><HomeIcons.Close className="w-5 h-5" /></button>
          </div>
          {seasons && seasons.length > 1 && (
            <div className="flex gap-2 mt-3 overflow-x-auto pb-1">
              {seasons.map(n => (
                <button key={n} onClick={() => setSeason(n)}
                  className={`h-10 px-4 rounded-xl text-sm font-semibold whitespace-nowrap ${season === n ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>
                  Season {n}
                </button>
              ))}
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button onClick={letAppChoose} disabled={auto !== 'idle'}
              className="h-10 px-4 rounded-xl bg-white border border-slate-200 text-slate-700 text-sm font-semibold disabled:opacity-60">
              {auto === 'done' ? `${APP_NAME[app]} is choosing` : auto === 'busy' ? 'Starting…' : `Let ${APP_NAME[app]} choose for me`}
            </button>
            {auto === 'done' && <span className="text-sm text-slate-500">It'll pick the best match{app === 'sonarr' ? ' for every missing episode' : ''} and start downloading.</span>}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 md:p-5">
          {error && <p className="text-sm font-semibold text-rose-700 mb-3">{error}</p>}
          {releases === null && !error && (
            <p className="text-slate-500">Searching every site{app === 'sonarr' && season ? ` for season ${season}` : ''}… this takes a few seconds.</p>
          )}
          {releases && releases.length === 0 && <p className="text-slate-500">Nothing found right now. Try again later, or let {APP_NAME[app]} keep an eye out.</p>}
          {releases && releases.length > 0 && (
            <>
              {good.length === 0 && <p className="text-slate-600 mb-3">Nothing fits your settings (English, size limits, people sharing it). You can still pick one below.</p>}
              <ul className="space-y-2">{good.slice(0, 20).map((r, i) => <ReleaseRow key={r.guid} r={r} best={i === 0} app={app} />)}</ul>
              {others.length > 0 && (
                <div className="mt-4">
                  {good.length > 0 && (
                    <button onClick={() => setShowOthers(v => !v)} className="text-sm font-semibold text-indigo-700">
                      {showOthers ? 'Hide' : 'Show'} {others.length} that don't fit your settings
                    </button>
                  )}
                  {(showOthers || good.length === 0) && <ul className="space-y-2 mt-2">{others.slice(0, 40).map(r => <ReleaseRow key={r.guid} r={r} best={false} app={app} />)}</ul>}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default ReleasePicker;
