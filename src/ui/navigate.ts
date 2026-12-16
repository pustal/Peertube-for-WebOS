/**
 * Indirection between screens: any screen can open "the screen for this
 * video" without importing every other screen (which would create import
 * cycles). main.ts registers the factories at startup.
 */
import type { ActorSummary, Video, VideoPlaylist } from '../api/types';
import type { Router, Screen } from './router';

/** Sidebar sections. */
export type SectionId = 'home' | 'search' | 'following' | 'notifications' | 'videos' | 'live' | 'settings';

/** What each kind of detail screen is opened with. */
export interface Routes {
  /** The video page. */
  video: Video;
  /** The video page with its comments open (from a comment notification). */
  videoComments: Video;
  /** A channel page. */
  channel: ActorSummary;
  /** A playlist page. */
  playlist: VideoPlaylist;
  /**
   * The player, starting at `start` seconds. `base` is the instance the
   * video was loaded from, when not the current one (captions and seek
   * previews are asked of it too).
   */
  player: PlayerRoute;
}

/** A list of videos played one after another (a playlist's Play all). */
export interface PlayQueue {
  videos: Video[];
  /** Name shown in the player, e.g. the playlist's. */
  title: string;
  /** Instance the videos were listed by (they are loaded from there). */
  base?: string;
}

/** What the player is opened with. */
export interface PlayerRoute {
  video: Video;
  /** Seconds to start at. */
  start: number;
  /** The instance the video was loaded from, when not the current one. */
  base?: string;
  /** Play this list in order; `video` is `queue.videos[queueIndex]`. */
  queue?: PlayQueue;
  queueIndex?: number;
}

/** Builds the screen for each route. */
export type RouteFactories = { [K in keyof Routes]: (arg: Routes[K]) => Screen };
/** Builds the root screen of each section. */
export type SectionFactories = Record<SectionId, () => Screen>;

let router: Router | null = null;
let routes: RouteFactories | null = null;
let sections: SectionFactories | null = null;

/** Registers the router and the screen factories. */
export function registerNavigation(r: Router, routeFactories: RouteFactories, sectionFactories: SectionFactories): void {
  router = r;
  routes = routeFactories;
  sections = sectionFactories;
}

/** Opens a detail screen on top of the current one. */
export function openItem<K extends keyof Routes>(kind: K, arg: Routes[K]): void {
  if (!routes || !router) return;
  const make = routes[kind] as (a: Routes[K]) => Screen;
  router.push(make(arg));
}

/** Opens a top-level section (sidebar), resetting the stack. */
export function openSection(id: SectionId): void {
  if (!sections || !router) return;
  router.reset(sections[id]());
}
