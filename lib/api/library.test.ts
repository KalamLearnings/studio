import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchWithAuth = vi.hoisted(() => vi.fn());
vi.mock('./client', () => ({
  ApiError: class ApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
  fetchWithAuth,
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
// A .tsx module this suite does not use (the test run does not compile JSX).
vi.mock('@/lib/backend/useBackendCapabilities', () => ({ currentBackendCapabilities: () => ({}) }));
vi.mock('@/lib/stores/environmentStore', () => ({
  getPersistedEnvironment: () => 'dev',
  getConfigForEnvironment: () => ({ url: 'https://dev.example/', anonKey: 'k' }),
}));

import { ApiError } from './client';
import { getAudioLibraryItem, listAudioLibrary, listLegacyLibraryFiles } from './assets';
import { listAllRegistryAssets } from './assetSearch';
import { storeSpeechClip, synthesizeSpeech } from './tts';
import { publicFileUrl } from '@/lib/utils/publicFileUrl';

beforeEach(() => fetchWithAuth.mockReset());

describe('library reads', () => {
  it('the audio library is one request, by category when named', async () => {
    fetchWithAuth.mockResolvedValue({ items: [{ id: 'a1' }] });
    expect(await listAudioLibrary('letter_sounds')).toEqual([{ id: 'a1' }]);
    expect(fetchWithAuth).toHaveBeenCalledWith('/assets/library/audio?category=letter_sounds');
    await listAudioLibrary();
    expect(fetchWithAuth).toHaveBeenLastCalledWith('/assets/library/audio');
  });

  it('one clip is null when the library has none; other failures reach the caller', async () => {
    fetchWithAuth.mockRejectedValueOnce(new ApiError('gone', 404));
    expect(await getAudioLibraryItem('a 1')).toBeNull();
    expect(fetchWithAuth).toHaveBeenCalledWith('/assets/library/audio/a%201');
    fetchWithAuth.mockRejectedValueOnce(new ApiError('down', 503));
    await expect(getAudioLibraryItem('a1')).rejects.toThrow('down');
  });

  it('files stored before the registry are asked for by medium', async () => {
    fetchWithAuth.mockResolvedValue({ items: [] });
    expect(await listLegacyLibraryFiles('animation')).toEqual([]);
    expect(fetchWithAuth).toHaveBeenCalledWith('/assets/library/files?media=animation');
  });

  it('the registry of one medium is read page by page until the last', async () => {
    fetchWithAuth
      .mockResolvedValueOnce({ items: [{ id: 'r1' }, { id: 'r2' }], next_cursor: '200' })
      .mockResolvedValueOnce({ items: [{ id: 'r3' }], next_cursor: null });
    expect((await listAllRegistryAssets('image')).map((a) => a.id)).toEqual(['r1', 'r2', 'r3']);
    expect(fetchWithAuth.mock.calls.map((c) => c[0])).toEqual([
      '/assets?media=image&limit=200',
      '/assets?media=image&limit=200&cursor=200',
    ]);
  });
});

describe('speech', () => {
  it('a stored clip sends its purpose; language and voice only when given', async () => {
    fetchWithAuth.mockResolvedValue({ asset: { id: 'c1', url: 'https://api/c1.mp3' } });
    expect((await storeSpeechClip({ text: 'Once', purpose: 'book_narration' })).url).toBe('https://api/c1.mp3');
    expect(fetchWithAuth).toHaveBeenCalledWith('/tts/clips', {
      method: 'POST',
      body: JSON.stringify({ text: 'Once', purpose: 'book_narration' }),
    });
    await storeSpeechClip({ text: 'نعم', purpose: 'conditional_audio', language: 'ar', voiceId: 'v1' });
    expect(JSON.parse(fetchWithAuth.mock.calls[1][1].body)).toEqual({
      text: 'نعم', purpose: 'conditional_audio', language: 'ar', voice_id: 'v1',
    });
  });

  it('synthesised speech is decoded to bytes', async () => {
    fetchWithAuth.mockResolvedValue({ audio_data: btoa('ID3'), content_type: 'audio/mpeg' });
    const { bytes, contentType } = await synthesizeSpeech({ text: 'x', voiceId: 'v1' });
    expect([Array.from(bytes), contentType]).toEqual([[0x49, 0x44, 0x33], 'audio/mpeg']);
    expect(JSON.parse(fetchWithAuth.mock.calls[0][1].body)).toEqual({ text: 'x', voice_id: 'v1' });
  });
});

describe('publicFileUrl', () => {
  it('builds the public URL on the environment file host', () => {
    expect(publicFileUrl('curriculum-audio', 'instructions/a b.mp3')).toBe(
      'https://dev.example/storage/v1/object/public/curriculum-audio/instructions/a%20b.mp3',
    );
  });
});
