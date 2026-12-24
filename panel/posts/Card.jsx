/**
 * One post. It is drawn again only when something it shows has changed.
 *
 * Tab goes through the controls of the card that is a Tab stop (List.jsx). The keys of a card work while the card or
 * one of its controls has the focus; Enter and Space on a control belong to the control.
 */
import { Component, createRef } from 'preact';
import { TOPICS, topicName } from '../../lib/matching/topics.js';
import { isShortened, MAXIMUM_TEXT } from '../../lib/text.js';
import { count, counted, fullDate, siteColour, siteName } from '../format.js';
import { Icon, IconButton, Menu } from '../ui.jsx';
import { authorToChoose } from '../view.js';
import { copyLink, removePost, setTopic, switchFavourite, switchIgnored, switchKept } from './actions.js';
import { headlineOf } from './headline.js';
import { insideSentence } from './people.js';
import { Picture } from './Picture.jsx';

/** @typedef {import('./facts.js').Chip} Chip */

/**
 * @typedef {object} CardProps
 * @property {import('../store.js').Store} store
 * @property {import('./actions.js').ListPage} page
 * @property {import('./items.js').PostItem} item
 * @property {import('./facts.js').CardFacts} facts
 * @property {string} time       since it was collected
 * @property {boolean} isOpen    all of its text is shown
 * @property {boolean} isStop    Tab leads to it
 * @property {() => void} onToggle
 */
/** `isCut`: the text goes on. `cutChips`: for every line of chips, how many of those that are drawn cannot be seen. @typedef {{ isCut: boolean, cutChips: number[] }} CardState */

/** A closed card draws so many prompts at most: a post can match all fifty, and one line is all it shows. */
const MOST_CHIPS = 6;

/** @extends {Component<CardProps, CardState>} */
export class Card extends Component {
  /** @param {CardProps} props */
  constructor(props) {
    super(props);
    /** @type {CardState} */
    this.state = { isCut: false, cutChips: [] };
    this.card = /** @type {{ current: HTMLElement }} */ (/** @type {unknown} */ (createRef()));
    this.link = /** @type {import('preact').RefObject<HTMLAnchorElement>} */ (createRef());
    /** Whether the card has shown its focus ring. With the next key the browser shows it in any case. */
    this.hasRing = false;
  }

  /** @param {CardProps} next @param {CardState} state */
  shouldComponentUpdate(next, state) {
    const { item, facts, time, isOpen, isStop } = this.props;
    return state !== this.state || next.item.post !== item.post || next.time !== time || next.isOpen !== isOpen || next.isStop !== isStop
      || (isStop && (next.item.number !== item.number || next.item.of !== item.of)) || JSON.stringify(next.facts) !== JSON.stringify(facts);
  }

  componentDidMount() {
    this.observer = new ResizeObserver(this.measure);
    this.observer.observe(this.card.current);
  }

  componentDidUpdate() {
    this.measure();
  }

  componentWillUnmount() {
    this.observer?.disconnect();
  }

  /** Finds out what does not fit into a closed card. */
  measure = () => {
    if (this.props.isOpen) return;
    const box = /** @type {HTMLElement} */ (this.card.current.querySelector('.text-box'));
    const isCut = /** @type {HTMLElement} */ (box.firstElementChild).offsetHeight > box.clientHeight;
    const cutChips = [...this.card.current.querySelectorAll('.chips')].map(({ children }) => {
      const chips = /** @type {HTMLElement[]} */ ([...children]);
      return chips.filter((chip) => chip.offsetTop > chips[0].offsetTop).length;
    });
    if (isCut !== this.state.isCut || cutChips.join() !== this.state.cutChips.join()) this.setState({ isCut, cutChips });
  };

  /** Whether there is more to show, or less. */
  get canToggle() {
    const { isOpen, facts: { possible, matches } } = this.props;
    return isOpen || this.state.isCut || this.state.cutChips.some(Boolean) || Math.max(possible.length, matches.length) > MOST_CHIPS;
  }

  noteRing = () => {
    this.hasRing = this.card.current.matches(':focus-visible');
  };

  /** @param {import('preact').TargetedKeyboardEvent<HTMLElement>} event */
  onKeyDown = (event) => {
    const hadRing = this.hasRing;
    this.noteRing();
    const { store, page, item: { post }, isOpen } = this.props;
    const card = event.currentTarget;
    const isOnCard = event.target === card;
    const isCommand = event.ctrlKey || event.metaKey;
    let act;
    if (event.key === 'Enter' && isCommand) act = () => this.link.current?.click();
    else if (isCommand || event.altKey || event.shiftKey) return;
    else if (event.key === 'Delete') act = () => removePost(store, page, post);
    else if (event.key === 'Enter' && isOnCard) {
      act = () => {
        if (this.canToggle) this.props.onToggle();
        page.say(!this.canToggle ? 'There is no more to show.' : isOpen ? 'Shown in short.' : 'Shown in full.');
      };
    // Without its focus ring somebody has only clicked on it, and Space scrolls on, as on any page.
    } else if (event.key === ' ' && isOnCard && hadRing) act = () => switchFavourite(store, page, post);
    else if (event.key === 'Escape' && !isOnCard) act = () => card.focus({ preventScroll: true });
    else return;
    event.preventDefault();
    if (!event.repeat) act();
  };

  /** @param {string} picked */
  onMore = (picked) => {
    const { store, page, item: { post }, facts } = this.props;
    if (picked === 'open') this.link.current?.click();
    else if (picked === 'copy') copyLink(store, post.url);
    else if (picked === 'keep') switchKept(store, page, post);
    else switchIgnored(store, page, /** @type {import('./facts.js').Ignorable} */ (facts.ignorables.find(({ list }) => list === picked)));
  };

  // `''` must not stand among the children: Preact would write it into the page again at every drawing. Only the card
  // Tab leads to says which one it is: the numbers of all the others would change with every new post.
  /** @param {CardProps} props @param {CardState} state */
  render({ store, page, item: { post, number, of }, facts, time, isOpen, isStop, onToggle }, { isCut, cutChips }) {
    const tabIndex = isStop ? 0 : -1;
    const site = siteName(post.site);
    const topic = facts.topic === null ? 'No topic' : topicName(facts.topic);
    const headline = headlineOf(post.text);
    const text = isOpen ? post.text : post.text.replace(/\n{2,}/g, '\n');
    return (
      <article
        ref={this.card}
        class={`card${isOpen ? ' is-open' : ''}`}
        tabIndex={tabIndex}
        aria-label={post.author ? `Post by ${insideSentence(post.author)} on ${site}` : `Post on ${site}`}
        aria-describedby={`text-${post.row}`}
        aria-posinset={isStop ? number : undefined}
        aria-setsize={isStop ? of : undefined}
        onFocus={this.noteRing}
        onKeyDown={this.onKeyDown}
      >
        <div class="card-head">
          <span class="mark" style={{ background: siteColour(post.site) }} aria-hidden="true">{site[0].toUpperCase()}</span>
          <div class="byline">
            {post.author !== '' && <button type="button" class="author" dir="auto" title={`Only posts by ${insideSentence(post.author)}`} tabIndex={tabIndex} onClick={() => store.choose({ author: authorToChoose(store.study, facts.author) })}>{post.author}</button>}
            <div class="source">
              {post.url
                ? <a ref={this.link} class="site" href={post.url} target="_blank" rel="noreferrer" title={`Open the post on ${post.site} (Ctrl+Enter)`} tabIndex={tabIndex}><span>{site}</span><Icon name="external" size={11} /></a>
                : <span class="site"><span>{site}</span></span>}
              <time dateTime={new Date(post.at).toISOString()} title={`Collected ${fullDate(post.at)}`}>{time}</time>
              {post.ad && <span class="promoted">Promoted</span>}
              {post.kept && <span class="kept" title="Kept by you, whatever your prompts are"><Icon name="kept" size={12} filled /><span class="visually-hidden">Kept</span></span>}
            </div>
          </div>
          <div class="card-actions">
            <IconButton icon="heart" label="Favourite" title="Favourite (Space)" filled={post.favourite} aria-pressed={post.favourite} tabIndex={tabIndex} onClick={() => switchFavourite(store, page, post)} />
            <IconButton icon="trash" label="Remove" title="Remove (Delete)" tabIndex={tabIndex} onClick={() => removePost(store, page, post)} />
            <Menu label="More actions" tabIndex={tabIndex} items={moreItems(post, facts)} onPick={this.onMore}><Icon name="more" /></Menu>
          </div>
        </div>
        <div class="card-main">
          <div class="text-box">
            <div id={`text-${post.row}`} class="text" dir="auto">{headline !== '' && <b class="headline">{headline}</b>}{text.slice(headline.length)}</div>
            {isOpen && isShortened(post.text) && <p class="quiet">Only the first {count(MAXIMUM_TEXT)} characters of a post are kept.</p>}
            {(isCut || isOpen) && <button type="button" class="show-more" aria-expanded={isOpen} tabIndex={tabIndex} onClick={onToggle}>{isOpen ? 'Show less' : 'Show more'}</button>}
          </div>
          <Picture store={store} post={post} tabIndex={tabIndex} />
        </div>
        <div class="card-foot">
          {facts.possible.length > 0 && <span>Possible match for</span>}
          {[facts.possible, facts.matches].filter((chips) => chips.length).map((chips, line) => {
            const drawn = isOpen ? chips : chips.slice(0, MOST_CHIPS);
            const hidden = isOpen ? 0 : chips.length - drawn.length + (cutChips[line] ?? 0);
            const more = counted(hidden, 'more prompt');
            return (
              <div key={line} class="chip-line">
                {line > 0 && <span>Matches</span>}
                <div class="chips">{drawn.map((chip) => <PromptChip key={chip.id} {...chip} />)}</div>
                {hidden > 0 && <button type="button" class="more-chips" aria-label={more} title={more} tabIndex={tabIndex} onClick={onToggle}>+{hidden}</button>}
              </div>
            );
          })}
          {facts.why !== '' && <span>{facts.why}</span>}
          <Menu class="topic" label={`Topic: ${topic}${post.topic ? ', chosen by you' : ''}`} tabIndex={tabIndex} items={topicItems(post, facts)} onPick={(picked) => setTopic(store, page, post, picked || null)}>
            <span>{topic}</span><Icon name="down" size={12} />
          </Menu>
        </div>
      </article>
    );
  }
}

/** Only the chosen prompt has a bar, on a scale from 0 to 100: other strengths must not be compared by eye. @param {Chip} chip */
const PromptChip = ({ name, colour, strength, isChosen, onlySorts }) => (
  <span class={`chip${isChosen ? ' is-chosen' : ''}`} style={{ '--colour': colour }} title={`${name}: match strength ${strength} of 100${onlySorts ? '. This prompt only sorts what others collect.' : ''}`}>
    <span class="prompt-dot" />
    <span class="chip-name">{name}</span>
    <b>{strength}</b>
    {onlySorts && <span class="only-sorts">only sorts</span>}
    {isChosen && <span class="strength-bar"><span style={{ width: `${strength}%` }} /></span>}
  </span>
);

/** @param {import('../view.js').PanelPost} post @param {import('./facts.js').CardFacts} facts @returns {import('../ui.jsx').MenuItem[]} */
const moreItems = (post, { ignorables }) => [
  ...(post.url ? [{ id: 'open', label: 'Open the post' }, { id: 'copy', label: 'Copy link' }] : []),
  { id: 'keep', label: post.kept ? 'Stop keeping this post' : 'Keep this post, whatever my prompts are' },
  ...ignorables.map(({ list, name, isIgnored }, i) => ({ id: list, label: `${isIgnored ? 'Stop ignoring' : 'Ignore'} ${name}`, separated: i === 0 }))
];

/** @param {import('../view.js').PanelPost} post @param {import('./facts.js').CardFacts} facts @returns {import('../ui.jsx').MenuItem[]} */
const topicItems = (post, { hiddenTopics }) => [
  { id: '', label: 'Automatic', checked: post.topic === null },
  ...TOPICS.filter(({ id }) => id === post.topic || !hiddenTopics.includes(id)).map(({ id, name }, i) => ({ id, label: name, checked: id === post.topic, separated: i === 0 }))
];
