/** APEX 4.10 – at the gate: music from the first touch on (browsers allow none before), and the settings in the corner. */
import { useEffect } from 'react';
import { setPlace, unlockSound } from '../audio/sound';
import { SettingsMenu } from '../components/SettingsMenu';

export function GateSound({ menu = true }: { menu?: boolean }) {
  useEffect(() => { setPlace({ where: 'gate' }); const go = () => unlockSound(); window.addEventListener('pointerdown', go, { once: true }); window.addEventListener('keydown', go, { once: true }); return () => { window.removeEventListener('pointerdown', go); window.removeEventListener('keydown', go); }; }, []);
  return menu ? <SettingsMenu floating /> : null;
}
