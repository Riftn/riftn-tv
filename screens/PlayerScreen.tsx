import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import {
  useNavigation,
  useRoute,
  type NavigationProp,
  type RouteProp,
} from '@react-navigation/native';
import { StackActions } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEvent } from 'expo';
import { useKeepAwake } from 'expo-keep-awake';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Txt } from '../components/Txt';
import { AudioPostDeck, useTrackLyrics } from '../components/AudioPost';
import { Badge } from '../components/Badge';
import { Focusable } from '../components/Focusable';
import { ErrorState } from '../components/States';
import { CommentsPanel, COMMENTS_PANEL_WIDTH } from '../components/CommentsPanel';
import { LiveChatOverlay } from '../components/LiveChatOverlay';
import { TipSheet } from '../components/TipSheet';
import { useTVEventHandler } from '../lib/tv';
import { duration as fmtDuration, formatCount } from '../lib/format';
import { reportBrokenChannel } from '../services/liveTv.service';
import { countStationClick } from '../services/music.service';
import { react, toggleSave } from '../services/engagement.service';
import { useAuth } from '../contexts/AuthContext';
import { useFocusColors } from '../lib/useFocusColors';
import { openCreator, streamParams } from '../lib/open';
import { getStreamBuckets } from '../services/live.service';
import { resumePosition, saveResumePoint } from '../lib/resume';
import { useTranslatedTitle } from '../lib/translateTitle';
import { queryClient } from '../config/queryClient';
import { colors, radius, spacing, OVERSCAN, s } from '../config/theme';
import type { RootStackParamList } from '../navigation/types';
import { t } from '../lib/i18n';

const CONTROLS_TIMEOUT_MS = 4_000;
const SEEK_STEP_SECONDS = 10;
/** How long a channel or station may sit on "Loading" before it counts as dead. */
const STALL_MS = 15_000;
/** How long the "offline" message stays up before the next channel plays. */
const SKIP_DEAD_MS = 3_000;
/** Room kept free on the right while the comments column is open. */
const SIDE_INSET = COMMENTS_PANEL_WIDTH + OVERSCAN.x + spacing.md;

/**
 * Fullscreen playback.
 *
 * Three decisions here are TV-specific and none of them survive being copied
 * from a phone player.
 *
 * **Controls are hidden by default and summoned by any key.** A phone player
 * shows chrome because a tap is ambiguous. A remote is not: the user is either
 * watching or operating, and leaving a control bar over the picture is the
 * single most complained-about thing in a TV app.
 *
 * **Nothing depends on a gesture.** There is no scrubbing, no pinch, no swipe.
 * Seeking is ±10s buttons and the D-pad, which is what every remote can do and
 * what every TV viewer already expects.
 *
 * **A source that fails is retried on the next candidate before it is called an
 * error**, and for IPTV the failure is reported upstream. The channel list rots
 * continuously — hosts vanish, tokens expire — and client reports are the only
 * thing keeping the curated table honest.
 */
export function PlayerScreen() {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'Player'>>();
  const {
    kind,
    title,
    subtitle,
    sources,
    poster,
    channelId,
    tokenId,
    creatorAddress,
    creatorName,
    chatRoom,
    replayStartedAt,
  } = route.params;
  const { isSignedIn } = useAuth();
  const audioOnly = !!route.params.audioOnly;
  const song = audioOnly && kind === 'video' && (route.params.musicPost || tokenId != null);
  const lyrics = useTrackLyrics(song ? tokenId : undefined);
  const [showLyrics, setShowLyrics] = useState(false);
  // Posts read in the app language, like the rails that opened them.
  const shownTitle = useTranslatedTitle(title, !!tokenId);

  // Up and down flip between lives, like swiping on the phone. The list is the
  // one the Live screen already loaded, so a flip costs no extra request.
  const liveList = useQuery({
    queryKey: ['live', 'buckets'],
    queryFn: getStreamBuckets,
    staleTime: 60_000,
    enabled: kind === 'live',
  });
  const lives = useMemo(
    () => (kind === 'live' ? (liveList.data?.live ?? []).filter((s) => !!streamParams(s)) : []),
    [kind, liveList.data],
  );
  const queue = route.params.queue;
  const queueIndex = route.params.queueIndex ?? 0;
  const hasQueue = !!queue && queue.length > 1;
  const flipLive = useCallback(
    (delta: number) => {
      // A channel or radio station picked from a row steps through that row.
      if (queue && queue.length > 1) {
        const j = (queueIndex + delta + queue.length) % queue.length;
        const entry = queue[j];
        if (!entry || j === queueIndex) return false;
        if (entry.stationId) countStationClick(entry.stationId);
        navigation.dispatch(StackActions.replace('Player', { ...entry, queue, queueIndex: j }));
        return true;
      }
      if (lives.length < 2) return false;
      const here = lives.findIndex((s) => s._id === route.params.streamId);
      const next = lives[(Math.max(here, 0) + delta + lives.length) % lives.length];
      const params = next && streamParams(next);
      if (!params || next._id === route.params.streamId) return false;
      navigation.dispatch(StackActions.replace('Player', params));
      return true;
    },
    [lives, navigation, queue, queueIndex, route.params.streamId],
  );

  // Optimistic, and deliberately not reconciled against the server afterwards.
  // The endpoints toggle rather than set, so the local flip is always what the
  // server did; re-reading would cost a round-trip mid-playback to learn
  // something already known. A failure reverts.
  const [liked, setLiked] = useState(!!route.params.isLiked);
  const [saved, setSaved] = useState(!!route.params.isSaved);
  const [likePending, setLikePending] = useState(false);
  const [savePending, setSavePending] = useState(false);
  const [tipping, setTipping] = useState(false);

  const onLike = useCallback(async () => {
    if (tokenId === undefined || likePending) return;
    setLikePending(true);
    setLiked((v) => !v);
    try {
      await react(tokenId, 'like');
    } catch {
      setLiked((v) => !v);
    } finally {
      setLikePending(false);
    }
  }, [likePending, tokenId]);

  const onSave = useCallback(async () => {
    if (tokenId === undefined || savePending) return;
    setSavePending(true);
    setSaved((v) => !v);
    try {
      await toggleSave(tokenId);
      // The Saved rail on Home reads a different query; without this it keeps
      // showing yesterday's shelf until the cache goes stale on its own.
      void queryClient.invalidateQueries({ queryKey: ['feed', 'saved'] });
    } catch {
      setSaved((v) => !v);
    } finally {
      setSavePending(false);
    }
  }, [savePending, tokenId]);

  // ExoPlayer does not by itself stop the panel's screensaver, and a two-hour
  // film interrupted by a dimming TV is a bug report every time.
  useKeepAwake();

  const [sourceIndex, setSourceIndex] = useState(0);
  const [exhausted, setExhausted] = useState(false);
  const [songControlsHeight, setSongControlsHeight] = useState(s(57));
  const [controlsVisible, setControlsVisible] = useState(true);
  const [commentsOpen, setCommentsOpen] = useState(false);
  // On by default: a live without its chat is half the live. A replay plays
  // its chat back too, but only when the start time is known to line it up.
  const hasChat = !!chatRoom && (kind === 'live' || typeof replayStartedAt === 'number');
  const [chatOn, setChatOn] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isLive = kind === 'live' || kind === 'channel';
  const currentSource = sources[sourceIndex];

  const player = useVideoPlayer(currentSource ?? null, (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 1;
    p.play();
  });

  const { status, error } = useEvent(player, 'statusChange', {
    status: player.status,
    error: undefined,
  });

  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { currentTime } = useEvent(player, 'timeUpdate', {
    currentTime: player.currentTime,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  });

  // ── Resume ────────────────────────────────────────────────────────────────
  // Seek once, on the first ready. `readyToPlay` fires again after a buffer
  // stall or a source retry, and seeking on those would drag the viewer back
  // to where they came in every time the network hiccuped.
  const resumeTarget = useRef(isLive ? 0 : resumePosition(tokenId));
  const hasResumed = useRef(false);
  const [resumedFrom, setResumedFrom] = useState<number | null>(null);

  useEffect(() => {
    if (hasResumed.current || isLive) return;
    if (status !== 'readyToPlay' || resumeTarget.current <= 0) return;
    hasResumed.current = true;
    player.currentTime = resumeTarget.current;
    setResumedFrom(resumeTarget.current);
    // Long enough to read from a sofa, short enough not to sit over the film.
    const timer = setTimeout(() => setResumedFrom(null), 5_000);
    return () => clearTimeout(timer);
  }, [status, isLive, player]);

  // Written on a timer rather than every tick: `timeUpdate` fires once a
  // second, and a disk write per second for two hours is a lot of writes for a
  // number that only has to survive someone turning the television off.
  const lastSaved = useRef(0);
  useEffect(() => {
    if (isLive || tokenId === undefined) return;
    if (currentTime - lastSaved.current < 5 && currentTime >= lastSaved.current) return;
    lastSaved.current = currentTime;
    saveResumePoint({
      id: tokenId,
      params: route.params,
      position: currentTime,
      duration: player.duration || route.params.durationSeconds || 0,
    });
  }, [currentTime, isLive, tokenId, route.params, player]);

  // Leaving mid-video is the common case — the Back button, not the credits —
  // so the final position is written on the way out as well.
  useEffect(() => {
    return () => {
      if (isLive || tokenId === undefined) return;
      const position = player.currentTime;
      if (!Number.isFinite(position)) return;
      saveResumePoint({
        id: tokenId,
        params: route.params,
        position,
        duration: player.duration || route.params.durationSeconds || 0,
      });
    };
  }, [isLive, tokenId, route.params, player]);

  const showControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    if (!song) hideTimer.current = setTimeout(() => setControlsVisible(false), CONTROLS_TIMEOUT_MS);
  }, [song]);

  useEffect(() => {
    showControls();
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [showControls]);

  // Advance through the candidate list before declaring failure. `error` fires
  // for a dead host as readily as for a genuinely broken stream, and the two
  // are indistinguishable from here.
  //
  // A dead IPTV host often never answers at all, so ExoPlayer sits in
  // "loading" forever with no error. A channel or station that has not
  // started within STALL_MS counts as failed.
  const [stalled, setStalled] = useState(false);
  const started = useRef(false);
  if (status === 'readyToPlay') started.current = true;
  useEffect(() => {
    setStalled(false);
    if (kind !== 'channel' || started.current || status !== 'loading') return;
    const timer = setTimeout(() => setStalled(true), STALL_MS);
    return () => clearTimeout(timer);
  }, [kind, status, sourceIndex]);

  useEffect(() => {
    if (status !== 'error' && !stalled) return;
    if (sourceIndex + 1 < sources.length) {
      setSourceIndex((i) => i + 1);
      return;
    }
    setExhausted(true);
    if (channelId) void reportBrokenChannel(channelId);
  }, [status, stalled, sourceIndex, sources.length, channelId]);

  // In a row of channels or stations, a dead one moves on to the next by
  // itself after the message has been read, like flicking past static.
  useEffect(() => {
    if (!exhausted || !hasQueue) return;
    const timer = setTimeout(() => flipLive(1), SKIP_DEAD_MS);
    return () => clearTimeout(timer);
  }, [exhausted, hasQueue, flipLive]);

  const togglePlay = useCallback(() => {
    if (player.playing) player.pause();
    else player.play();
    showControls();
  }, [player, showControls]);

  const seekBy = useCallback(
    (delta: number) => {
      if (isLive) return;
      player.seekBy(delta);
      showControls();
    },
    [isLive, player, showControls],
  );

  /**
   * Remote keys that are not focus movement. Focus movement is deliberately
   * left to the focus engine — a hand-rolled D-pad handler fights it and loses,
   * and the symptom is a focus ring that skips buttons.
   */
  useTVEventHandler(
    useCallback(
      (evt: { eventType: string }) => {
        switch (evt.eventType) {
          case 'playPause':
            togglePlay();
            break;
          case 'up':
          case 'down':
            // With the chrome away, up/down is "next live"; with it showing,
            // they move between the buttons as usual.
            if (!controlsVisible && flipLive(evt.eventType === 'down' ? 1 : -1)) break;
            showControls();
            break;
          case 'left':
          case 'right':
          case 'select':
            // Any input wakes the chrome. This is the whole reason the bar can
            // be hidden by default and still feel reachable.
            showControls();
            break;
          default:
            break;
        }
      },
      [controlsVisible, flipLive, showControls, togglePlay],
    ),
  );

  // The remote's Back button arrives as Android hardware back.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      // The comments panel takes the first Back, before the chrome does —
      // otherwise reading them and pressing Back exits the video entirely.
      if (commentsOpen) {
        setCommentsOpen(false);
        showControls();
        return true;
      }
      if (tipping) return false; // the tip sheet handles its own Back
      // One Back leaves the video, chrome or not. Asking for a second press
      // read as "Back is broken", and the second press then landed on Home
      // and closed the whole app.
      if (navigation.canGoBack()) navigation.goBack();
      return true;
    });
    return () => sub.remove();
  }, [commentsOpen, tipping, navigation, showControls]);

  const total = player.duration || route.params.durationSeconds || 0;
  const progress = useMemo(() => {
    if (isLive || !total) return 0;
    return Math.min(1, Math.max(0, currentTime / total));
  }, [currentTime, isLive, total]);

  if (exhausted) {
    return (
      <View style={styles.errorWrapper}>
        <ErrorState
          title={t('This stream would not play')}
          detail={
            hasQueue
              ? t('{title} is offline right now. Moving to the next one…', { title })
              : channelId
              ? t('{title} is offline or has moved. It has been reported so the channel list can be updated.', { title })
              : `${t('{title} could not be loaded.', { title })} ${error?.message ?? ''}`.trim()
          }
          onRetry={() => navigation.goBack()}
        />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {!song && (
        <VideoView
          player={player}
          style={commentsOpen ? [StyleSheet.absoluteFill, { right: SIDE_INSET }] : StyleSheet.absoluteFill}
          contentFit="contain"
          nativeControls={false}
          fullscreenOptions={{ enable: false }}
          allowsPictureInPicture={false}
        />
      )}

      {song && (
        <AudioPostDeck
          title={title}
          subtitle={subtitle}
          cover={poster}
          seed={String(tokenId ?? title)}
          time={currentTime}
          progress={progress}
          seconds={total}
          right={commentsOpen ? SIDE_INSET : OVERSCAN.x}
          controlsHeight={songControlsHeight}
          lyrics={showLyrics ? lyrics : undefined}
          resume={controlsVisible && resumedFrom !== null
            ? t('Resumed from {time}', { time: fmtDuration(resumedFrom) }) : undefined}
        />
      )}
      {audioOnly && !song && (
        <View style={styles.audioArt} pointerEvents="none">
          {poster ? (
            <Image source={{ uri: poster }} style={styles.audioCover} contentFit="cover" />
          ) : (
            <View style={[styles.audioCover, styles.audioCoverEmpty]}>
              <Ionicons name="mic" size={s(72)} color={colors.neutrals[300]} />
            </View>
          )}
        </View>
      )}

      {status === 'loading' && (
        <View style={styles.loadingOverlay} pointerEvents="none">
          <Txt variant="body" color={colors.neutrals[300]}>{t('Loading')}{' '}{title}…
          </Txt>
        </View>
      )}

      {/* Over the picture, not instead of it: the film keeps playing while the
          comments are read, which is the point of a side channel. */}
      {tokenId !== undefined && (
        <CommentsPanel tokenId={tokenId} visible={commentsOpen} />
      )}

      {hasChat && !!chatRoom && (
        <LiveChatOverlay
          room={chatRoom}
          visible={chatOn && !commentsOpen && !tipping}
          replayStartedAt={kind === 'live' ? undefined : replayStartedAt}
          positionSeconds={currentTime}
          raised={controlsVisible}
        />
      )}

      {/* With the chrome hidden nothing on screen can hold focus, and some
          remotes then deliver OK nowhere. This invisible full-screen target
          holds focus instead, so OK (or a tap) always brings the bar back. */}
      {!controlsVisible && !commentsOpen && !tipping && (
        <Focusable
          onPress={showControls}
          autoFocus
          ring={false}
          scaleOnFocus={false}
          borderRadius={0}
          style={StyleSheet.absoluteFill}
        >
          <View style={styles.wake} />
        </Focusable>
      )}

      {controlsVisible && (
        <>
          {!song && <LinearGradient
            colors={['rgba(1,3,5,0.85)', 'transparent']}
            style={styles.topScrim}
            pointerEvents="none"
          />}
          {!song && <LinearGradient
            colors={['transparent', 'rgba(1,3,5,0.92)']}
            style={styles.bottomScrim}
            pointerEvents="none"
          />}

          {!song && <View style={[styles.topBar, commentsOpen && { right: SIDE_INSET }]} pointerEvents="none">
            {isLive && (
              <View style={styles.badgeRow}>
                <Badge label={kind === 'channel' ? t('Live TV') : t('Live')} tone="live" />
                {lives.length > 1 && (
                  <Txt variant="meta" color={colors.neutrals[300]}>{t('Up / Down for the next live · {n} on now', { n: formatCount(lives.length) })}</Txt>
                )}
                {hasQueue && (
                  <Txt variant="meta" color={colors.neutrals[300]}>{t('{i} of {n} · Up / Down to change', { i: formatCount(queueIndex + 1), n: formatCount(queue!.length) })}</Txt>
                )}
              </View>
            )}
            <Txt variant="title" numberOfLines={1}>
              {shownTitle}
            </Txt>
            {!!subtitle && (
              <Txt variant="body" color={colors.neutrals[300]} numberOfLines={1}>
                {subtitle}
              </Txt>
            )}
            {/* Said out loud, because a video that starts twenty minutes in
                with no explanation reads as the app having lost its place. */}
            {resumedFrom !== null && (
              <Txt variant="meta" color={colors.neutrals[300]}>{t('Resumed from {time}', { time: fmtDuration(resumedFrom) })}
              </Txt>
            )}
          </View>}

          <View
            style={[styles.bottomBar, song && { bottom: OVERSCAN.y }, commentsOpen && { right: SIDE_INSET }]}
            onLayout={song ? e => setSongControlsHeight(e.nativeEvent.layout.height) : undefined}
          >
            {!isLive && !song && (
              <View style={styles.progressRow}>
                <Txt variant="meta" color={colors.neutrals[300]}>
                  {fmtDuration(currentTime)}
                </Txt>
                <View style={styles.track}>
                  <View style={[styles.fill, { width: `${progress * 100}%` }]} />
                </View>
                <Txt variant="meta" color={colors.neutrals[300]}>
                  {fmtDuration(total)}
                </Txt>
              </View>
            )}

            <View style={[styles.buttons, song && styles.songButtons]}>
              {!isLive && (
                <ControlButton
                  compact
                  icon="play-back"
                  label={`-${SEEK_STEP_SECONDS}s`}
                  onPress={() => seekBy(-SEEK_STEP_SECONDS)}
                />
              )}
              {hasQueue && (
                <ControlButton
                  compact
                  icon="play-skip-back"
                  label={audioOnly ? t('Previous station') : t('Previous channel')}
                  onPress={() => flipLive(-1)}
                />
              )}
              <ControlButton
                icon={isPlaying ? 'pause' : 'play'}
                label={isPlaying ? t('Pause') : t('Play')}
                onPress={togglePlay}
                autoFocus
                primary
              />
              {hasQueue && (
                <ControlButton
                  compact
                  icon="play-skip-forward"
                  label={audioOnly ? t('Next station') : t('Next channel')}
                  onPress={() => flipLive(1)}
                />
              )}
              {!isLive && (
                <ControlButton
                  compact
                  icon="play-forward"
                  label={`+${SEEK_STEP_SECONDS}s`}
                  onPress={() => seekBy(SEEK_STEP_SECONDS)}
                />
              )}
              {song && !!lyrics?.length && (
                <ControlButton
                  compact
                  icon={showLyrics ? 'mic' : 'mic-outline'}
                  label={showLyrics ? t('Hide lyrics') : t('Lyrics')}
                  onPress={() => { setShowLyrics(value => !value); showControls(); }}
                />
              )}
              {/* Engagement is offered only when there is something to engage
                  with (a tokenId — IPTV has none) and someone to attribute it
                  to. Showing a Like button to a signed-out viewer is an
                  invitation to a sign-in wall, which on a remote is a punishment. */}
              {isSignedIn && tokenId !== undefined && (
                <>
                  <ControlButton
                    compact
                    icon={liked ? 'heart' : 'heart-outline'}
                    label={liked ? t('Liked') : t('Like')}
                    onPress={onLike}
                    busy={likePending}
                  />
                  <ControlButton
                    compact
                    icon={saved ? 'bookmark' : 'bookmark-outline'}
                    label={saved ? t('Saved') : t('Save')}
                    onPress={onSave}
                    busy={savePending}
                  />
                  {/* Only when there is somebody to pay. A Tip button that
                      opens a sheet and then discovers it has no recipient is
                      worse than no button. */}
                  {!!creatorAddress && (
                    <ControlButton
                      compact
                      icon="cash-outline"
                      label={t('Tip')}
                      onPress={() => {
                        // Pin the chrome open — the sheet is what the user is
                        // looking at now, and having it vanish under the
                        // four-second auto-hide would be baffling.
                        if (hideTimer.current) clearTimeout(hideTimer.current);
                        setTipping(true);
                      }}
                    />
                  )}
                </>
              )}

              {hasChat && (
                <ControlButton
                  compact
                  icon={chatOn ? 'chatbox-ellipses' : 'chatbox-ellipses-outline'}
                  label={chatOn ? t('Hide chat') : t('Show chat')}
                  onPress={() => {
                    setChatOn((v) => !v);
                    showControls();
                  }}
                />
              )}

              {/* Reading the room. Offered signed out too — the comments are
                  public, and a television is mostly a signed-out device. */}
              {tokenId !== undefined && (
                <ControlButton
                  compact
                  icon={commentsOpen ? 'chatbubble' : 'chatbubble-outline'}
                  label={t('Comments')}
                  onPress={() => {
                    setCommentsOpen((v) => !v);
                    showControls();
                  }}
                />
              )}

              {!!creatorAddress && (
                <ControlButton
                  compact
                  icon="person-outline"
                  label={creatorName ? t('More from {name}', { name: creatorName }) : t('Creator')}
                  onPress={() =>
                    openCreator(navigation, {
                      address: creatorAddress,
                      name: creatorName,
                    })
                  }
                />
              )}

              <ControlButton compact icon="close" label={t('Back')} onPress={() => navigation.goBack()} />
            </View>
          </View>
        </>
      )}

      {tipping && tokenId !== undefined && !!creatorAddress && (
        <TipSheet
          tokenId={tokenId}
          recipient={creatorAddress}
          recipientName={creatorName}
          postTitle={title}
          onClose={() => {
            setTipping(false);
            showControls();
          }}
        />
      )}
    </View>
  );
}

function ControlButton({
  icon,
  label,
  onPress,
  autoFocus,
  primary,
  busy,
  compact,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  autoFocus?: boolean;
  primary?: boolean;
  /** In flight. Dimmed but still focusable — a control that loses focus
   *  mid-press throws the ring somewhere else and the user loses their place. */
  busy?: boolean;
  /** Icon only until focused, then the label slides in. Keeps the whole row
   *  on screen on smaller panels and with long names ("More from …"). */
  compact?: boolean;
}) {
  const focus = useFocusColors();
  return (
    <Focusable
      onPress={onPress}
      autoFocus={autoFocus}
      scaleOnFocus={false}
      ring={false}
      borderRadius={radius.button}
    >
      {(focused) => (
        <View
          style={[
            styles.control,
            primary && styles.controlPrimary,
            focused && { backgroundColor: focus.fill, borderColor: focus.fill },
            busy && styles.controlBusy,
          ]}
        >
          <Ionicons name={icon} size={s(21)} color={focused ? focus.onFill : colors.foreground} />
          {(!compact || focused) && (
            <Txt
              variant="card"
              numberOfLines={1}
              style={compact ? styles.compactLabel : undefined}
              color={focused ? focus.onFill : colors.foreground}
            >
              {label}
            </Txt>
          )}
        </View>
      )}
    </Focusable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000',
  },
  errorWrapper: {
    flex: 1,
    backgroundColor: colors.background,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: s(170),
  },
  bottomScrim: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: s(230),
  },
  topBar: {
    position: 'absolute',
    top: OVERSCAN.y + spacing.md,
    left: OVERSCAN.x,
    right: OVERSCAN.x,
    gap: spacing.xs,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.xs,
  },
  audioArt: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#000',
  },
  audioCover: {
    width: s(300),
    height: s(300),
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  audioCoverEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.neutrals[800],
  },
  bottomBar: {
    position: 'absolute',
    bottom: OVERSCAN.y + spacing.md,
    left: OVERSCAN.x,
    right: OVERSCAN.x,
    gap: spacing.lg,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  track: {
    flex: 1,
    height: s(5),
    borderRadius: s(3),
    backgroundColor: 'rgba(255,255,255,0.22)',
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    backgroundColor: colors.foreground,
  },
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
  songButtons: {
    justifyContent: 'center',
    columnGap: spacing.md,
  },
  compactLabel: {
    maxWidth: s(200),
  },
  wake: {
    flex: 1,
  },
  control: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.button,
    backgroundColor: colors.control,
    borderWidth: s(2),
    borderColor: colors.border,
  },
  controlPrimary: {
    minWidth: s(140),
    justifyContent: 'center',
  },
  controlBusy: {
    opacity: 0.55,
  },
});
