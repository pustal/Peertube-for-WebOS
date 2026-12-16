/**
 * "Save" on the video page: adds the video to one of the account's
 * playlists, takes it out of one it is in, or makes a new playlist for it.
 */
import {
  chooseOption, promptText, toast, type Option,
} from './overlay';
import {
  addToPlaylist, createPlaylist, myPlaylists, playlistsWith, removeFromPlaylist, type PlaylistPrivacy,
} from '../api/account';
import { messageOf } from '../api/client';
import type { VideoPlaylist } from '../api/types';

/** How many of the account's playlists are offered. */
const PLAYLIST_LIMIT = 100;

/** A choice in the menu: a playlist's id, or "new". */
type Choice = number | 'new';

/**
 * Opens the menu for a video.
 * @param videoId  the video's id on the current instance
 */
export async function saveToPlaylist(videoId: number): Promise<void> {
  let playlists: VideoPlaylist[];
  let inPlaylists: Record<number, number>;
  try {
    const [list, found] = await Promise.all([myPlaylists({ start: 0, count: PLAYLIST_LIMIT }), playlistsWith(videoId)]);
    playlists = list.data;
    inPlaylists = found;
  } catch (err: unknown) {
    toast(`Couldn't load your playlists: ${messageOf(err)}`, 'error');
    return;
  }
  const options: Array<Option<Choice>> = [{ label: 'New playlist…', value: 'new' }];
  for (const p of playlists) {
    options.push({
      label: p.displayName,
      value: p.id,
      hint: inPlaylists[p.id] !== undefined ? 'Saved · OK removes' : `${p.videosLength} videos`,
    });
  }
  const choice = await chooseOption<Choice>({ title: 'Save to a playlist', options });
  if (choice === undefined) return;
  try {
    if (choice === 'new') {
      await newPlaylistWith(videoId);
      return;
    }
    const playlist = playlists.filter((p) => p.id === choice)[0];
    const name = playlist ? playlist.displayName : 'the playlist';
    const element = inPlaylists[choice];
    if (element !== undefined) {
      await removeFromPlaylist(choice, element);
      toast(`Removed from ${name}`);
    } else {
      await addToPlaylist(choice, videoId);
      toast(`Saved to ${name}`);
    }
  } catch (err: unknown) {
    toast(`Couldn't change the playlist: ${messageOf(err)}`, 'error');
  }
}

/** Asks for a name and privacy, makes the playlist and adds the video. */
async function newPlaylistWith(videoId: number): Promise<void> {
  const name = await promptText({ title: 'New playlist', placeholder: 'Playlist name', confirm: 'Next' });
  if (!name || !name.trim()) return;
  const privacy = await chooseOption<PlaylistPrivacy>({
    title: 'Who can see it?',
    options: [
      { label: 'Only me (private)', value: 3 },
      { label: 'Everyone (public, on your channel)', value: 1 },
    ],
    selected: 3,
  });
  if (privacy === undefined) return;
  const id = await createPlaylist(name.trim(), privacy);
  await addToPlaylist(id, videoId);
  toast(`Saved to ${name.trim()}`);
}
