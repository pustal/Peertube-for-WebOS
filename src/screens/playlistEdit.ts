/**
 * Editing one of the account's playlists from the TV: rename it, change
 * who can see it, delete it, and reorder or remove its videos.
 *
 * The videos are a list to go through with Up/Down. OK on one picks it up;
 * Up and Down then carry it through the list (Channel Up/Down jump five
 * places), OK puts it down there and Back puts it back where it was. Each
 * move is one request to the instance, sent when the video is put down.
 * On a touch screen: tap a video to pick it up, tap its arrows to move it,
 * and tap it again to put it down.
 *
 * "Watch later" can't be renamed, made public or deleted (PeerTube doesn't
 * allow it), so only its videos can be reordered or removed.
 */
import { Screen } from '../ui/router';
import { clear, h, icon } from '../util/dom';
import { focus, focusFirst } from '../nav/focus';
import {
  chooseOption, confirmDialog, promptText, toast,
} from '../ui/overlay';
import { lazyImage, actorName } from '../ui/cards';
import { thumbnailUrl } from '../api/media';
import { messageOf } from '../api/client';
import {
  deletePlaylist, isWatchLater, movePlaylistElement, playlistElements, removeFromPlaylist, updatePlaylist,
  type PlaylistPrivacy,
} from '../api/account';
import type { PlaylistElement, VideoPlaylist } from '../api/types';
import { KEY, isBack } from '../util/keys';
import { formatDuration } from '../util/format';

/** Most entries shown (a TV list longer than this is hard to use anyway). */
const MAX_ENTRIES = 500;
/** Entries asked per request (the API's maximum). */
const PAGE = 100;
/** Places Channel Up/Down move a picked-up video. */
const BIG_STEP = 5;

/** What the playlist page learns when editing ends. */
export type PlaylistEditResult = { kind: 'changed'; playlist: VideoPlaylist } | { kind: 'deleted' };

/** Labels of PeerTube's privacy ids. */
const PRIVACY_LABELS: Record<PlaylistPrivacy, string> = {
  1: 'Public',
  2: 'Unlisted',
  3: 'Private',
};

/** One row of the list, kept in step with its entry. */
interface Row {
  entry: PlaylistElement;
  el: HTMLElement;
  /** The row itself: OK picks the video up. */
  handle: HTMLElement;
  number: HTMLElement;
}

/** A video that was picked up. */
interface Carried {
  row: Row;
  /** Its index when it was picked up, to put it back on Back. */
  from: number;
}

export class PlaylistEditScreen extends Screen {
  private playlist: VideoPlaylist;
  private readonly onDone: (result: PlaylistEditResult) => void;
  private readonly heading: HTMLElement;
  private readonly facts: HTMLElement;
  private readonly list: HTMLElement;
  private rows: Row[] = [];
  private carried: Carried | null = null;
  /** A request is on its way: no other change until it answers. */
  private busy = false;
  private changed = false;

  /**
   * @param playlist  one of the account's playlists, on the current instance
   * @param onDone    told about renames, moves and deletion when leaving
   */
  constructor(playlist: VideoPlaylist, onDone: (result: PlaylistEditResult) => void) {
    super();
    this.playlist = Object.assign({}, playlist);
    this.onDone = onDone;
    this.el.classList.add('screen-playlist-edit');
    this.heading = h('h1', { class: 'page-title' }, playlist.displayName);
    this.facts = h('span', { class: 'page-count' });
    this.list = h('div', { class: 'edit-list nav-group' });
    const watchLater = isWatchLater(playlist);
    this.el.appendChild(h('div', { class: 'detail-kicker' }, 'Edit playlist'));
    this.el.appendChild(h('div', { class: 'page-head' }, [this.heading, this.facts]));
    this.el.appendChild(h('div', { class: 'toolbar nav-group' }, watchLater ? [] : [
      h('div', { class: 'button focusable', onSelect: () => this.rename() }, [icon('edit'), 'Rename']),
      h('div', { class: 'button ghost focusable', onSelect: () => this.changePrivacy() }, [icon('eye'), 'Who can see it']),
      h('div', { class: 'button ghost danger focusable', onSelect: () => this.remove() }, [icon('trash'), 'Delete playlist']),
    ]));
    this.el.appendChild(h('p', { class: 'edit-help' }, [
      h('span', { class: 'only-remote' },
        'OK on a video picks it up. Up and Down move it (Channel Up and Down move it five places), OK puts it down, Back puts it back.'),
      h('span', { class: 'only-touch' },
        'Tap a video to pick it up, tap its arrows to move it, and tap it again to put it down. Back puts it back.'),
    ]));
    this.el.appendChild(this.list);
    this.drawFacts();
  }

  override mount(): void {
    this.load();
  }

  override focusDefault(): void {
    const first = this.rows[0];
    if (first) focus(first.handle);
    else focusFirst(this.el);
  }

  override destroy(): void {
    if (this.changed) this.onDone({ kind: 'changed', playlist: this.playlist });
    super.destroy();
  }

  /** While a video is carried, the D-pad, OK and Back move or drop it. */
  override onKey(e: KeyboardEvent): boolean {
    const c = this.carried;
    if (!c) return false;
    switch (e.keyCode) {
      case KEY.UP: this.carry(-1); return true;
      case KEY.DOWN: this.carry(1); return true;
      case KEY.CHANNEL_UP: this.carry(-BIG_STEP); return true;
      case KEY.CHANNEL_DOWN: this.carry(BIG_STEP); return true;
      case KEY.LEFT:
      case KEY.RIGHT: return true; // stay on the carried video
      case KEY.ENTER: this.drop(); return true;
      default:
        if (isBack(e)) {
          this.cancelCarry();
          return true;
        }
        return false;
    }
  }

  private drawFacts(): void {
    const p = this.playlist;
    const privacy = p.privacy ? p.privacy.label : '';
    this.facts.textContent = [privacy, `${this.rows.length || p.videosLength} videos`].filter((s) => !!s).join(' · ');
  }

  /** Loads every entry (up to MAX_ENTRIES). */
  private async load(): Promise<void> {
    this.list.appendChild(h('div', { class: 'grid-empty' }, 'Loading the videos…'));
    try {
      let entries: PlaylistElement[] = [];
      let total = Infinity;
      for (let start = 0; start < Math.min(total, MAX_ENTRIES); start += PAGE) {
        // eslint-disable-next-line no-await-in-loop
        const page = await playlistElements(this.playlist.id, { start, count: PAGE });
        total = page.total;
        entries = entries.concat(page.data || []);
        if (!page.data || !page.data.length) break;
      }
      if (this.destroyed) return;
      clear(this.list);
      entries.sort((a, b) => a.position - b.position);
      this.rows = entries.slice(0, MAX_ENTRIES).map((e) => this.row(e));
      this.rows.forEach((r) => this.list.appendChild(r.el));
      this.renumber();
      this.drawFacts();
      if (!this.rows.length) {
        this.list.appendChild(h('div', { class: 'grid-empty' }, 'This playlist is empty. Add videos with Save on a video’s page.'));
      } else if (total > MAX_ENTRIES) {
        this.list.appendChild(h('div', { class: 'grid-empty' }, `Only the first ${MAX_ENTRIES} videos can be edited here.`));
      }
      if (this.isTop() && this.rows.length) focus(this.rows[0].handle);
    } catch (err: unknown) {
      if (this.destroyed) return;
      clear(this.list);
      this.list.appendChild(h('div', { class: 'grid-empty' }, `Couldn't load the videos: ${messageOf(err)}`));
    }
  }

  /** One entry: its number, thumbnail, title and a Remove button. */
  private row(entry: PlaylistElement): Row {
    const v = entry.video;
    // Filled in below; the handlers only run after that.
    // eslint-disable-next-line prefer-const
    let row: Row;
    const number = h('span', { class: 'edit-number' });
    const thumb = v ? lazyImage(thumbnailUrl(v, 320), 320) : icon('info');
    const handle = h('div', { class: 'edit-handle focusable', onSelect: () => this.pickUp(row) }, [
      number,
      h('span', { class: 'edit-thumb' }, thumb),
      h('span', { class: 'edit-copy' }, [
        h('span', { class: 'edit-title' }, v ? v.name : 'Unavailable video'),
        h('span', { class: 'edit-sub' }, v ? `${actorName(v.channel)} · ${v.isLive ? 'Live' : formatDuration(v.duration)}` : 'Removed or made private by its owner'),
      ]),
      h('span', { class: 'edit-carry-hint' }, [this.arrow('up', -1), this.arrow('down', 1)]),
    ]);
    const removeButton = h('div', { class: 'button ghost edit-remove focusable', onSelect: () => this.removeEntry(row) }, [icon('trash'), 'Remove']);
    const el = h('div', { class: 'edit-row nav-group', 'data-no-memory': true }, [handle, removeButton]);
    row = {
      entry, el, handle, number,
    };
    return row;
  }

  /** Writes each row's place (1-based) and keeps entry positions in step. */
  private renumber(): void {
    this.rows.forEach((r, i) => {
      r.entry.position = i + 1;
      r.number.textContent = String(i + 1);
    });
  }

  /**
   * One of the arrows shown on the carried video: tapping it moves the video
   * (with a remote they are only a hint; Up and Down do the moving).
   */
  private arrow(name: 'up' | 'down', step: -1 | 1): HTMLElement {
    const el = icon(name);
    el.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation(); // not a tap on the row, which would put it down
      if (this.carried) this.carry(step);
    });
    return el;
  }

  /** OK (or a tap) on a video: picks it up, or puts the carried one down. */
  private pickUp(row: Row): void {
    if (this.carried) {
      if (this.carried.row === row) this.drop();
      return;
    }
    if (this.busy || this.rows.length < 2) return;
    this.carried = { row, from: this.rows.indexOf(row) };
    row.el.classList.add('carried');
    this.el.classList.add('carrying');
  }

  /** Moves the carried video `step` places (negative = up), within the list. */
  private carry(step: number): void {
    const c = this.carried;
    if (!c) return;
    const at = this.rows.indexOf(c.row);
    const to = Math.max(0, Math.min(this.rows.length - 1, at + step));
    if (to === at) return;
    this.placeRow(c.row, to);
  }

  /** Moves a row to an index, in the list and on screen. */
  private placeRow(row: Row, to: number): void {
    const at = this.rows.indexOf(row);
    this.rows.splice(at, 1);
    this.rows.splice(to, 0, row);
    // Before the row that now follows it, or right after the one before it
    // (a note may follow the last row).
    const next = this.rows[to + 1];
    const prev = this.rows[to - 1];
    if (next) this.list.insertBefore(row.el, next.el);
    else if (prev) this.list.insertBefore(row.el, prev.el.nextSibling);
    this.renumber();
    focus(row.handle);
  }

  private endCarry(): void {
    const c = this.carried;
    if (c) c.row.el.classList.remove('carried');
    this.carried = null;
    this.el.classList.remove('carrying');
  }

  /** Back while carrying: the video goes back where it was. */
  private cancelCarry(): void {
    const c = this.carried;
    if (!c) return;
    this.placeRow(c.row, c.from);
    this.endCarry();
  }

  /** OK while carrying: tells the instance about the move. */
  private async drop(): Promise<void> {
    const c = this.carried;
    if (!c) return;
    const to = this.rows.indexOf(c.row);
    this.endCarry();
    if (to === c.from) return;
    // Positions are 1-based and counted before the move.
    const from = c.from + 1;
    const insertAfter = to < c.from ? to : to + 1;
    this.busy = true;
    try {
      await movePlaylistElement(this.playlist.id, from, insertAfter);
      this.changed = true;
    } catch (err: unknown) {
      toast(`Couldn't move the video: ${messageOf(err)}`, 'error');
      if (!this.destroyed) this.placeRow(c.row, c.from);
    } finally {
      this.busy = false;
    }
  }

  /** Remove: takes an entry out of the playlist, after asking. */
  private async removeEntry(row: Row): Promise<void> {
    if (this.busy) return;
    const name = row.entry.video ? row.entry.video.name : 'this unavailable video';
    const ok = await confirmDialog({ title: 'Remove from the playlist?', message: name, confirm: 'Remove' });
    if (!ok) return;
    this.busy = true;
    try {
      await removeFromPlaylist(this.playlist.id, row.entry.id);
      this.changed = true;
      const at = this.rows.indexOf(row);
      this.rows.splice(at, 1);
      this.list.removeChild(row.el);
      this.renumber();
      this.playlist.videosLength = Math.max(0, (this.playlist.videosLength || 1) - 1);
      this.drawFacts();
      const next = this.rows[Math.min(at, this.rows.length - 1)];
      if (next) focus(next.handle);
      else focusFirst(this.el);
      toast('Removed from the playlist');
    } catch (err: unknown) {
      toast(`Couldn't remove the video: ${messageOf(err)}`, 'error');
    } finally {
      this.busy = false;
    }
  }

  private async rename(): Promise<void> {
    if (this.busy) return;
    const name = await promptText({
      title: 'Rename the playlist', value: this.playlist.displayName, placeholder: 'Playlist name', confirm: 'Rename',
    });
    if (name === undefined) return;
    const clean = name.trim();
    if (!clean || clean === this.playlist.displayName) return;
    this.busy = true;
    try {
      await updatePlaylist(this.playlist, { displayName: clean });
      this.playlist.displayName = clean;
      this.heading.textContent = clean;
      this.changed = true;
      toast('Playlist renamed');
    } catch (err: unknown) {
      toast(`Couldn't rename the playlist: ${messageOf(err)}`, 'error');
    } finally {
      this.busy = false;
    }
  }

  private async changePrivacy(): Promise<void> {
    if (this.busy) return;
    const current = this.playlist.privacy ? this.playlist.privacy.id : 3;
    const privacy = await chooseOption<PlaylistPrivacy>({
      title: 'Who can see it?',
      options: [
        { label: 'Only me (private)', value: 3 },
        { label: 'Anyone with the link (unlisted)', value: 2 },
        { label: 'Everyone (public, on your channel)', value: 1 },
      ],
      selected: current === 1 || current === 2 ? current : 3,
    });
    if (privacy === undefined || privacy === current) return;
    this.busy = true;
    try {
      await updatePlaylist(this.playlist, { privacy });
      this.playlist.privacy = { id: privacy, label: PRIVACY_LABELS[privacy] };
      this.changed = true;
      this.drawFacts();
      toast(`The playlist is now ${PRIVACY_LABELS[privacy].toLowerCase()}`);
    } catch (err: unknown) {
      toast(`Couldn't change who can see it: ${messageOf(err)}`, 'error');
    } finally {
      this.busy = false;
    }
  }

  /** Delete playlist: after asking, deletes it and leaves the screen. */
  private async remove(): Promise<void> {
    if (this.busy) return;
    const ok = await confirmDialog({
      title: 'Delete this playlist?',
      message: `“${this.playlist.displayName}” is deleted from your account for good. The videos in it aren’t affected.`,
      confirm: 'Delete',
    });
    if (!ok) return;
    this.busy = true;
    try {
      await deletePlaylist(this.playlist.id);
    } catch (err: unknown) {
      toast(`Couldn't delete the playlist: ${messageOf(err)}`, 'error');
      this.busy = false;
      return;
    }
    this.changed = false; // the result below replaces "changed"
    this.onDone({ kind: 'deleted' });
    toast('Playlist deleted');
    if (this.router) this.router.back();
  }
}
