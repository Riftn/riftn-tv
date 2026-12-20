import React, { useEffect } from 'react';
import { handlePlayerBack } from '../lib/playerBack';
import { resumePosition } from '../lib/resume';
import { useSaveResumeOnExit } from '../lib/useSaveResumeOnExit';
import type { PlayerParams } from '../navigation/types';

const { act, create } = require('react-test-renderer');

function makePlayer() {
  let released = false;
  return {
    position: 0,
    get currentTime() {
      if (released) throw new Error('Position read after release');
      return this.position;
    },
    get duration() {
      if (released) throw new Error('Duration read after release');
      return 600;
    },
    release: jest.fn(() => { released = true; }),
  };
}

function Playback({ player, params }: { player: ReturnType<typeof makePlayer>; params: PlayerParams }) {
  // useVideoPlayer registers its release effect before the screen saves progress.
  useEffect(() => () => player.release(), [player]);
  useSaveResumeOnExit(player, params);
  return null;
}

function playAndLeave(params: PlayerParams, position: number) {
  const player = makePlayer();
  let screen: { unmount(): void };
  act(() => { screen = create(<Playback player={player} params={params} />); });
  player.position = position;
  act(() => { screen.unmount(); });
  expect(player.release).toHaveBeenCalledTimes(1);
}

it('saves the final position before release on two consecutive returns from playback', () => {
  playAndLeave({ kind: 'video', tokenId: 1, title: 'First', sources: ['one'] }, 41);
  playAndLeave({ kind: 'video', tokenId: 2, title: 'Second', sources: ['two'] }, 87);
  expect(resumePosition(1)).toBe(41);
  expect(resumePosition(2)).toBe(87);
});

it('leaves live playback out of the resume shelf', () => {
  playAndLeave({ kind: 'live', tokenId: 3, title: 'Live', sources: ['live'] }, 75);
  expect(resumePosition(3)).toBe(0);
});

describe('remote Back in the player', () => {
  function navigation(canGoBack = true) {
    return { isFocused: () => true, canGoBack: () => canGoBack, goBack: jest.fn(), reset: jest.fn() };
  }

  const failed = { exhausted: true, commentsOpen: false, tipping: false };

  it.each([failed, { ...failed, commentsOpen: true }, { ...failed, tipping: true }])(
    'returns to the previous screen on the first Back after failure %j',
    (state) => {
      const nav = navigation();
      const close = jest.fn();
      expect(handlePlayerBack(nav, state, close)).toBe(true);
      expect(nav.goBack).toHaveBeenCalledTimes(1);
      expect(nav.reset).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
    },
  );

  it('returns to Browse if the failed player has no previous route', () => {
    const nav = navigation(false);
    expect(handlePlayerBack(nav, failed, jest.fn())).toBe(true);
    expect(nav.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'Browse' }] });
    expect(nav.goBack).not.toHaveBeenCalled();
  });

  it('respects visible panels and ignores Back when covered', () => {
    const nav = navigation();
    const playing = { ...failed, exhausted: false };
    const close = jest.fn();
    expect(handlePlayerBack(nav, { ...playing, commentsOpen: true }, close)).toBe(true);
    expect(close).toHaveBeenCalledTimes(1);
    expect(handlePlayerBack(nav, { ...playing, tipping: true }, close)).toBe(false);
    expect(handlePlayerBack({ ...nav, isFocused: () => false }, failed, close)).toBe(false);
    expect(nav.goBack).not.toHaveBeenCalled();
  });
});
