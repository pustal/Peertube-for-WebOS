/**
 * Seek previews: the small frames shown above the timeline while seeking.
 *
 * PeerTube 6 and newer make a "storyboard" for each video: one JPEG sprite
 * sheet holding a frame every `spriteDuration` seconds, laid out in rows.
 * The sheet is downloaded once when the player opens and kept in memory only
 * (an object URL), never in storage. Older instances have none; the player
 * then shows just the time.
 */
import { absolute, getStoryboards } from '../api/peertube';
import type { Storyboard } from '../api/types';

/** Frames are drawn this much larger than stored (they are ~192 px wide). */
const SCALE = 1.6;

export class SeekPreview {
  private board: Storyboard | null = null;
  private objectUrl: string | null = null;
  private destroyed = false;

  /**
   * Starts loading the storyboard of a video.
   * @param uuid  the video
   * @param base  the instance the video was loaded from
   */
  load(uuid: string, base: string): void {
    getStoryboards(uuid, base)
      .then(async (boards) => {
        const board = boards.filter((b) => b.spriteDuration > 0 && b.spriteWidth > 0)[0];
        if (!board || this.destroyed) return;
        const url = board.fileUrl || absolute(board.storyboardPath, base);
        if (!url) return;
        const res = await fetch(url, { cache: 'no-store', credentials: 'omit' });
        if (!res.ok) return;
        const blob = await res.blob();
        if (this.destroyed) return;
        this.objectUrl = URL.createObjectURL(blob);
        this.board = board;
      })
      .catch(() => { /* no previews: the time alone is shown */ });
  }

  /** True once frames can be shown. */
  get ready(): boolean {
    return !!this.board && !!this.objectUrl;
  }

  /**
   * Shows the frame for a time in an element.
   * @returns false when there is no frame to show
   */
  apply(el: HTMLElement, seconds: number): boolean {
    const b = this.board;
    if (!b || !this.objectUrl) return false;
    const columns = Math.max(1, Math.floor(b.totalWidth / b.spriteWidth));
    const rows = Math.max(1, Math.floor(b.totalHeight / b.spriteHeight));
    const index = Math.min(columns * rows - 1, Math.max(0, Math.floor(seconds / b.spriteDuration)));
    const x = (index % columns) * b.spriteWidth;
    const y = Math.floor(index / columns) * b.spriteHeight;
    el.style.width = `${b.spriteWidth * SCALE}px`;
    el.style.height = `${b.spriteHeight * SCALE}px`;
    el.style.backgroundImage = `url("${this.objectUrl}")`;
    el.style.backgroundSize = `${b.totalWidth * SCALE}px ${b.totalHeight * SCALE}px`;
    el.style.backgroundPosition = `${-x * SCALE}px ${-y * SCALE}px`;
    return true;
  }

  /** Frees the sprite sheet. */
  destroy(): void {
    this.destroyed = true;
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
    this.board = null;
  }
}
