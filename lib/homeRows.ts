import type { FeedItem } from '../services/feed.service';

// Keep the public row stable as the signed-in query loads or refreshes.
// Both inputs have already been filtered for TV playback.
export function homeRows(fresh: FeedItem[], following: FeedItem[]) {
  const seen = new Set<string>();
  function firstOccurrence(item: FeedItem) {
    const id = item.tokenId?.toString().trim();
    const media = item.videoUrl?.trim() || item.hlsUrl?.trim();
    if (!id && !media) return true;
    const key = id ? `post:${id}` : `media:${media}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }

  return {
    freshItems: fresh.filter(firstOccurrence),
    followingItems: following.filter(firstOccurrence),
  };
}
