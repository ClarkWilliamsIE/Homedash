// components/home/LightsView.tsx
import React from 'react';
import { HOME } from '../../home.config';
import { callService, useEntities, useEntity } from '../../lib/hass';
import { Card, LightRow, Switch, lightStatus, toggleLight } from './controls';
import { HomeIcons } from './icons';
import { useSettings } from '../../lib/settings';

const friendly = (name?: string) => (name || '').replace(/^tz3210.*$/i, 'Light');

const RoomCard: React.FC<{ name: string; entityId: string }> = ({ name, entityId }) => {
  const room = useEntity(entityId);
  const members: string[] = Array.isArray(room?.attributes.entity_id) ? room!.attributes.entity_id : [];
  const memberStates = useEntities(members);
  const on = room?.state === 'on';
  return (
    <Card
      title={name}
      action={
        <div className="flex items-center gap-3">
          <span className="text-xs font-bold text-slate-400">{lightStatus(room)}</span>
          <Switch on={on} onToggle={() => toggleLight(entityId)} label={`${name} on or off`} />
        </div>
      }
    >
      {members.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {members.map((id, i) => (
            <LightRow key={id} entityId={id} entity={memberStates[i]} name={friendly(memberStates[i]?.attributes.friendly_name) || id} />
          ))}
        </div>
      ) : (
        <LightRow entityId={entityId} entity={room} name={name} large />
      )}
    </Card>
  );
};

const LightsView: React.FC = () => {
  const party = useEntity(HOME.partyMode);
  const { rooms } = useSettings();
  const anyOn = useEntities(rooms.map(r => r.entity)).some(e => e?.state === 'on');

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-[2rem] md:text-4xl text-slate-900 mr-auto">Lights</h1>
        <button
          onClick={() => callService('input_boolean', 'toggle', undefined, { entity_id: HOME.partyMode })}
          className={`flex items-center gap-2 px-5 py-3 rounded-2xl font-bold transition-all ${party?.state === 'on' ? 'bg-pink-500 text-white shadow-lg' : 'bg-white border border-slate-200 text-slate-600'}`}
        >
          <HomeIcons.Party className="w-5 h-5" /> Party mode {party?.state === 'on' ? 'on' : 'off'}
        </button>
        <button
          disabled={!anyOn}
          onClick={() => callService('light', 'turn_off', undefined, { entity_id: rooms.map(r => r.entity) })}
          className="flex items-center gap-2 px-5 py-3 rounded-2xl font-bold bg-slate-900 text-white disabled:opacity-30"
        >
          <HomeIcons.Power className="w-5 h-5" /> All off
        </button>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {rooms.map(r => <RoomCard key={r.id} name={r.name} entityId={r.entity} />)}
      </div>
      {HOME.appliances.length > 0 && (
        <Card title="Plugs">
          <div className="space-y-2.5">
            {HOME.appliances.map(a => <ApplianceRow key={a.entity} {...a} />)}
          </div>
        </Card>
      )}
    </div>
  );
};

/** A smart plug: one big switch. Turning off can need a second tap. */
const ApplianceRow: React.FC<{ entity: string; name: string; place?: string; confirmOff?: boolean }> = ({ entity, name, place, confirmOff }) => {
  const e = useEntity(entity);
  const [asking, setAsking] = React.useState(false);
  React.useEffect(() => {
    if (!asking) return;
    const t = setTimeout(() => setAsking(false), 5000);
    return () => clearTimeout(t);
  }, [asking]);
  const offline = !e || e.state === 'unavailable';
  const on = e?.state === 'on';
  const toggle = () => {
    if (offline) return;
    if (on && confirmOff && !asking) { setAsking(true); return; }
    setAsking(false);
    callService('switch', on ? 'turn_off' : 'turn_on', undefined, { entity_id: entity });
  };
  return (
    <div className={`flex items-center gap-4 p-3 rounded-2xl bg-slate-50 ${offline ? 'opacity-50' : ''}`}>
      <span className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${on ? 'bg-indigo-700 text-white' : 'bg-white text-slate-400 border border-slate-200'}`}>
        <HomeIcons.Washer className="w-6 h-6" />
      </span>
      <div className="flex-1 min-w-0">
        <p className="font-semibold text-slate-900 truncate">{name}</p>
        <p className={`text-sm truncate ${asking ? 'text-orange-700 font-semibold' : 'text-slate-500'}`}>
          {offline ? 'Offline' : asking ? 'Tap again to switch the power off' : `${on ? 'Power on' : 'Off'}${place ? ` · ${place}` : ''}`}
        </p>
      </div>
      <Switch on={on} tone="indigo" label={`${name} power`} onToggle={toggle} />
    </div>
  );
};

export default LightsView;
