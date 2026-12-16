/**
 * Video comments: reading threads and replies (public), and writing
 * comments and replies (signed in).
 */
import { getJson } from './client';
import { authed } from './auth';
import { instanceUrl, type Page } from './peertube';
import type {
  CommentTree, ResultList, VideoComment, VideoDetails,
} from './types';

/** True when the video takes comments (both the old and the new API field). */
export function commentsOpen(video: VideoDetails): boolean {
  if (video.commentsPolicy) return video.commentsPolicy.id !== 2;
  return video.commentsEnabled !== false;
}

/**
 * A page of a video's comment threads, newest first.
 * @param base  the instance the video was loaded from
 */
export function commentThreads(videoId: number, page: Page, base?: string): Promise<ResultList<VideoComment>> {
  return getJson<ResultList<VideoComment>>(`${base || instanceUrl()}/api/v1/videos/${videoId}/comment-threads`, {
    start: page.start, count: page.count, sort: '-createdAt',
  });
}

/** A thread with all its replies. */
export function commentThread(videoId: number, threadId: number, base?: string): Promise<CommentTree> {
  return getJson<CommentTree>(`${base || instanceUrl()}/api/v1/videos/${videoId}/comment-threads/${threadId}`);
}

/** Starts a new thread on a video (signed in, current instance). */
export async function postComment(videoId: number, text: string): Promise<void> {
  await authed('POST', `/videos/${videoId}/comment-threads`, { json: { text } });
}

/** Replies to a comment (signed in, current instance). */
export async function postReply(videoId: number, commentId: number, text: string): Promise<void> {
  await authed('POST', `/videos/${videoId}/comments/${commentId}`, { json: { text } });
}

/**
 * The text of a comment's HTML. It is parsed in a separate, inert document
 * (nothing in it loads or runs), and paragraphs and line breaks become new
 * lines.
 */
export function commentText(html: string): string {
  const doc = document.implementation.createHTMLDocument('');
  doc.body.innerHTML = html;
  const brs = doc.body.querySelectorAll('br');
  for (let i = 0; i < brs.length; i += 1) {
    // (replaceWith needs Chromium 54; webOS 4 has 53.)
    const parent = brs[i].parentNode;
    if (parent) parent.replaceChild(doc.createTextNode('\n'), brs[i]);
  }
  const parts: string[] = [];
  const blocks = doc.body.querySelectorAll('p');
  if (blocks.length) {
    for (let i = 0; i < blocks.length; i += 1) parts.push((blocks[i].textContent || '').trim());
  } else {
    parts.push((doc.body.textContent || '').trim());
  }
  return parts.filter((p) => !!p).join('\n\n');
}
