jest.mock('../services/supabase', () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ order: async () => ({ data: [] }) }) }) }) },
}));
import { getChannelsByCountry } from '../services/liveTv.service';

it('does not borrow the next channel URL when an entry is incomplete', async () => {
  const playlist = [
    '#EXTINF:-1,Missing',
    '#EXTINF:-1,Actual',
    'https://example.invalid/live.m3u8',
    '#EXTINF:-1,Second',
    '#EXTVLCOPT:network-caching=1000',
    'https://example.invalid/second.m3u8',
  ].join('\n');
  const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true, text: async () => playlist,
  } as Response);
  try {
    expect((await getChannelsByCountry('all')).map(c => c.name)).toEqual(['Actual', 'Second']);
  } finally {
    fetchMock.mockRestore();
  }
});
