import React, { useEffect } from 'react';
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
