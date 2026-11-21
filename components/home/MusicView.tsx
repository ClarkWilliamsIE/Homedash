// components/home/MusicView.tsx
import React, { useEffect, useState } from 'react';
import { useSettings } from '../../lib/settings';
import { Card } from './controls';
import { AlsoPlaying, ProfileGrid, forgetPlaying, useStreams } from './music';
import { hassStore } from '../../lib/hass';
import { HomeIcons } from './icons';
import MusicBrowser from './MusicBrowser';
import MusicStage from './MusicStage';
import Jukebox from './Jukebox';

const MoodsCard: React.FC = () => {
  const { showMoods } = useSettings();
  if (!showMoods) return null;
  return (
    <Card title="Moods">
      <ProfileGrid large />
    </Card>
  );
};

const MusicView: React.FC = () => (
  <div className="space-y-6 max-w-6xl">
    <MusicStage>
      <Jukebox />
    </MusicStage>

    <AlsoPlayingCard />

    <MoodsCard />

    <MusicBrowser />

    <ResetMusic />
  </div>
);

/** When the music gets in a muddle: stop every speaker, ungroup them all, and restart Music
 *  Assistant so it finds each speaker afresh. Two taps, since it stops whatever's playing. */
const ResetMusic: React.FC = () => {
  const [stage, setStage] = useState<'idle' | 'confirm' | 'busy' | 'done' | 'error'>('idle');
  useEffect(() => {
    if (stage !== 'confirm' && stage !== 'done' && stage !== 'error') return;
    const t = setTimeout(() => setStage('idle'), stage === 'confirm' ? 6000 : 8000);
    return () => clearTimeout(t);
  }, [stage]);
  const go = async () => {
    if (stage !== 'confirm') { setStage('confirm'); return; }
    setStage('busy');
    forgetPlaying();
    try {
      await hassStore.get()?.callService('script', 'music_reset');
      setStage('done');
    } catch {
      setStage('error');
    }
  };
  const text = {
    idle: 'Reset music',
    confirm: 'Tap again to stop all music and restart',
    busy: 'Restarting… about 30 seconds',
    done: 'Music reset. Speakers are ready.',
    error: "Couldn't reset. Try again in a moment.",
  }[stage];
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex-1 min-w-[14rem]">
          <h2 className="font-semibold text-slate-900">Music in a muddle?</h2>
          <p className="text-sm text-slate-500 mt-0.5">Stops every speaker, splits up any groups and restarts Music Assistant.</p>
        </div>
        <button onClick={go} disabled={stage === 'busy'}
          className={`h-12 px-5 rounded-2xl font-semibold flex items-center gap-2 transition-colors disabled:opacity-70 ${stage === 'confirm' ? 'bg-orange-600 text-white' : stage === 'error' ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-800 hover:bg-slate-200'}`}>
          {stage === 'busy'
            ? <span className="w-4 h-4 border-2 border-slate-700 border-t-transparent rounded-full animate-spin" />
            : <HomeIcons.Power className="w-5 h-5" />}
          {text}
        </button>
      </div>
    </Card>
  );
};

/** Something else playing in another room (Lilly's story, say), with its own speaker buttons. */
const AlsoPlayingCard: React.FC = () => {
  const streams = useStreams();
  if (streams.length < 2) return null;
  return <Card><AlsoPlaying /></Card>;
};

export default MusicView;
