/** The Settings page: short sections, the important first. On a wide panel they stand in two columns. */
import { useRef } from 'preact/hooks';
import { About, Keyboard } from '../settings/About.jsx';
import { Appearance } from '../settings/Appearance.jsx';
import { Collecting, TopicLabels } from '../settings/Collecting.jsx';
import { IgnoreLists } from '../settings/IgnoreLists.jsx';
import { useFocusKeeper } from '../settings/parts.jsx';
import { SecondOpinions } from '../settings/SecondOpinions.jsx';
import { Sites } from '../settings/Sites.jsx';
import { YourData } from '../settings/YourData.jsx';

/** @param {import('../App.jsx').PageProps} props */
export function SettingsPage({ store, isShown, show }) {
  const page = useRef(/** @type {HTMLDivElement|null} */ (null));
  useFocusKeeper(page);
  return (
    <div ref={page} class="settings">
      <div>
        <Sites store={store} />
        <Collecting store={store} />
        <IgnoreLists store={store} />
        <TopicLabels store={store} />
      </div>
      <div>
        <SecondOpinions store={store} />
        <YourData store={store} isShown={isShown} show={show} />
        <Appearance store={store} />
        <Keyboard />
        <About store={store} />
      </div>
    </div>
  );
}
