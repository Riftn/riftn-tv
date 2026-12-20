import { useLayoutEffect } from 'react';
import type { VideoPlayer } from 'expo-video';
import type { PlayerParams } from '../navigation/types';
import { saveResumePoint } from './resume';

export function useSaveResumeOnExit(
  player: Pick<VideoPlayer, 'currentTime' | 'duration'>,
  params: PlayerParams,
) {
  // Expo releases the player in passive cleanup. Read the final position in
  // layout cleanup while the native player still belongs to this screen.
  useLayoutEffect(() => {
    if (params.kind !== 'video' || params.tokenId === undefined) return;
    return () => {
      const position = player.currentTime;
      if (!Number.isFinite(position)) return;
      saveResumePoint({
        id: params.tokenId,
        params,
        position,
        duration: player.duration || params.durationSeconds || 0,
      });
    };
  }, [player, params]);
}
