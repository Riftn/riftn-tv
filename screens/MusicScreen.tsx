import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Rail } from '../components/Rail';
import { PosterCard } from '../components/PosterCard';
import { ChannelCard } from '../components/ChannelCard';
import { Txt } from '../components/Txt';
import { Loading, ErrorState } from '../components/States';
import { listensLabel, openFeedItem, openSong, openStation, songCover } from '../lib/open';
import { posterUrl } from '../lib/media';
import { creatorName, isPlayableOnTv, resolveViewCount, type FeedItem } from '../services/feed.service';
import {
  RADIO_GENRES,
  getMusicVideos,
  getSongs,
  getStations,
  type RadioStation,
} from '../services/music.service';
import type { TVChannel } from '../services/liveTv.service';
import { colors, spacing, cardSize, OVERSCAN, STAGE_INSET, s } from '../config/theme';
import type { RootStackParamList } from '../navigation/types';
import { t } from '../lib/i18n';

const SQ = cardSize.wide.width;
const WIDE = cardSize.wide;

/**
 * Music: the same three things the Music page on the site and the phone app
 * has, made for a remote. Songs and mixes people posted, music videos, and
 * radio stations from around the world by genre. Everything plays in the one
 * player; songs and radio keep their cover on screen while they play.
 */
export function MusicScreen() {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();

  const top = useQuery({ queryKey: ['music', 'songs', 'top'], queryFn: () => getSongs('score') });
  const fresh = useQuery({ queryKey: ['music', 'songs', 'new'], queryFn: () => getSongs('createdAt') });
  const videos = useQuery({ queryKey: ['music', 'videos'], queryFn: () => getMusicVideos() });
  const radio = useQueries({
    queries: RADIO_GENRES.map((genre) => ({
      queryKey: ['music', 'radio', genre.id],
      queryFn: () => getStations(genre),
      staleTime: 30 * 60 * 1000,
    })),
  });

  if (top.isLoading && fresh.isLoading) return <Loading label={t('Loading music')} />;
  if (top.isError && fresh.isError && radio.every((q) => q.isError)) {
    return (
      <ErrorState
        detail={(top.error as Error)?.message}
        onRetry={() => {
          void top.refetch();
          void fresh.refetch();
        }}
      />
    );
  }

  const songCard = (item: FeedItem, index: number, api: { focusIndex: (i: number) => void; autoFocus?: boolean }, ranked = false) => (
    <PosterCard
      title={item.name || t('Untitled')}
      tag={ranked ? String(index + 1).padStart(2, '0') : undefined}
      imageUrl={songCover(item, SQ) || undefined}
      fallback={<CoverArt />}
      durationSeconds={item.audioDuration}
      subtitle={`${creatorName(item)}  ·  ${listensLabel(item.listens)}`}
      width={SQ}
      height={SQ}
      onPress={() => openSong(navigation, item)}
      onFocus={() => api.focusIndex(index)}
      autoFocus={api.autoFocus}
    />
  );

  const stationCard = (list: RadioStation[]) => (st: RadioStation, index: number, api: { focusIndex: (i: number) => void }) => (
    <ChannelCard
      width={SQ}
      height={SQ}
      channel={asChannel(st)}
      onPress={() => openStation(navigation, st, list)}
      onFocus={() => api.focusIndex(index)}
    />
  );

  const musicVideos = (videos.data ?? []).filter(isPlayableOnTv);

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Txt variant="title">{t('Music')}</Txt>
          <Txt variant="body" color={colors.mutedForeground}>{t('Songs and mixes from Riftn creators, music videos, and radio from around the world.')}</Txt>
        </View>

        <Rail
          title={t('Top songs this month')}
          data={top.data ?? []}
          itemWidth={SQ}
          itemHeight={SQ}
          autoFocusFirst
          keyExtractor={(item, i) => String(item.tokenId ?? i)}
          renderItem={(item, index, api) => songCard(item, index, api, true)}
        />

        <Rail
          title={t('New songs')}
          data={fresh.data ?? []}
          itemWidth={SQ}
          itemHeight={SQ}
          keyExtractor={(item, i) => String(item.tokenId ?? i)}
          renderItem={songCard}
        />

        <Rail
          title={t('Music videos')}
          data={musicVideos}
          itemWidth={WIDE.width}
          itemHeight={WIDE.height}
          keyExtractor={(item, i) => String(item.tokenId ?? i)}
          renderItem={(item, index, api) => (
            <PosterCard
              title={item.name || t('Untitled')}
              imageUrl={posterUrl(item, WIDE.width)}
              durationSeconds={item.videoDuration}
              subtitle={creatorName(item)}
              views={resolveViewCount(item)}
              width={WIDE.width}
              onPress={() => openFeedItem(navigation, item)}
              onFocus={() => api.focusIndex(index)}
            />
          )}
        />

        {RADIO_GENRES.map((genre, i) => (
          <Rail
            key={genre.id}
            title={t('Radio: {genre}', { genre: t(genre.label) })}
            data={radio[i]?.data ?? []}
            itemWidth={SQ}
            itemHeight={SQ}
            keyExtractor={(st) => st.stationuuid}
            renderItem={stationCard(radio[i]?.data ?? [])}
          />
        ))}
      </ScrollView>
    </View>
  );
}

/** A song with no artwork and no artist picture. */
function CoverArt() {
  return (
    <View style={styles.cover}>
      <Ionicons name="musical-notes" size={s(40)} color={colors.mutedForeground} />
    </View>
  );
}

/** Station tiles reuse the channel tile: logo on a light plate, name, country. */
function asChannel(st: RadioStation): TVChannel {
  return {
    id: st.stationuuid,
    name: st.name.trim(),
    logo: st.favicon || null,
    category: 'Radio',
    streamUrl: st.url_resolved || st.url,
    country: st.country || 'Radio',
  };
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  content: { paddingBottom: OVERSCAN.y + spacing.xxl },
  header: {
    paddingTop: OVERSCAN.y,
    paddingLeft: STAGE_INSET,
    paddingBottom: spacing.sm,
    gap: spacing.xs,
  },
  cover: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
  },
});
