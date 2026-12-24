/** Where the focus goes when the element that has it leaves the page. */
import { useLayoutEffect, useRef } from 'preact/hooks';

/** How long an element is waited for, in milliseconds. A page that is not shown must not take the focus when it is opened later. */
const PATIENCE = 1000;

/** The box with the words of a prompt that is being written. @param {string} id of the prompt, or NEW */
export const fieldId = (id) => `prompt-words-${id}`;
/** @param {string} id of a prompt in the list */
export const editButtonId = (id) => `prompt-edit-${id}`;

/** @returns {(...elementIds: string[]) => void} gives the focus to the first of these elements that is on the page, as soon as one is */
export function useFocusLater() {
  const awaited = useRef(/** @type {string[]} */ ([]));
  useLayoutEffect(() => {
    const element = awaited.current.map((id) => document.getElementById(id)).find(Boolean);
    if (!element) return;
    awaited.current = [];
    element.focus();
  });
  return (...elementIds) => {
    awaited.current = elementIds;
    setTimeout(() => {
      if (awaited.current === elementIds) awaited.current = [];
    }, PATIENCE);
  };
}
