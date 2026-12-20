import { openFeedItem, openResume, openReplay, stepQueue } from '../lib/open';
import { resumeEntries, saveResumePoint } from '../lib/resume';
import type { PlayerParams } from '../navigation/types';
import type { FeedItem } from '../services/feed.service';
import type { LiveReplay } from '../services/live.service';

const navigate = jest.fn();
const nav = { navigate } as unknown as Parameters<typeof openFeedItem>[0];
const first: FeedItem = { postType: 'video', tokenId: 1, name: 'First' };
const second: FeedItem = { postType: 'video', tokenId: 2, name: 'Second', isLiked: true };
const missing: FeedItem = { postType: 'video' };
const opened = (): PlayerParams => navigate.mock.calls[0][1];

beforeEach(() => navigate.mockClear());

it('carries only playable row entries in order and indexes the selected video after filtering', () => {
  openFeedItem(nav, second, [missing, first, second]);
  expect(opened()).toMatchObject({ queueIndex: 1, tokenId: 2, isLiked: true });
  expect(opened().queue?.map(item => item.tokenId)).toEqual([1, 2]);
  expect(opened().queue?.[1]).not.toHaveProperty('queue');
});

it('steps in both directions and wraps only within this queue', () => {
  openFeedItem(nav, first, [first, second, { ...first, tokenId: 3 }]);
  const queue = opened().queue!;
  expect(stepQueue(queue, 0, 1)).toMatchObject({ tokenId: 2, queueIndex: 1, queue });
  expect(stepQueue(queue, 0, -1)).toMatchObject({ tokenId: 3, queueIndex: 2, queue });
  expect(stepQueue(queue, 2, 1)).toMatchObject({ tokenId: 1, queueIndex: 0, queue });
  expect(stepQueue([queue[0]], 0, 1)).toBeNull();
});

it('does not attach a singleton or unrelated queue', () => {
  openFeedItem(nav, first, [first, missing]);
  openFeedItem(nav, second, [first, { ...first, tokenId: 3 }]);
  openFeedItem(nav, missing, [first, missing]);
  expect(navigate).toHaveBeenCalledTimes(2);
  for (const [, params] of navigate.mock.calls) expect(params).not.toHaveProperty('queue');
});

it('keeps replay sources and chat tied to their own recordings', () => {
  const replays = [first, second].map(item => ({
    item, stream: {}, url: 'https://example.org/' + item.tokenId,
  } as LiveReplay));
  openReplay(nav, replays[0], replays);
  expect(opened().queue?.[1]).toMatchObject({ tokenId: 2, sources: ['https://example.org/2'] });
  expect(opened().queue?.[1].chatRoom).not.toEqual(opened().chatRoom);
});

it('drops the original queue on save and uses only videos from the resume shelf', () => {
  openFeedItem(nav, first, [first, second]);
  saveResumePoint({ id: 1, params: opened(), position: 60, duration: 300 });
  const saved = resumeEntries()[0].params;
  expect(saved).not.toHaveProperty('queue');
  expect(saved).not.toHaveProperty('queueIndex');
  navigate.mockClear();
  openResume(nav, saved, [{ ...saved, audioOnly: true }, saved, { ...saved, tokenId: 4 }]);
  expect(opened().queue?.map(item => item.tokenId)).toEqual([1, 4]);
  expect(opened().queueIndex).toBe(0);
});
