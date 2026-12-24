import { useEffect, useRef, useState } from 'preact/hooks';
import { IconButton } from '../ui.jsx';

/** Somebody has gone far when they have scrolled down by so many windows. */
const FAR = 2;

/**
 * Leads back to the top from far down.
 * @param {{ scroller: { current: HTMLElement }, onPress: () => void }} props
 */
export function ToTop({ scroller, onPress }) {
  const [isFar, setIsFar] = useState(false);
  const box = useRef(/** @type {HTMLDivElement|null} */ (null));
  useEffect(() => {
    const element = scroller.current;
    const look = () => {
      const { scrollTop, clientHeight } = element;
      if (!clientHeight) return; // another page is shown
      // It does not go away with the focus of somebody.
      setIsFar(scrollTop > FAR * clientHeight || Boolean(box.current?.contains(document.activeElement)));
    };
    element.addEventListener('scroll', look, { passive: true });
    return () => element.removeEventListener('scroll', look);
  }, [scroller]);
  return isFar ? <div ref={box} class="to-top"><IconButton icon="up" label="Back to the top" onClick={onPress} /></div> : null;
}
