import { homeRows } from '../lib/homeRows';
import type { FeedItem } from '../services/feed.service';

const video = (tokenId: number | string): FeedItem => ({ postType: 'video', tokenId });

describe('TV Home rows', () => {
  it('keeps the first playable copy in New and preserves the order of unique follows', () => {
    const fresh = [video(0), video(4), video('4')];
    const following = [video(9), video('0'), video(4), video(8), video('9')];
    expect(homeRows(fresh, following)).toEqual({
      freshItems: [video(0), video(4)],
      followingItems: [video(9), video(8)],
    });
  });

  it('empties Following when both feeds match', () => {
    const items = [video(2), video(1)];
    expect(homeRows(items, items)).toEqual({ freshItems: items, followingItems: [] });
    expect(homeRows([], items).followingItems).toEqual(items);
  });

  it('uses media keys for posts without IDs and preserves unidentified posts', () => {
    const clip = { postType: 'short', videoUrl: 'clip.mp4' };
    const unknown = { postType: 'video', name: 'Untitled' };
    expect(homeRows([clip, unknown], [{ ...clip }, unknown]).followingItems).toEqual([unknown]);
  });
});
