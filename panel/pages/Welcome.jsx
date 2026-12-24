import { Button } from '../ui.jsx';

/** @param {{ store: import('../store.js').Store }} props */
export const Welcome = ({ store }) => <main class="page"><Button kind="primary" onClick={() => store.change({ type: 'set', name: 'hasStarted', value: true })}>Start collecting</Button></main>;
