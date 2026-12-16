/**
 * Picking image URLs (thumbnails, previews, avatars, banners) out of API
 * objects, across the PeerTube versions that name them differently.
 */
import { absolute } from './peertube';
import type {
  ActorImage, ActorSummary, Video, VideoChannel, VideoPlaylist,
} from './types';

/**
 * The best thumbnail URL for a width: the smallest thumbnail at least that
 * wide when the instance lists sizes (recent versions), else the classic
 * thumbnail (for cards) or preview (for backdrops).
 * @param video  the video
 * @param width  the width it will be shown at, in pixels
 */
export function thumbnailUrl(video: Video, width: number): string | null {
  const sizes = (video.thumbnails || []).filter((t) => t.width > 0 && t.fileUrl);
  if (sizes.length) {
    sizes.sort((a, b) => a.width - b.width);
    const fit = sizes.filter((t) => t.width >= width && t.width / Math.max(1, t.height) > 1.2)[0];
    if (fit) return fit.fileUrl;
    // Nothing large enough: the largest landscape one.
    const landscape = sizes.filter((t) => t.width / Math.max(1, t.height) > 1.2);
    if (landscape.length) return landscape[landscape.length - 1].fileUrl;
  }
  // thumbnailPath is small (~280–560 px wide); previewPath is large.
  return absolute(width > 600 ? video.previewPath || video.thumbnailPath : video.thumbnailPath || video.previewPath);
}

/** The smallest image of a list at least `width` wide, else the largest. */
function pickImage(images: ActorImage[] | undefined, width: number): string | null {
  const list = (images || []).slice().sort((a, b) => (a.width || 0) - (b.width || 0));
  if (!list.length) return null;
  const fit = list.filter((i) => (i.width || 0) >= width)[0] || list[list.length - 1];
  return fit.fileUrl || absolute(fit.path);
}

/** An account's or channel's avatar for a display size. */
export function avatarUrl(actor: ActorSummary, width: number): string | null {
  return pickImage(actor.avatars, width) || (actor.avatar ? absolute(actor.avatar.fileUrl || actor.avatar.path) : null);
}

/** A channel's banner for a display width. */
export function bannerUrl(channel: VideoChannel, width: number): string | null {
  return pickImage(channel.banners, width);
}

/** A playlist's thumbnail for a display width (null when it has none). */
export function playlistThumbnailUrl(p: VideoPlaylist, width: number): string | null {
  const sizes = (p.thumbnails || []).filter((t) => t.width > 0 && t.fileUrl).sort((a, b) => a.width - b.width);
  const fit = sizes.filter((t) => t.width >= width)[0] || sizes[sizes.length - 1];
  if (fit) return fit.fileUrl;
  return p.thumbnailUrl || absolute(p.thumbnailPath);
}
