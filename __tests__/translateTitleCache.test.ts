jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(() => Promise.resolve(null)),
  setItem: jest.fn(() => Promise.resolve()),
}));
jest.mock('../services/supabase', () => ({ supabase: { functions: { invoke: jest.fn() } } }));
jest.mock('../contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'en' }) }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { translateTitle } from '../lib/translateTitle';
import { supabase } from '../services/supabase';

it('recovers valid cached translations after a malformed entry', async () => {
  (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(JSON.stringify([null, ['en::Çiçek', 'Flower']]));
  const invoke = supabase.functions.invoke as jest.Mock;
  invoke.mockResolvedValueOnce({ data: null, error: null });
  try {
    expect(await translateTitle('Çiçek', 'en')).toBe('Flower');
    expect(invoke).not.toHaveBeenCalled();
  } finally {
    invoke.mockReset();
  }
});
