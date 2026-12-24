import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

/**
 * The small picture of a post (docs/DESIGN.md D-4). Nothing is shown for a post without one. It grows under the pointer
 * and with the focus, in front of the list.
 * @param {{ store: import('../store.js').Store, post: import('../view.js').PanelPost, tabIndex: number }} props
 */
export function Picture({ store, post, tabIndex }) {
  const [address, setAddress] = useState('');
  const [isGrown, setGrown] = useState(false);
  const button = useRef(/** @type {HTMLButtonElement|null} */ (null));

  // The picture may be stored a moment after its post: then the post is named as changed once more.
  useEffect(() => {
    if (address) return undefined;
    let isGone = false;
    store.preview(post.row).then((picture) => { if (picture && !isGone) setAddress(URL.createObjectURL(picture)); });
    return () => { isGone = true; };
  }, [post]);
  useEffect(() => () => URL.revokeObjectURL(address), [address]);

  if (!address) return null;
  return (
    <>
      <button
        ref={button}
        type="button"
        class="picture"
        aria-label="Image from this post"
        tabIndex={tabIndex}
        onPointerEnter={() => setGrown(true)}
        onPointerLeave={() => setGrown(false)}
        onFocus={({ currentTarget }) => setGrown(currentTarget.matches(':focus-visible'))}
        onBlur={() => setGrown(false)}
        onClick={() => setGrown(!isGrown)}
      >
        <img src={address} alt="" />
      </button>
      {isGrown && <GrownPicture address={address} beside={button} onClose={() => setGrown(false)} />}
    </>
  );
}

/** @param {{ address: string, beside: import('preact').RefObject<HTMLButtonElement|null>, onClose: () => void }} props */
function GrownPicture({ address, beside, onClose }) {
  const layer = useRef(/** @type {HTMLDivElement|null} */ (null));
  useLayoutEffect(() => {
    const element = /** @type {HTMLDivElement} */ (layer.current);
    const { top, right, bottom } = /** @type {HTMLButtonElement} */ (beside.current).getBoundingClientRect();
    const isBelow = innerHeight - bottom >= top;
    element.style[isBelow ? 'top' : 'bottom'] = `${(isBelow ? bottom : innerHeight - top) + 4}px`;
    element.style.right = `${innerWidth - right}px`;
    element.style.setProperty('--room', `${(isBelow ? innerHeight - bottom : top) - 12}px`);
    element.showPopover();

    // Over another card it would look like the picture of that one.
    document.addEventListener('scroll', onClose, { capture: true });
    const onKeyDown = (/** @type {KeyboardEvent} */ event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKeyDown, { capture: true });
    return () => {
      document.removeEventListener('scroll', onClose, { capture: true });
      document.removeEventListener('keydown', onKeyDown, { capture: true });
    };
  }, []);
  return <div ref={layer} popover="manual" class="grown-picture"><img src={address} alt="" /></div>;
}
