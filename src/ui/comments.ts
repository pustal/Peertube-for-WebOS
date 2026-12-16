/**
 * The comments panel of a video: threads newest first, their replies on
 * demand, and (signed in) writing a comment or a reply.
 *
 * Every comment is a stop for the highlight, so Up/Down scroll through the
 * list with the remote. OK on a thread shows or hides its replies.
 */
import { clear, h, icon } from '../util/dom';
import { focus } from '../nav/focus';
import { openModal, promptText, toast } from './overlay';
import {
  commentText, commentThread, commentThreads, postComment, postReply,
} from '../api/comments';
import { isSignedIn } from '../api/auth';
import { instanceUrl } from '../api/peertube';
import { messageOf } from '../api/client';
import type { CommentTree, VideoComment, VideoDetails } from '../api/types';
import { actorName } from './cards';
import { timeAgo } from '../util/format';

/** Threads loaded per page. */
const PAGE = 20;

/**
 * Opens the panel.
 * @param video  the video (its id must be the one on `base`)
 * @param base   the instance the video was loaded from
 */
export function openComments(video: VideoDetails, base: string): void {
  // Writing needs an account on the instance that has the video.
  const canWrite = isSignedIn() && base === instanceUrl();
  const list = h('div', { class: 'comment-list scroll-y' });
  const title = h('h2', { class: 'menu-title' }, 'Comments');
  const panel = h('div', { class: 'menu-panel comments-panel' }, [title, list]);
  openModal(panel, { side: true });

  let loaded = 0;
  let total = 0;
  const moreItem = h('div', { class: 'comment-more focusable', onSelect: () => loadPage() }, 'Show more comments');

  /** Draws one comment (a thread start or a reply). */
  const commentEl = (c: VideoComment, reply: boolean, onSelect?: () => void): HTMLElement => {
    const author = c.account ? actorName(c.account) : 'Deleted account';
    const host = c.account ? c.account.host : '';
    return h('div', { class: `comment focusable${reply ? ' reply' : ''}`, onSelect }, [
      h('div', { class: 'comment-meta' }, [
        h('span', { class: 'comment-author' }, author),
        host ? h('span', null, host) : null,
        h('span', null, timeAgo(c.createdAt)),
      ]),
      h('div', { class: 'comment-text' }, c.isDeleted ? 'This comment was deleted.' : commentText(c.text)),
    ]);
  };

  /** Shows or hides a thread's replies under it. */
  const toggleReplies = async (thread: VideoComment, el: HTMLElement): Promise<void> => {
    const shown = el.nextElementSibling && el.nextElementSibling.classList.contains('replies') ? el.nextElementSibling : null;
    if (shown) {
      list.removeChild(shown);
      return;
    }
    const box = h('div', { class: 'replies' });
    if (thread.totalReplies) {
      box.appendChild(h('div', { class: 'comment-note' }, 'Loading replies…'));
      list.insertBefore(box, el.nextSibling);
      try {
        const tree = await commentThread(video.id, thread.id, base);
        clear(box);
        const add = (nodes: CommentTree[]): void => {
          for (const n of nodes) {
            box.appendChild(commentEl(n.comment, true, canWrite ? () => reply(n.comment) : undefined));
            add(n.children);
          }
        };
        add(tree.children);
      } catch (err: unknown) {
        clear(box);
        box.appendChild(h('div', { class: 'comment-note' }, `Couldn't load the replies: ${messageOf(err)}`));
      }
    } else {
      list.insertBefore(box, el.nextSibling);
    }
    if (canWrite) {
      box.appendChild(h('div', { class: 'comment-more reply focusable', onSelect: () => reply(thread) }, [icon('plus'), 'Reply…']));
    }
    const first = box.querySelector<HTMLElement>('.focusable');
    if (first) focus(first);
  };

  /** Asks for a reply to a comment and sends it. */
  const reply = async (to: VideoComment): Promise<void> => {
    const text = await promptText({ title: `Reply to ${to.account ? actorName(to.account) : 'this comment'}`, placeholder: 'Your reply', confirm: 'Send' });
    if (!text || !text.trim()) return;
    try {
      await postReply(video.id, to.id, text.trim());
      toast('Reply sent');
    } catch (err: unknown) {
      toast(`Couldn't send the reply: ${messageOf(err)}`, 'error');
    }
  };

  /** Asks for a new comment and sends it, then reloads the list. */
  const write = async (): Promise<void> => {
    const text = await promptText({ title: 'Write a comment', placeholder: 'Your comment', confirm: 'Send' });
    if (!text || !text.trim()) return;
    try {
      await postComment(video.id, text.trim());
      toast('Comment sent');
      restart();
    } catch (err: unknown) {
      toast(`Couldn't send the comment: ${messageOf(err)}`, 'error');
    }
  };

  /** Loads the next page of threads. */
  const loadPage = async (): Promise<void> => {
    if (moreItem.parentNode) list.removeChild(moreItem);
    const note = h('div', { class: 'comment-note' }, 'Loading comments…');
    list.appendChild(note);
    try {
      const res = await commentThreads(video.id, { start: loaded, count: PAGE }, base);
      list.removeChild(note);
      total = res.total;
      title.textContent = total ? `Comments (${total})` : 'Comments';
      const firstNew = list.children.length;
      for (const c of res.data) {
        const el: HTMLElement = commentEl(c, false, () => toggleReplies(c, el));
        if (c.totalReplies) el.appendChild(h('div', { class: 'comment-replies' }, `${c.totalReplies} ${c.totalReplies === 1 ? 'reply' : 'replies'} · OK to show`));
        list.appendChild(el);
      }
      loaded += res.data.length;
      if (!loaded) list.appendChild(h('div', { class: 'comment-note' }, 'No comments yet.'));
      if (loaded < total && res.data.length) list.appendChild(moreItem);
      const next = list.children[firstNew];
      if (next instanceof HTMLElement && next.classList.contains('focusable')) focus(next);
    } catch (err: unknown) {
      note.textContent = `Couldn't load the comments: ${messageOf(err)}`;
    }
  };

  /** Empties the list and loads it again from the start. */
  const restart = (): void => {
    clear(list);
    loaded = 0;
    if (canWrite) list.appendChild(h('div', { class: 'comment-more focusable', onSelect: () => write() }, [icon('plus'), 'Write a comment…']));
    const first = list.querySelector<HTMLElement>('.focusable');
    if (first) focus(first);
    loadPage();
  };

  restart();
}
