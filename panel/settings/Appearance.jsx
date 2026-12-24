/** How the panel looks. The button in the header chooses between light and dark as well, but only this leads back to the system. */
import { THEMES } from '../../lib/settings/settings.js';
import { Choice, Section } from './parts.jsx';

/** @type {Record<typeof THEMES[number], string>} */
const NAMES = { system: 'Like the system', light: 'Light', dark: 'Dark' };

/** @param {{ store: import('../store.js').Store }} props */
export const Appearance = ({ store }) => (
  <Section title="Appearance">
    <Choice label="Colours" choices={THEMES.map((id) => ({ id, label: NAMES[id] }))} chosen={store.settings.theme} onPick={(value) => store.change({ type: 'set', name: 'theme', value })} />
  </Section>
);
