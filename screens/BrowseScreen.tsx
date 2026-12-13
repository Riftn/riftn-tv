import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Platform, StyleSheet, ToastAndroid, View } from 'react-native';
import { SideNav, type NavKey } from '../components/SideNav';
import { ThemeBackdrop } from '../components/ThemeBackdrop';
import { NAV_RAIL_WIDTH } from '../config/theme';
import { HomeScreen } from './HomeScreen';
import { VideosScreen } from './VideosScreen';
import { LiveScreen } from './LiveScreen';
import { TVScreen } from './TVScreen';
import { StagesScreen } from './StagesScreen';
import { MusicScreen } from './MusicScreen';
import { useLanguage } from '../contexts/LanguageContext';
import { t } from '../lib/i18n';
import { SearchScreen } from './SearchScreen';
import { AccountScreen } from './AccountScreen';
import { ThemesScreen } from './ThemesScreen';

/**
 * The browse shell: persistent nav on the left, one section on the right.
 *
 * Sections are a state switch rather than a navigator. React Navigation would
 * give each one its own back-stack entry, which on a remote means that after
 * browsing Videos → Live → TV the Back button walks the user backwards through
 * their own sightseeing three presses before it offers to leave. On a TV, Back
 * means "up a level", not "undo".
 *
 * So Back is defined explicitly: anywhere else goes Home, and Home hands the
 * press to the system, which is what actually exits to the launcher. Swallowing
 * it at Home instead would trap the user in the app with no way out but the
 * physical Home button.
 */
export function BrowseScreen() {
  const [section, setSection] = useState<NavKey>('home');
  const { lang } = useLanguage();

  const handleSelect = useCallback((key: NavKey) => setSection(key), []);

  // Home needs two Backs within two seconds to leave the app, with a hint
  // after the first. One stray press (or a second press meant for a video
  // that already closed) must not drop the viewer out to the launcher.
  const lastHomeBack = useRef(0);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (section !== 'home') {
        setSection('home');
        return true;
      }
      const now = Date.now();
      if (now - lastHomeBack.current < 2_000) return false;
      lastHomeBack.current = now;
      if (Platform.OS === 'android') ToastAndroid.show(t('Press Back again to exit'), ToastAndroid.SHORT);
      return true;
    });
    return () => sub.remove();
  }, [section]);

  return (
    <View style={styles.root}>
      <ThemeBackdrop />
      {/* Keyed by language so a new language repaints every label at once,
          without leaving the section the viewer is on. */}
      <SideNav key={`nav-${lang}`} active={section} onSelect={handleSelect} />
      <View key={`content-${lang}`} style={styles.content}>
        {/*
          Each section is keyed and mounted fresh. Keeping all five alive would
          hold five video-thumbnail caches and five live queries in memory on a
          box with 1–2 GB of RAM, and a TV app that is killed by the system for
          memory relaunches to a cold splash screen.
        */}
        {section === 'home' && <HomeScreen key="home" />}
        {section === 'videos' && <VideosScreen key="videos" />}
        {section === 'shorts' && <VideosScreen key="shorts" mode="shorts" />}
        {section === 'live' && <LiveScreen key="live" />}
        {section === 'stages' && <StagesScreen key="stages" />}
        {section === 'tv' && <TVScreen key="tv" />}
        {section === 'music' && <MusicScreen key="music" />}
        {section === 'search' && <SearchScreen key="search" />}
        {section === 'themes' && <ThemesScreen key="themes" />}
        {section === 'account' && <AccountScreen key="account" />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flex: 1,
    // Fixed gutter for the collapsed nav rail. The expanded panel floats over
    // this rather than pushing it, so the gutter never changes width.
    marginLeft: NAV_RAIL_WIDTH,
  },
});
