jest.mock('../services/feed.service', () => ({}));
import { getStations, RADIO_GENRES } from '../services/music.service';

const original = global.fetch;
const station = { name: 'Local FM', stationuuid: 'local', url: 'https://example.invalid/radio' };
afterEach(() => { global.fetch = original; });

it('keeps playable stations when a directory row is incomplete', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => [
    null, { ...station, name: null }, { ...station, name: ' ' }, station,
  ] });
  expect(await getStations(RADIO_GENRES[0])).toEqual([station]);
});

it('tries the next mirror when a successful response is not a station list', async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ error: 'unavailable' }) })
    .mockResolvedValueOnce({ ok: true, json: async () => [station] });
  expect(await getStations(RADIO_GENRES[0])).toEqual([station]);
  expect(global.fetch).toHaveBeenCalledTimes(2);
});
