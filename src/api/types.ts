/**
 * The parts of the PeerTube REST API (https://docs.joinpeertube.org/api-rest-reference.html)
 * that this app reads.
 *
 * Instances run many PeerTube versions, and fields come and go between them
 * (e.g. `thumbnails` and caption `fileUrl` are recent; `avatar` was replaced
 * by `avatars`). Anything that is not present on every supported version is
 * therefore optional, and the code reading it falls back gracefully.
 */

/** A `{ id, label }` pair, as used for categories, licences, privacy… */
export interface Constant<T extends string | number | null = number> {
  id: T;
  label: string;
}

/** One size of an avatar or banner image. */
export interface ActorImage {
  /** Path on the instance that answered, e.g. "/lazy-static/avatars/x.png". */
  path: string;
  /** Absolute URL (recent versions). */
  fileUrl?: string;
  width?: number;
  height?: number;
}

/** One size of a video thumbnail (recent versions). */
export interface Thumbnail {
  fileUrl: string;
  width: number;
  height: number;
}

/** Account or channel as embedded in a video. */
export interface ActorSummary {
  id: number;
  /** Handle without the host, e.g. "framaconf". */
  name: string;
  displayName: string;
  /** Instance the actor lives on. */
  host: string;
  url: string;
  avatars?: ActorImage[];
  /** Before PeerTube 4.2: a single image. */
  avatar?: ActorImage | null;
}

/** A video in a list (search results, trending…). */
export interface Video {
  id: number;
  uuid: string;
  shortUUID?: string;
  /** The watch page on the video's own instance (tells where it lives). */
  url?: string;
  name: string;
  /** Up to ~250 characters of the description, in Markdown. */
  truncatedDescription?: string | null;
  /** In lists of older versions: the truncated description; in details: the full text. */
  description?: string | null;
  /** Seconds; 0 for a live stream. */
  duration: number;
  views: number;
  /** People watching right now (live streams, recent versions). */
  viewers?: number;
  likes: number;
  dislikes?: number;
  isLive: boolean;
  /** True when the video belongs to the instance that answered. */
  isLocal: boolean;
  nsfw: boolean;
  /** Relative to the instance that answered. */
  thumbnailPath: string;
  previewPath: string;
  /** Every thumbnail size (recent versions). */
  thumbnails?: Thumbnail[];
  publishedAt: string;
  originallyPublishedAt?: string | null;
  category?: Constant<number | null>;
  language?: Constant<string | null>;
  /** Processing state; 1 = published (others: transcoding, waiting for live…). */
  state?: Constant;
  channel: ActorSummary;
  account: ActorSummary;
  /**
   * Where the signed-in user stopped watching, on any device (only in
   * answers to requests made with the account's token, when its watch
   * history is on).
   */
  userHistory?: { currentTime: number } | null;
}

/** One playable file of a video. */
export interface VideoFile {
  resolution: Constant;
  /** Bytes. */
  size: number;
  fileUrl: string;
  fps?: number;
  /** Separate audio/video streams (recent versions): such files can't play alone. */
  hasAudio?: boolean;
  hasVideo?: boolean;
}

/** An HLS stream of a video. */
export interface StreamingPlaylist {
  id: number;
  /** 1 = HLS. */
  type: number;
  /** The HLS master playlist. */
  playlistUrl: string;
  /** Fragmented MP4 files, one per resolution, that the playlist points into. */
  files: VideoFile[];
}

/** Everything about one video (GET /api/v1/videos/{id}). */
export interface VideoDetails extends Video {
  description?: string | null;
  support?: string | null;
  tags?: string[];
  licence?: Constant<number | null>;
  /** Progressive files ("web videos"); empty when the video is HLS-only. */
  files?: VideoFile[];
  streamingPlaylists?: StreamingPlaylist[];
  downloadEnabled?: boolean;
  /** Comments: 1 = on, 2 = off, 3 = held for review (PeerTube 6.2+). */
  commentsPolicy?: Constant;
  /** Comments on or off (before PeerTube 6.2). */
  commentsEnabled?: boolean;
}

/** A comment (in a thread list, or a reply). */
export interface VideoComment {
  id: number;
  threadId: number;
  /** HTML (already sanitised by PeerTube). */
  text: string;
  createdAt: string;
  isDeleted: boolean;
  /** Replies under this comment (thread starts only). */
  totalReplies?: number;
  /** Null for a deleted comment. */
  account: ActorSummary | null;
}

/** A comment and its replies (GET /videos/{id}/comment-threads/{threadId}). */
export interface CommentTree {
  comment: VideoComment;
  children: CommentTree[];
}

/** A subtitle track (GET /api/v1/videos/{id}/captions). */
export interface VideoCaption {
  language: Constant<string>;
  /** Relative to the instance that answered. */
  captionPath: string;
  /** Absolute URL (recent versions). */
  fileUrl?: string;
  /** Made by PeerTube's speech recognition. */
  automaticallyGenerated?: boolean;
}

/** A seek-preview sprite sheet (GET /api/v1/videos/{id}/storyboards, PeerTube 6+). */
export interface Storyboard {
  /** Absolute URL of the sprite sheet image. */
  fileUrl?: string;
  /** Relative to the instance that answered. */
  storyboardPath: string;
  totalWidth: number;
  totalHeight: number;
  /** Size of one frame in the sheet, in pixels. */
  spriteWidth: number;
  spriteHeight: number;
  /** Seconds of video per frame. */
  spriteDuration: number;
}

/** A channel (GET /api/v1/video-channels/{handle}, or in search results). */
export interface VideoChannel extends ActorSummary {
  description?: string | null;
  support?: string | null;
  followersCount: number;
  banners?: ActorImage[];
  ownerAccount?: ActorSummary;
  /** Video count (search results of recent versions). */
  videosCount?: number;
}

/** A playlist (GET /api/v1/video-playlists, a channel's playlists, search). */
export interface VideoPlaylist {
  id: number;
  uuid: string;
  shortUUID?: string;
  /** The playlist's page on its own instance (tells where it lives). */
  url?: string;
  displayName: string;
  description?: string | null;
  /** Number of videos in it. */
  videosLength: number;
  /** Relative to the instance that answered; null for a playlist without one. */
  thumbnailPath?: string | null;
  /** Sepia Search results: an absolute (proxied) URL. */
  thumbnailUrl?: string | null;
  /** Every thumbnail size (recent versions). */
  thumbnails?: Thumbnail[];
  ownerAccount?: ActorSummary;
  /** The channel it belongs to (null for a user's own playlist). */
  videoChannel?: ActorSummary | null;
  isLocal?: boolean;
  updatedAt?: string;
  /** 1 public, 2 unlisted, 3 private. */
  privacy?: Constant<number>;
  /** 1 a regular playlist, 2 the account's "Watch later". */
  type?: Constant<number>;
}

/** One entry of a playlist. The video is null when it was removed or is private. */
export interface PlaylistElement {
  id: number;
  position: number;
  /** Play only this part of the video (seconds), when set. */
  startTimestamp?: number | null;
  stopTimestamp?: number | null;
  video: Video | null;
}

/** A page of results. */
export interface ResultList<T> {
  total: number;
  data: T[];
}

/** The instance's public configuration (GET /api/v1/config), the parts used. */
export interface ServerConfig {
  serverVersion: string;
  instance: {
    name: string;
    shortDescription?: string;
    /** What the instance does with sensitive videos for visitors. */
    defaultNSFWPolicy?: 'do_not_list' | 'blur' | 'display';
    /** The instance's own logo, in several sizes (recent versions). */
    avatars?: ActorImage[];
  };
  search?: {
    remoteUri?: { users: boolean; anonymous: boolean };
  };
  live?: {
    enabled: boolean;
  };
}

/** An instance in the public directory (instances.joinpeertube.org). */
export interface DirectoryInstance {
  host: string;
  name: string;
  shortDescription?: string;
  version?: string;
  totalUsers?: number;
  totalVideos?: number;
  totalLocalVideos?: number;
  isNSFW?: boolean;
  languages?: string[];
}
