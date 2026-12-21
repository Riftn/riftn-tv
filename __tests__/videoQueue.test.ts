import { openFeedItem, openResume, stepQueue } from '../lib/open';
import { resumeEntries, saveResumePoint } from '../lib/resume';
import type { PlayerParams } from '../navigation/types';
import type { FeedItem } from '../services/feed.service';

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

it('keeps non-video posts with token IDs out of video queues', () => {
  openFeedItem(nav, first, [first, { ...first, postType: 'photo', tokenId: 3 }, second]);
  expect(opened().queue?.map(item => item.tokenId)).toEqual([1, 2]);
});

it('leaves recordings standalone on Continue watching', () => {
  const video: PlayerParams = { kind: 'video', title: 'Video', sources: ['video'] };
  const recording = { ...video, chatRoom: 'stream:1', replayStartedAt: 123 };
  const list = [video, recording];
  openResume(nav, video, list);
  openResume(nav, recording, list);
  expect(navigate.mock.calls).toEqual([['Player', video], ['Player', recording]]);
});
