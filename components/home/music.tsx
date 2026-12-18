// components/home/music.tsx
import React from 'react';
import { HOME } from '../../home.config';
import { callService, hassAsset, hassStore, runScript, useEntities, useEntity, HassEntity } from '../../lib/hass';
import { FillSlider, Switch } from './controls';
import { TONE_STYLES, useSettings } from '../../lib/settings';
import { HomeIcons } from './icons';

export const media = (service: string, entityId: string, data?: Record<string, any>) =>
  callService('media_player', service, data, { entity_id: entityId });


export type Speaker = { entity: string; name: string; direct?: string; family?: string };
export const SPEAKERS = HOME.music.speakers as Speaker[];

/** Music Assistant's players first, then each speaker's own Sonos entity (only counted when
 *  something outside Music Assistant is playing on it, like RNZ from the Sonos app). */
/** Speakers can only be grouped outside Music Assistant with the same brand (Sonos with Sonos). */
const familyOf = (sp?: Speaker) => sp?.family || 'sonos';
const directSpeaker = (entity: string) => SPEAKERS.find(s => s.direct === entity);
/** Can this speaker be added to this stream? */
export const canJoinStream = (stream: Stream | undefined, sp: Speaker) =>
  !stream?.direct || (!!sp.direct && familyOf(sp) === familyOf(directSpeaker(stream.entity)));
/** Music Assistant has lost the speaker, but its own entity is still there. */
export const maMissing = (e?: HassEntity) => !e || e.state === 'unavailable';
export const usable = (e?: HassEntity) => !!e && e.state !== 'unavailable';

export const PLAYERS: { entity: string; name: string; directFor?: string }[] = [
  { entity: HOME.music.group, name: 'kitchen & kids room' },
  ...SPEAKERS.map(s => ({ entity: s.entity, name: s.name.toLowerCase() })),
  ...SPEAKERS.filter(s => s.direct).map(s => ({ entity: s.direct!, name: s.name.toLowerCase(), directFor: s.entity })),
];

const active = (e?: HassEntity) => !!e && (e.state === 'playing' || e.state === 'paused');

/** Playing on the speaker itself (Sonos or WiiM app), not streamed to it by Music Assistant.
 *  Music Assistant sends to every speaker over AirPlay, which the Sonos reports as source
 *  "AirPlay" and the WiiM as "wiimu_airplay"; older streams came from its :8097 address. */
export const playingOutsideMA = (e?: HassEntity) => {
  if (!active(e)) return false;
  const id = String(e!.attributes.media_content_id || '');
  return e!.attributes.source !== 'AirPlay' && !/airplay|:8097\//i.test(id);
};

const STATIONS: [RegExp, string][] = [
  [/radionz.*national/i, 'RNZ National'],
  [/radionz.*concert/i, 'RNZ Concert'],
  [/radionz/i, 'RNZ'],
  [/mediaworks\.nz\/chx_/i, 'Channel X'],
];

/** Title and second line for what's playing; radio streams often come with neither. */
export const describeMedia = (e?: HassEntity): { title?: string; artist?: string } => {
  if (!e) return {};
  const a = e.attributes;
  const title = a.media_title && !/^ZPSTR_|^https?:\/\//.test(a.media_title) ? a.media_title : undefined;
  const id = `${a.media_content_id || ''} ${a.media_title || ''}`;
  const station = a.media_channel || STATIONS.find(([re]) => re.test(id))?.[1];
  if (title) return { title, artist: a.media_artist || (station !== title ? station : undefined) };
  if (station) return { title: station, artist: 'Radio' };
  if (/radio|x-sonosapi-stream|x-rincon-mp3radio/i.test(id)) return { title: 'Radio', artist: a.source };
  return { title: a.source, artist: a.media_artist };
};

// Album art. Music Assistant gives a direct link to itself on the home network
// (http://192.168.x.x:8095/…), which the iPad and phones often can't open (and a secure page
// won't load at all). Home Assistant can fetch it for us, so ask it for the picture instead.
const artCache = new Map<string, string>();
const artWaiting = new Map<string, Promise<string | undefined>>();
const fetchArt = (entityId: string, pic: string) => {
  const key = `${entityId}|${pic}`;
  if (artCache.has(key)) return Promise.resolve(artCache.get(key));
  if (!artWaiting.has(key)) {
    const h: any = hassStore.get();
    const p = (h?.fetchWithAuth
      ? h.fetchWithAuth(`/api/media_player_proxy/${entityId}?cache=${encodeURIComponent(pic.slice(-24))}`)
          .then((r: Response) => (r.ok ? r.blob() : null))
          .then((b: Blob | null) => {
            if (!b || !b.type.startsWith('image/')) return pic;
            const url = URL.createObjectURL(b);
            artCache.set(key, url);
            if (artCache.size > 40) { const [k, v] = artCache.entries().next().value!; URL.revokeObjectURL(v); artCache.delete(k); }
            return url;
          })
          .catch(() => pic)
      : Promise.resolve(pic)
    ).finally(() => artWaiting.delete(key));
    artWaiting.set(key, p);
  }
  return artWaiting.get(key)!;
};

/** A picture URL the page can show for this player's album art. */
export const useArt = (e?: HassEntity | null) => {
  const pic: string | undefined = e?.attributes.entity_picture;
  const id = e?.entity_id;
  const absolute = !!pic && /^https?:/.test(pic);
  const [url, setUrl] = React.useState<string | undefined>(() => (absolute && id ? artCache.get(`${id}|${pic}`) : undefined));
  React.useEffect(() => {
    if (!pic || !id || !absolute) { setUrl(undefined); return; }
    let live = true;
    const hit = artCache.get(`${id}|${pic}`);
    if (hit) { setUrl(hit); return; }
    fetchArt(id, pic).then(u => { if (live) setUrl(u); });
    return () => { live = false; };
  }, [id, pic, absolute]);
  if (!pic) return undefined;
  return absolute ? url : hassAsset(pic);
};

/** Album art, title and controls for whichever of our speakers is playing (the group first). */
/** Which player the big "Now playing" shows: the group first, then any speaker that's playing. */
// Music Assistant drops a player to "idle" the moment it's paused (Sonos can't hold its
// stream), but it keeps the queue and the song. Show that as paused, so Play picks up where it
// left off, rather than the page going blank. Only for a few hours, and once per song.
// Only for songs this device actually saw playing: after a restart Music Assistant leaves old
// song titles on idle speakers, and those mustn't come back as "paused".
const RESUME_FOR_MS = 3 * 3600e3;
const SEEN_KEY = 'homedash_seen_playing';
type Seen = Record<string, { title: string; at: number }>;
let seenPlaying: Seen = (() => { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '{}') || {}; } catch { return {}; } })();
let seenSaved = 0;
const notePlaying = (e: HassEntity) => {
  const title = String(e.attributes.media_title || '');
  const prev = seenPlaying[e.entity_id];
  seenPlaying[e.entity_id] = { title, at: Date.now() };
  // Save at most once a minute, or straight away when the song changes.
  if (!prev || prev.title !== title || Date.now() - seenSaved > 60e3) {
    seenSaved = Date.now();
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(seenPlaying)); } catch { /* ignore */ }
  }
};
/** Forget what was playing (the "Reset music" button). */
export const forgetPlaying = () => {
  seenPlaying = {};
  try { localStorage.removeItem(SEEN_KEY); } catch { /* ignore */ }
};
const resumable = () => {
  const seen = new Set<string>();
  return (e: HassEntity | undefined, i: number): HassEntity | undefined => {
    if (!e || PLAYERS[i].directFor) return e;
    const a = e.attributes;
    const key = `${a.media_title}|${a.media_artist}`;
    if (e.state === 'playing') notePlaying(e);
    if (e.state === 'playing' || e.state === 'paused') { seen.add(key); return e; }
    if (e.state !== 'idle' || !a.media_title || !a.active_queue) return e;
    const was = seenPlaying[e.entity_id];
    if (!was || was.title !== a.media_title || Date.now() - was.at > RESUME_FOR_MS || seen.has(key)) return e;
    seen.add(key);
    return { ...e, state: 'paused' };
  };
};

export const useMainPlayer = () => {
  const raw = useEntities(PLAYERS.map(p => p.entity));
  // A Sonos entity only counts when it's playing something of its own and Music Assistant
  // isn't already playing on that speaker.
  const states = raw.map((e, i) => {
    const forMa = PLAYERS[i].directFor;
    if (!forMa) return e;
    const ma = raw[PLAYERS.findIndex(p => p.entity === forMa)];
    return playingOutsideMA(e) && ma?.state !== 'playing' ? e : undefined;
  }).map(resumable());
  const groupMembers: string[] = states[0]?.attributes.group_members || [];
  const pick = (want: string) => PLAYERS.findIndex((p, i) => states[i]?.state === want && !(i > 0 && groupMembers.includes(p.entity) && states[0]?.state === want));
  let idx = pick('playing');
  if (idx < 0) idx = pick('paused');
  // Every active player, playing before paused, in priority order.
  const order = [
    ...PLAYERS.map((_, i) => i).filter(i => states[i]?.state === 'playing'),
    ...PLAYERS.map((_, i) => i).filter(i => states[i]?.state === 'paused'),
  ];
  return { states, idx, groupMembers, order };
};

export const NowPlaying: React.FC<{ large?: boolean }> = ({ large }) => {
  const { states, idx } = useMainPlayer();
  const current = idx >= 0 ? states[idx] : states[0];
  const where = idx >= 0 ? PLAYERS[idx] : PLAYERS[0];
  const main = useStreams()[0];
  const whereName = main?.entity === where.entity ? main.name : where.name;
  const playing = current?.state === 'playing';
  const active = playing || current?.state === 'paused';
  const art = useArt(current);
  const info = active ? describeMedia(current) : {};
  const title = info.title;
  const artist = info.artist;
  const vol = Math.round((current?.attributes.volume_level ?? 0) * 100);
  const size = large ? 'w-40 h-40 rounded-3xl' : 'w-20 h-20 rounded-2xl';
  const target = where.entity;

  return (
    <div className={large ? 'flex gap-8 items-center' : 'flex gap-4 items-center'}>
      <div className={`${size} shrink-0 overflow-hidden bg-gradient-to-br from-slate-100 to-slate-200 flex items-center justify-center`}>
        {art && active ? <img src={art} alt="" className="w-full h-full object-cover" /> : <HomeIcons.Music className={large ? 'w-12 h-12 text-slate-300' : 'w-8 h-8 text-slate-300'} />}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-slate-500 mb-0.5 truncate">
          {playing ? `Playing in ${whereName}` : active ? `Paused in ${whereName}` : 'Nothing playing'}
        </p>
        <p className={`${large ? 'font-display text-3xl' : 'text-lg font-semibold'} text-slate-900 truncate leading-tight`}>{title || 'Pick a mood below'}</p>
        <p className={`${large ? 'text-lg' : 'text-sm'} font-semibold text-slate-500 truncate`}>{artist || '\u00a0'}</p>
        <div className={`flex items-center ${large ? 'gap-3 mt-4' : 'gap-2 mt-2'}`}>
          <button aria-label="Previous" disabled={!active} onClick={() => media('media_previous_track', target)} className="w-10 h-10 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 disabled:opacity-30"><HomeIcons.Prev className="w-5 h-5" /></button>
          <button aria-label={playing ? 'Pause' : 'Play'} disabled={!active} onClick={() => media('media_play_pause', target)} className={`${large ? 'w-14 h-14' : 'w-11 h-11'} rounded-full flex items-center justify-center bg-indigo-700 text-white shadow-sm disabled:opacity-30`}>
            {playing ? <HomeIcons.Pause className="w-5 h-5" /> : <HomeIcons.Play className="w-5 h-5 ml-0.5" />}
          </button>
          <button aria-label="Next" disabled={!active} onClick={() => media('media_next_track', target)} className="w-10 h-10 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 disabled:opacity-30"><HomeIcons.Next className="w-5 h-5" /></button>
          <ShuffleButton entityId={target} />
          {large && <div className="flex-1 ml-4 min-w-0"><MasterVolume /></div>}
        </div>
      </div>
    </div>
  );
};

/** The listening profiles (Cooking, Dinner…) as big buttons. */
export const ProfileGrid: React.FC<{ large?: boolean }> = ({ large }) => {
  const { moods, showMoods } = useSettings();
  if (!showMoods) return null;
  return (
    <div className={`grid ${large ? 'grid-cols-2 lg:grid-cols-4 gap-4' : 'grid-cols-2 gap-2.5'}`}>
      {moods.map(m => (
        <button
          key={m.id}
          onClick={() => runScript(`script.${m.id}`)}
          className={`text-left rounded-2xl bg-gradient-to-br ${TONE_STYLES[m.tone] || TONE_STYLES.indigo} text-white shadow-sm active:scale-[0.97] transition-transform ${large ? 'p-5' : 'px-3.5 py-3'}`}
        >
          <span className={`block font-semibold truncate ${large ? 'text-xl' : 'text-sm'}`}>{m.name}</span>
          <span className={`block font-semibold text-white/80 truncate ${large ? 'text-sm' : 'text-[11px]'}`}>{m.hint}</span>
        </button>
      ))}
    </div>
  );
};

/** One speaker: status, play/pause and its own volume. */
export const SpeakerRow: React.FC<{ entityId: string; name: string }> = ({ entityId, name }) => {
  const e = useEntity(entityId);
  const playing = e?.state === 'playing';
  const muted = !!e?.attributes.is_volume_muted;
  const vol = Math.round((e?.attributes.volume_level ?? 0) * 100);
  const offline = !e || e.state === 'unavailable';
  return (
    <div className={`flex items-center gap-3 p-3 rounded-2xl bg-slate-50 ${offline ? 'opacity-50' : ''}`}>
      <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${playing ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-400'}`}>
        <HomeIcons.Speaker className="w-5 h-5" />
      </span>
      <div className="w-28 shrink-0">
        <p className="text-sm font-bold text-slate-800 truncate">{name}</p>
        <p className="text-[11px] font-semibold text-slate-400 capitalize">{offline ? 'Offline' : e!.state}</p>
      </div>
      <FillSlider className="h-10 flex-1" tone="indigo" disabled={offline} value={muted ? 0 : vol} onCommit={v => media('volume_set', entityId, { volume_level: v / 100 })} />
      <button aria-label={muted ? 'Unmute' : 'Mute'} disabled={offline} onClick={() => media('volume_mute', entityId, { is_volume_muted: !muted })} className={`w-10 h-10 rounded-xl flex items-center justify-center ${muted ? 'bg-rose-100 text-rose-600' : 'text-slate-400 hover:bg-white'}`}>
        {muted ? <HomeIcons.Mute className="w-5 h-5" /> : <HomeIcons.Volume className="w-5 h-5" />}
      </button>
    </div>
  );
};

/** One slider for every speaker that's playing. It keeps the mood's balance (kitchen louder than
 *  the stereo, say) and turns them all up or down together. */
/** Volume as − and + buttons (5% a press): easier than a small slider on the kitchen iPad.
 *  The number updates straight away; the speakers catch up a moment later. */
export const VolumeStepper: React.FC<{ value: number; onSet: (pct: number) => void; label: string; disabled?: boolean; big?: boolean; dark?: boolean; prefix?: string }> = ({ value, onSet, label, disabled, big, dark, prefix }) => {
  const [pending, setPending] = React.useState<number | null>(null);
  const timer = React.useRef<any>(null);
  const shown = pending ?? value;
  const step = (d: number) => {
    const next = Math.max(0, Math.min(100, Math.round((shown + d) / 5) * 5));
    setPending(next);
    onSet(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPending(null), 2500);
  };
  const btn = `${big ? 'w-12 h-11 text-xl' : 'w-10 h-9 text-lg'} rounded-xl font-semibold flex items-center justify-center disabled:opacity-40 ${dark ? 'bg-white/10 text-white active:bg-white/20' : 'bg-slate-100 text-slate-700 active:bg-slate-200'}`;
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label={label}>
      <button className={btn} disabled={disabled || shown <= 0} onClick={() => step(-5)} aria-label={`${label} down`}>−</button>
      <span className={`${prefix ? 'min-w-[4.5rem]' : big ? 'w-12' : 'w-10'} ${big ? 'text-lg' : ''} text-center font-semibold tabular-nums ${dark ? 'text-white' : 'text-slate-800'}`} aria-live="polite">{prefix ? `${prefix} ${shown}` : shown}</span>
      <button className={btn} disabled={disabled || shown >= 100} onClick={() => step(5)} aria-label={`${label} up`}>+</button>
    </div>
  );
};

export const MasterVolume: React.FC<{ compact?: boolean; dark?: boolean }> = ({ compact, dark }) => {
  const speakers = HOME.music.speakers;
  const states = useEntities(speakers.map(s => s.entity));
  // Only the speakers playing the main music (not, say, Lilly's story in another room).
  const main = useStreams()[0];
  const live = main && !main.direct ? speakers.filter(s => main.members.includes(s.entity)) : [];
  const targets = (live.length ? live : speakers.filter((s, i) => states[i] && states[i]!.state !== 'unavailable'));
  const vols = targets.map(t => states[speakers.indexOf(t)]?.attributes.volume_level ?? 0);
  const top = Math.max(0, ...vols);
  const allMuted = targets.length > 0 && targets.every(t => !!states[speakers.indexOf(t)]?.attributes.is_volume_muted);

  const setAll = (pct: number) => {
    const v = pct / 100;
    targets.forEach((t, i) => {
      const level = top > 0.005 ? Math.min(1, (vols[i] / top) * v) : v;
      media('volume_set', t.entity, { volume_level: Math.round(level * 100) / 100 });
    });
  };

  if (!targets.length) return null;
  return (
    <div className="flex items-center gap-2">
      {compact ? (
        <>
          {!dark && <span className="flex-1 font-semibold text-slate-700">Volume</span>}
          <VolumeStepper big dark={dark} prefix={dark ? (targets.length > 1 ? 'All' : 'Vol') : undefined} value={allMuted ? 0 : Math.round(top * 100)} onSet={setAll} label="Master volume" />
        </>
      ) : (
        <FillSlider
          className="h-11 flex-1"
          tone="indigo"
          value={allMuted ? 0 : Math.round(top * 100)}
          onCommit={setAll}
          label="Master volume"
        />
      )}
      <button
        aria-label={allMuted ? 'Unmute all' : 'Mute all'}
        onClick={() => targets.forEach(t => media('volume_mute', t.entity, { is_volume_muted: !allMuted }))}
        className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${allMuted ? 'bg-orange-100 text-orange-700' : dark ? 'bg-white/10 text-white/80' : 'bg-slate-100 text-slate-500'}`}
      >
        {allMuted ? <HomeIcons.Mute className="w-5 h-5" /> : <HomeIcons.Volume className="w-5 h-5" />}
      </button>
    </div>
  );
};

/** Turn shuffle on or off for whatever is playing. */
export const ShuffleButton: React.FC<{ entityId: string; className?: string; dark?: boolean }> = ({ entityId, className = '', dark }) => {
  const e = useEntity(entityId);
  const on = !!e?.attributes.shuffle;
  const active = e?.state === 'playing' || e?.state === 'paused';
  return (
    <button
      aria-label={on ? 'Shuffle on' : 'Shuffle off'}
      aria-pressed={on}
      disabled={!active}
      onClick={() => media('shuffle_set', entityId, { shuffle: !on })}
      className={`${dark ? 'w-12 h-12' : 'w-10 h-10'} rounded-full flex items-center justify-center disabled:opacity-30 ${dark ? (on ? 'bg-white/15 text-amber-200' : 'text-white/75 hover:bg-white/10') : on ? 'bg-indigo-50 text-indigo-700' : 'text-slate-500 hover:bg-slate-100'} ${className}`}
    >
      <HomeIcons.Shuffle className="w-5 h-5" />
    </button>
  );
};

const SYNC_GROUP_MEMBERS = ['media_player.kitchen', 'media_player.family_room', 'media_player.living_room_3'];

// --- What's playing where -------------------------------------------------------------------

/** One thing playing (or paused) and the speakers it's on. */
export interface Stream {
  /** The player that controls it: the sync group, a lead speaker, or a Sonos entity. */
  entity: string;
  state: HassEntity;
  /** Our speakers (Music Assistant entities) that are part of it. */
  members: string[];
  /** Started outside Music Assistant (the Sonos app); only Sonos speakers can join. */
  direct: boolean;
  name: string;
}

const speakerName = (entity: string) => SPEAKERS.find(s => s.entity === entity)?.name.toLowerCase() || '';
const listNames = (ids: string[]) => {
  const n = ids.map(speakerName).filter(Boolean);
  return n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} & ${n[n.length - 1]}`;
};

/** Everything playing in the house, the main music first. */
export const useStreams = (): Stream[] => {
  const { states, order } = useMainPlayer();
  const covered = new Set<string>();
  const out: Stream[] = [];
  for (const i of order) {
    const p = PLAYERS[i];
    const e = states[i]!;
    const grp: string[] = e.attributes.group_members || [];
    let members: string[];
    if (p.directFor) {
      members = [p.directFor, ...SPEAKERS.filter(s => s.direct && s.entity !== p.directFor && grp.includes(s.direct)).map(s => s.entity)];
    } else if (p.entity === HOME.music.group) {
      members = SPEAKERS.map(s => s.entity).filter(id => grp.includes(id));
    } else {
      // Music Assistant lists the group's leader first; joins and leaving go through the leader.
      const lead = grp.length > 1 && SPEAKERS.some(s => s.entity === grp[0]) ? grp[0] : p.entity;
      members = [lead, ...SPEAKERS.map(s => s.entity).filter(id => id !== lead && grp.includes(id))];
    }
    if (p.entity !== HOME.music.group && covered.has(members[0])) continue;
    members = members.filter(m => !covered.has(m));
    if (!members.length && p.entity !== HOME.music.group) continue;
    members.forEach(m => covered.add(m));
    const entity = !p.directFor && p.entity !== HOME.music.group ? members[0] : p.entity;
    out.push({ entity, state: e, members, direct: !!p.directFor, name: listNames(members) || p.name });
  }
  return out;
};

// Switches show the change straight away; speakers can take a while to report it (a paused
// speaker only goes idle after a minute or so).
type Override = { on: boolean; stream: string; at: number };
const overrides = new Map<string, Override>();
const overrideListeners = new Set<() => void>();
let overrideVersion = 0;
export const setOverride = (speaker: string, o: Override) => {
  overrides.set(speaker, o); overrideVersion++; overrideListeners.forEach(l => l());
  setTimeout(() => { if (overrides.get(speaker) === o) { overrides.delete(speaker); overrideVersion++; overrideListeners.forEach(l => l()); } }, o.on ? 12000 : 90000);
};
export const useOverrideVersion = () => React.useSyncExternalStore(
  l => { overrideListeners.add(l); return () => { overrideListeners.delete(l); }; },
  () => overrideVersion,
);

/** Is this speaker part of this stream, counting a switch flicked a moment ago. */
export const inStream = (stream: Stream | undefined, speaker: string) => {
  const o = overrides.get(speaker);
  if (o && stream) return o.stream === stream.entity ? o.on : (o.on ? false : stream.members.includes(speaker));
  return !!stream && stream.members.includes(speaker);
};

/** Add a speaker to, or take it out of, something that's playing. */
export const setSpeakerIn = (stream: Stream, sp: Speaker, on: boolean, group?: HassEntity) => {
  setOverride(sp.entity, { on, stream: stream.entity, at: Date.now() });
  if (stream.direct) {
    if (!canJoinStream(stream, sp)) return;
    if (on) callService('media_player', 'join', { group_members: [sp.direct] }, { entity_id: stream.entity });
    else if (sp.direct === stream.entity) media('media_pause', stream.entity);
    else callService('media_player', 'unjoin', undefined, { entity_id: sp.direct });
    return;
  }
  const id = sp.entity;
  if (on) {
    if (id === stream.entity) return;
    // A speaker still in another group (even a stopped one left over from earlier) has to
    // leave it before it can join this one, so always take it out first.
    const inSyncGroup = (group?.attributes.group_members || []).includes(id) && stream.entity === HOME.music.group;
    Promise.resolve(inSyncGroup ? null : callService('media_player', 'unjoin', undefined, { entity_id: id }))
      .catch(() => {})
      .then(() => new Promise(r => setTimeout(r, inSyncGroup ? 0 : 600)))
      .then(() => callService('media_player', 'join', { group_members: [id] }, { entity_id: stream.entity }));
    return;
  }
  if (stream.entity === HOME.music.group) {
    callService('media_player', 'unjoin', undefined, { entity_id: id });
    if (!SYNC_GROUP_MEMBERS.includes(id) || !(group?.attributes.group_members || []).includes(id)) media('media_pause', id);
    return;
  }
  // Home Assistant's "Music: take a speaker out" script: the rest keep playing (if this speaker
  // was leading, the music moves to the next one first), and it's paused only once it has left.
  if (stream.members.length > 1) { callService('script', 'music_speaker_off', { speaker: id }); return; }
  media('media_pause', id);
};

/** Every speaker with an on/off switch (in or out of the main music) and its own volume. */
export const SpeakerMixer: React.FC<{ compact?: boolean }> = ({ compact }) => {
  useOverrideVersion();
  const speakers = SPEAKERS;
  const group = useEntity(HOME.music.group);
  const states = useEntities(speakers.map(s => s.entity));
  const direct = useEntities(speakers.map(s => s.direct || ''));
  const streams = useStreams();
  const main = streams[0];
  // Use the speaker's own entity when something outside Music Assistant is on it, or when Music
  // Assistant has lost the speaker altogether.
  const outside = (i: number) => (playingOutsideMA(direct[i]) && states[i]?.state !== 'playing') || (maMissing(states[i]) && usable(direct[i]));

  const toggle = (i: number) => {
    const sp = speakers[i];
    const on = inStream(main, sp.entity);
    if (main) { setSpeakerIn(main, sp, !on, group); return; }
    // Nothing playing: wake the speaker into the usual group.
    setOverride(sp.entity, { on: true, stream: HOME.music.group, at: Date.now() });
    callService('media_player', 'join', { group_members: [sp.entity] }, { entity_id: HOME.music.group });
  };

  return (
    <ul className={compact ? 'space-y-1.5' : 'space-y-2.5'}>
      {speakers.map((sp, i) => {
        const e = states[i];
        const offline = maMissing(e) && !usable(direct[i]);
        const on = inStream(main, sp.entity);
        const cantJoin = !canJoinStream(main, sp) || (maMissing(e) && !main?.direct);
        const src = outside(i) ? direct[i] : e;
        const muted = !!src?.attributes.is_volume_muted;
        const vol = Math.round((src?.attributes.volume_level ?? 0) * 100);
        return (
          <li key={sp.entity} className={`flex items-center gap-3 ${compact ? '' : 'p-3 rounded-2xl bg-slate-50'} ${offline ? 'opacity-40' : ''}`}>
            <span className={cantJoin && !on ? 'opacity-40' : ''}>
              <Switch on={on} tone="indigo" label={`${sp.name} on or off`} onToggle={() => { if (!offline && !(cantJoin && !on)) toggle(i); }} />
            </span>
            <span className={`${compact ? 'flex-1 text-sm' : 'shrink-0 w-28'} font-semibold truncate ${on ? 'text-slate-900' : 'text-slate-500'}`}>{sp.name}</span>
            {compact ? (
              <VolumeStepper value={muted ? 0 : vol} disabled={offline} label={`${sp.name} volume`}
                onSet={v => media('volume_set', outside(i) ? sp.direct! : sp.entity, { volume_level: v / 100 })} />
            ) : (
              <>
                <FillSlider
                  className="h-10 flex-1"
                  tone="indigo"
                  disabled={offline}
                  value={muted ? 0 : vol}
                  onCommit={v => media('volume_set', outside(i) ? sp.direct! : sp.entity, { volume_level: v / 100 })}
                  label=""
                />
                <span className="w-9 text-right text-sm tabular-nums text-slate-500">{muted ? 'Mute' : vol}</span>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
};

/** Tap a speaker to add it to (or take it out of) one particular stream. */
const StreamSpeakers: React.FC<{ stream: Stream }> = ({ stream }) => {
  useOverrideVersion();
  const group = useEntity(HOME.music.group);
  return (
    <div className="flex flex-wrap gap-1.5 mt-2">
      {SPEAKERS.filter(sp => canJoinStream(stream, sp)).map(sp => {
        const on = inStream(stream, sp.entity);
        return (
          <button key={sp.entity} aria-pressed={on} onClick={() => setSpeakerIn(stream, sp, !on, group)}
            className={`h-8 px-3 rounded-full text-xs font-semibold border transition-colors ${on ? 'bg-indigo-700 border-indigo-700 text-white' : 'bg-white border-slate-200 text-slate-500 hover:border-indigo-300'}`}>
            {sp.name}
          </button>
        );
      })}
    </div>
  );
};

const ArtThumb: React.FC<{ e: HassEntity }> = ({ e }) => {
  const art = useArt(e);
  return art ? <img src={art} alt="" className="w-full h-full object-cover" /> : <HomeIcons.Music className="w-5 h-5 text-slate-400" />;
};

/** Things playing besides the main "Now playing" (Lilly's story in the kids room while the
 *  kitchen has music, say), each with its own speaker buttons. Shows nothing otherwise. */
export const AlsoPlaying: React.FC<{ compact?: boolean }> = ({ compact }) => {
  const streams = useStreams();
  const others = streams.slice(1);
  if (!others.length) return null;
  return (
    <div className={compact ? 'mt-4 pt-4 border-t border-slate-100' : ''}>
      <p className={`font-semibold text-slate-700 ${compact ? 'text-sm mb-2' : 'mb-3'}`}>Also playing</p>
      <ul className="space-y-2">
        {others.map(st => {
          const e = st.state;
          const playing = e.state === 'playing';
          const info = describeMedia(e);
          return (
            <li key={st.entity} className="p-2 rounded-2xl bg-slate-50">
              <div className="flex items-center gap-3">
                <span className={`${compact ? 'w-11 h-11' : 'w-14 h-14'} rounded-xl overflow-hidden bg-slate-200 flex items-center justify-center shrink-0`}>
                  <ArtThumb e={e} />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm text-slate-500 truncate">{playing ? 'Playing' : 'Paused'} in {st.name}</span>
                  <span className="block font-semibold text-slate-900 truncate">{info.title || 'Something'}</span>
                  {!compact && info.artist && <span className="block text-sm text-slate-500 truncate">{info.artist}</span>}
                </span>
                <button aria-label={playing ? `Pause ${st.name}` : `Play ${st.name}`} onClick={() => media('media_play_pause', st.entity)}
                  className="w-10 h-10 rounded-full bg-indigo-700 text-white flex items-center justify-center shrink-0">
                  {playing ? <HomeIcons.Pause className="w-4 h-4" /> : <HomeIcons.Play className="w-4 h-4 ml-0.5" />}
                </button>
              </div>
              <StreamSpeakers stream={st} />
            </li>
          );
        })}
      </ul>
    </div>
  );
};
