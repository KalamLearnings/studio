import { beforeEach, describe, expect, it, vi } from 'vitest';
import { backendCapabilitiesFor } from '@/lib/backend/capabilities';

// The library services pick the backend routes (DEV) or the direct reads and
// writes of `legacyLibrary.ts` (PROD) from the `assetRegistry` capability alone.
let env = 'prod';
vi.mock('@/lib/backend/useBackendCapabilities', () => ({
  currentBackendCapabilities: () => backendCapabilitiesFor(env),
}));
vi.mock('@/lib/utils/publicFileUrl', () => ({
  publicFileUrl: (bucket: string, path: string) => `https://files/${bucket}/${path}`,
}));

const row = {
  id: 'a1', name: 'n.mp3', display_name: 'N', storage_path: 'audio/feedback/n.mp3', category: 'feedback',
  tags: ['yes'], duration_ms: null, file_size: 3, mime_type: 'audio/mpeg', metadata: {},
  created_at: '2026-11-25T00:00:00Z', updated_at: '2026-11-25T00:00:00Z',
};
const item = (over: Record<string, unknown> = {}) => ({
  id: 'a1', name: 'n.mp3', displayName: 'N', storagePath: 'audio/feedback/n.mp3',
  url: 'https://api/curriculum-audio/audio/feedback/n.mp3', category: 'feedback', tags: ['yes'],
  durationMs: 500, fileSize: 3, mimeType: 'audio/mpeg', metadata: {},
  createdAt: '2026-11-25T00:00:00Z', updatedAt: '2026-11-25T00:00:00Z',
  asset: { id: 'a1', status: 'active', label: { ownerType: null, ownerId: null, role: 'feedback', locale: 'ar', text: 'N' } },
  ...over,
});
const registered = (over: Record<string, unknown> = {}) => ({
  id: 'r1', media: 'image', bucket: 'curriculum-images', path: 'library/unlabelled_default_und_ab.png',
  url: 'https://api/curriculum-images/library/unlabelled_default_und_ab.png', mime: 'image/png', bytes: 7,
  width: 4, height: 5, durationMs: null, status: 'quarantined', supersededBy: null,
  label: { ownerType: null, ownerId: null, role: null, locale: null, text: null },
  library: { displayName: 'Camel', category: 'animals', tags: ['x'], metadata: {} },
  createdAt: '2026-11-26T00:00:00Z', updatedAt: '2026-11-26T00:00:00Z',
  ...over,
});
const stored = (bucket: string, path: string, createdAt = '2026-11-20T00:00:00Z') => ({
  bucket, path, url: `https://files/${bucket}/${path}`, bytes: 9, createdAt, updatedAt: createdAt,
});

const legacy = vi.hoisted(() => ({
  insertLegacyAudio: vi.fn(),
  updateLegacyAudio: vi.fn(),
  replaceLegacyAudio: vi.fn(),
  uploadLegacyImage: vi.fn(),
  listLegacyAudioRows: vi.fn(),
  listLegacyFolder: vi.fn(),
  uploadLegacyAnimation: vi.fn(),
  uploadLegacySpeech: vi.fn(),
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
vi.mock('@/lib/services/legacyLibrary', async (orig) => ({ ...(await orig<object>()), ...legacy }));

const api = vi.hoisted(() => ({
  uploadLibraryAsset: vi.fn(),
  updateRegistryAssetLibrary: vi.fn(),
  replaceRegistryAsset: vi.fn(),
  setRegistryAssetStatus: vi.fn(),
  listAudioLibrary: vi.fn(),
  getAudioLibraryItem: vi.fn(),
  listLegacyLibraryFiles: vi.fn(),
}));
vi.mock('@/lib/api/assets', () => api);
const search = vi.hoisted(() => ({ listAllRegistryAssets: vi.fn() }));
vi.mock('@/lib/api/assetSearch', () => search);
const tts = vi.hoisted(() => ({ storeSpeechClip: vi.fn(), synthesizeSpeech: vi.fn() }));
vi.mock('@/lib/api/tts', () => tts);
vi.mock('@/lib/utils/imageUpload', () => ({ compressImage: async (f: File) => f }));

import {
  generateConditionalAudio,
  generateStoredSpeech,
  getAudioAssets,
  replaceAudioAsset,
  resolveAudioUrl,
  setAudioStatus,
  updateAudioAsset,
  uploadAudioAsset,
} from './audioService';
import { getAssets, setAssetStatus, updateAsset, uploadAsset } from './assetService';
import { listAnimations, uploadAnimation } from '@/lib/utils/animationUpload';

const mp3 = new File([new Uint8Array([1, 2, 3])], 'n.mp3', { type: 'audio/mpeg' });
const upload = { displayName: 'N', category: 'feedback' as const, tags: [], file: mp3 };
const riv = new File([new Uint8Array([1])], 'Big Wave.riv', { type: '' });

const directAccess = [
  legacy.insertLegacyAudio, legacy.updateLegacyAudio, legacy.replaceLegacyAudio, legacy.uploadLegacyImage,
  legacy.listLegacyAudioRows, legacy.listLegacyFolder, legacy.uploadLegacyAnimation, legacy.uploadLegacySpeech,
];
const backendLibrary = [
  api.uploadLibraryAsset, api.updateRegistryAssetLibrary, api.replaceRegistryAsset, api.setRegistryAssetStatus,
  api.listAudioLibrary, api.getAudioLibraryItem, api.listLegacyLibraryFiles, search.listAllRegistryAssets,
  tts.storeSpeechClip,
];

beforeEach(() => {
  vi.clearAllMocks();
  legacy.insertLegacyAudio.mockResolvedValue(row);
  legacy.updateLegacyAudio.mockResolvedValue(row);
  legacy.replaceLegacyAudio.mockResolvedValue(row);
  legacy.uploadLegacyImage.mockResolvedValue({ path: 'assets/animals/C__1.png', name: 'C__1.png', publicUrl: 'https://x/c' });
  legacy.listLegacyAudioRows.mockResolvedValue([row]);
  legacy.listLegacyFolder.mockResolvedValue([]);
  legacy.uploadLegacyAnimation.mockImplementation(async (_file: File, path: string) => stored('curriculum-animations', path));
  legacy.uploadLegacySpeech.mockImplementation(async (_bytes: Uint8Array, path: string) => `https://files/curriculum-audio/${path}`);
  api.uploadLibraryAsset.mockResolvedValue({ asset: registered({ id: 'a1' }), created: true, audioAssetId: 'a1' });
  api.updateRegistryAssetLibrary.mockResolvedValue({ asset: null, audioAsset: { id: 'a1' } });
  api.replaceRegistryAsset.mockResolvedValue({ asset: { id: 'a1' }, audioAssetId: 'a1', repointed: { activities: 2, activityIds: [] } });
  api.listAudioLibrary.mockResolvedValue([item()]);
  api.getAudioLibraryItem.mockResolvedValue(item());
  api.listLegacyLibraryFiles.mockResolvedValue([]);
  search.listAllRegistryAssets.mockResolvedValue([]);
  tts.storeSpeechClip.mockResolvedValue({ url: 'https://api/curriculum-audio/library/feedback_default_ar_ab.mp3' });
  tts.synthesizeSpeech.mockResolvedValue({ bytes: new Uint8Array([1]), contentType: 'audio/mpeg' });
});

describe('PROD (no asset registry)', () => {
  beforeEach(() => { env = 'prod'; });

  it('audio upload, edit and replace write directly and never call the assets function', async () => {
    expect((await uploadAudioAsset(upload)).id).toBe('a1');
    expect(legacy.insertLegacyAudio).toHaveBeenCalledWith({ ...upload, metadata: {} });
    await updateAudioAsset('a1', { displayName: 'M' });
    expect(legacy.updateLegacyAudio).toHaveBeenCalledWith('a1', { displayName: 'M' });
    expect(await replaceAudioAsset('a1', upload)).toMatchObject({ repointedActivities: 0, audio: { id: 'a1', status: null } });
    expect(legacy.replaceLegacyAudio).toHaveBeenCalledWith('a1', upload);
    for (const call of backendLibrary) expect(call).not.toHaveBeenCalled();
  });

  it('a partial failure reaches the caller', async () => {
    legacy.insertLegacyAudio.mockRejectedValue(new Error('uploaded but its library entry was not saved'));
    await expect(uploadAudioAsset(upload)).rejects.toThrow('library entry was not saved');
  });

  it('the audio list is read from the table, with no status or label', async () => {
    const [audio] = await getAudioAssets({ category: 'feedback' });
    expect(legacy.listLegacyAudioRows).toHaveBeenCalledWith('feedback');
    expect(audio).toMatchObject({
      id: 'a1',
      displayName: 'N',
      storagePath: 'audio/feedback/n.mp3',
      url: `https://files/curriculum-audio/audio/feedback/n.mp3?v=${Date.parse(row.updated_at)}`,
      status: null,
      label: null,
    });
    expect(api.listAudioLibrary).not.toHaveBeenCalled();
  });

  it('image upload stores the file directly', async () => {
    const png = new File([new Uint8Array([1])], 'c.png', { type: 'image/png' });
    const asset = await uploadAsset({ displayName: 'C', category: 'animals', tags: ['x'], file: png });
    expect(asset).toMatchObject({ id: 'assets/animals/C__1.png', registryId: null, category: 'animals', status: null });
    expect(api.uploadLibraryAsset).not.toHaveBeenCalled();
  });

  it('the image list is read from the bucket folders; one category reads one folder', async () => {
    legacy.listLegacyFolder.mockImplementation(async (bucket: string, folder: string) =>
      folder === 'assets/animals' ? [stored(bucket, 'assets/animals/Big-Cat__1.png')] : []);
    const all = await getAssets();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      id: 'assets/animals/Big-Cat__1.png', registryId: null, displayName: 'Big Cat', category: 'animals',
      status: null, url: 'https://files/curriculum-images/assets/animals/Big-Cat__1.png', fileSize: 9,
    });
    expect(legacy.listLegacyFolder).toHaveBeenCalledWith('curriculum-images', 'assets/fruits');
    legacy.listLegacyFolder.mockClear();
    await getAssets({ category: 'animals' });
    expect(legacy.listLegacyFolder.mock.calls).toEqual([['curriculum-images', 'assets/animals']]);
    for (const call of backendLibrary) expect(call).not.toHaveBeenCalled();
  });

  it('one unreadable folder is skipped in the whole list and an error for its own list', async () => {
    legacy.listLegacyFolder.mockRejectedValue(new Error('denied'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await getAssets()).toEqual([]);
    await expect(getAssets({ category: 'animals' })).rejects.toThrow('denied');
  });

  it('animations are listed from and stored in the bucket', async () => {
    legacy.listLegacyFolder.mockResolvedValue([
      stored('curriculum-animations', 'activities/Wave__1.riv'),
      stored('curriculum-animations', 'activities/notes.txt'),
    ]);
    expect(await listAnimations()).toMatchObject([{ id: 'activities/Wave__1.riv', displayName: 'Wave' }]);
    expect(legacy.listLegacyFolder).toHaveBeenCalledWith('curriculum-animations', 'activities');
    const uploaded = await uploadAnimation(riv);
    expect(legacy.uploadLegacyAnimation.mock.calls[0][1]).toMatch(/^activities\/Big-Wave__\d+\.riv$/);
    expect(uploaded).toMatchObject({ displayName: 'Big Wave', url: expect.stringContaining('https://files/curriculum-animations/activities/Big-Wave__') });
    for (const call of backendLibrary) expect(call).not.toHaveBeenCalled();
  });

  it('a spoken clip is made by the backend and stored by Studio', async () => {
    const url = await generateConditionalAudio('نعم', 'v1');
    expect(tts.synthesizeSpeech).toHaveBeenCalledWith({ text: 'نعم', voiceId: 'v1', language: 'ar', purpose: 'conditional_audio' });
    expect(legacy.uploadLegacySpeech.mock.calls[0][1]).toMatch(/^audio\/conditional\/\d+_[a-z0-9]+\.mp3$/);
    expect(url).toMatch(/^https:\/\/files\/curriculum-audio\/audio\/conditional\//);
    await generateStoredSpeech({ text: 'Once', voiceId: 'v2', purpose: 'book_narration' });
    expect(legacy.uploadLegacySpeech.mock.calls[1][1]).toMatch(/^books\/\d+_[a-z0-9]+\.mp3$/);
    expect(tts.storeSpeechClip).not.toHaveBeenCalled();
  });

  it('status changes and image edits are refused with a clear message', async () => {
    await expect(setAudioStatus('a1', 'retired')).rejects.toThrow(/not available on production/);
    await expect(setAssetStatus('a1', 'retired')).rejects.toThrow(/not available on production/);
    await expect(updateAsset('a1', { displayName: 'C', category: 'animals', tags: [] })).rejects.toThrow(/not available on production/);
    expect(api.setRegistryAssetStatus).not.toHaveBeenCalled();
  });
});

describe('DEV (asset registry): nothing is read or written directly', () => {
  beforeEach(() => { env = 'dev'; });

  it('audio writes go through the assets function and re-read the clip from the backend', async () => {
    await uploadAudioAsset(upload);
    await updateAudioAsset('a1', { displayName: 'M' });
    expect(await replaceAudioAsset('a1', upload)).toMatchObject({ repointedActivities: 2, audio: { id: 'a1', status: 'active' } });
    expect(api.uploadLibraryAsset).toHaveBeenCalledOnce();
    expect(api.updateRegistryAssetLibrary).toHaveBeenCalledOnce();
    expect(api.replaceRegistryAsset).toHaveBeenCalledOnce();
    expect(api.getAudioLibraryItem).toHaveBeenCalledTimes(3);
    for (const call of directAccess) expect(call).not.toHaveBeenCalled();
  });

  it('a clip the backend no longer lists after a write is an error', async () => {
    api.getAudioLibraryItem.mockResolvedValue(null);
    await expect(uploadAudioAsset(upload)).rejects.toThrow('could not be read');
  });

  it('the audio list comes from the backend with status and label; tags, search and status filter here', async () => {
    api.listAudioLibrary.mockResolvedValue([
      item(),
      item({ id: 'a2', displayName: 'Other', name: 'o.mp3', tags: ['no'], asset: null }),
    ]);
    const all = await getAudioAssets({ category: 'feedback' });
    expect(api.listAudioLibrary).toHaveBeenCalledWith('feedback');
    expect(all.map((a) => [a.id, a.status, a.label?.role ?? null])).toEqual([['a1', 'active', 'feedback'], ['a2', null, null]]);
    expect(all[0].url).toBe(`https://api/curriculum-audio/audio/feedback/n.mp3?v=${Date.parse('2026-11-25T00:00:00Z')}`);
    expect(all[0].durationMs).toBe(500);
    expect((await getAudioAssets({ tags: ['yes'] })).map((a) => a.id)).toEqual(['a1']);
    expect((await getAudioAssets({ searchQuery: 'oth' })).map((a) => a.id)).toEqual(['a2']);
    expect((await getAudioAssets({ status: 'unregistered' })).map((a) => a.id)).toEqual(['a2']);
    expect((await getAudioAssets({ status: 'active' })).map((a) => a.id)).toEqual(['a1']);
    for (const call of directAccess) expect(call).not.toHaveBeenCalled();
  });

  it('the image list merges the registry with the files stored before it', async () => {
    api.listLegacyLibraryFiles.mockResolvedValue([
      stored('curriculum-images', 'assets/animals/Big-Cat__1.png', '2026-11-20T00:00:00Z'),
      stored('curriculum-images', 'assets/fruits/Fig__2.png', '2026-11-21T00:00:00Z'),
      stored('curriculum-images', 'assets/unknown/x.png'),
      stored('curriculum-images', 'assets/animals/deep/y.png'),
    ]);
    search.listAllRegistryAssets.mockResolvedValue([
      registered(),
      registered({
        id: 'r2', path: 'assets/fruits/Fig__2.png', status: 'active',
        library: { displayName: null, category: null, tags: [], metadata: {} },
      }),
    ]);
    const all = await getAssets();
    expect(api.listLegacyLibraryFiles).toHaveBeenCalledWith('image');
    expect(search.listAllRegistryAssets).toHaveBeenCalledWith('image');
    expect(all.map((a) => [a.id, a.registryId, a.displayName, a.category, a.status])).toEqual([
      ['r1', 'r1', 'Camel', 'animals', 'quarantined'],
      ['r2', 'r2', 'Fig', 'fruits', 'active'],
      ['assets/animals/Big-Cat__1.png', null, 'Big Cat', 'animals', null],
    ]);
    expect(all[0].url).toBe('https://api/curriculum-images/library/unlabelled_default_und_ab.png');
    expect(all[0].dimensions).toEqual({ width: 4, height: 5 });
    expect((await getAssets({ category: 'fruits' })).map((a) => a.id)).toEqual(['r2']);
    expect((await getAssets({ status: 'unregistered' })).map((a) => a.id)).toEqual(['assets/animals/Big-Cat__1.png']);
    expect((await getAssets({ searchQuery: 'camel' })).map((a) => a.id)).toEqual(['r1']);
    for (const call of directAccess) expect(call).not.toHaveBeenCalled();
  });

  it('animations: an upload is registered by the backend; the list shows each file once', async () => {
    const wave = registered({
      id: 'r9', media: 'animation', bucket: 'curriculum-animations', path: 'library/unlabelled_default_und_cd.riv',
      url: 'https://api/curriculum-animations/library/unlabelled_default_und_cd.riv',
      library: { displayName: 'Big Wave', category: null, tags: [], metadata: {} },
    });
    api.uploadLibraryAsset.mockResolvedValue({ asset: wave, created: true, audioAssetId: null });
    expect(await uploadAnimation(riv)).toMatchObject({ id: 'r9', displayName: 'Big Wave', url: wave.url });
    expect(api.uploadLibraryAsset).toHaveBeenCalledWith({ file: riv, displayName: 'Big Wave' });

    api.listLegacyLibraryFiles.mockResolvedValue([
      stored('curriculum-animations', 'activities/Old__1.riv', '2026-11-01T00:00:00Z'),
      stored('curriculum-animations', 'activities/Kept__2.riv', '2026-11-02T00:00:00Z'),
    ]);
    search.listAllRegistryAssets.mockResolvedValue([
      wave,
      registered({ id: 'r8', media: 'animation', bucket: 'curriculum-animations', path: 'activities/Kept__2.riv', status: 'retired' }),
    ]);
    expect((await listAnimations()).map((a) => a.id)).toEqual(['r9', 'activities/Old__1.riv']);
    expect(api.listLegacyLibraryFiles).toHaveBeenCalledWith('animation');
    for (const call of directAccess) expect(call).not.toHaveBeenCalled();
  });

  it('a file that is not a Rive animation, or too large, is refused before any request', async () => {
    await expect(uploadAnimation(new File([new Uint8Array([1])], 'x.png'))).rejects.toThrow('Only Rive');
    const big = new File([new Uint8Array(1)], 'x.riv');
    Object.defineProperty(big, 'size', { value: 11 * 1024 * 1024 });
    await expect(uploadAnimation(big)).rejects.toThrow('File too large');
    expect(api.uploadLibraryAsset).not.toHaveBeenCalled();
  });

  it('a spoken clip is made and stored by the backend', async () => {
    expect(await generateConditionalAudio('نعم', 'v1')).toBe('https://api/curriculum-audio/library/feedback_default_ar_ab.mp3');
    expect(tts.storeSpeechClip).toHaveBeenCalledWith({ text: 'نعم', voiceId: 'v1', language: 'ar', purpose: 'conditional_audio' });
    await generateStoredSpeech({ text: 'Once', voiceId: 'v2', purpose: 'book_narration' });
    expect(tts.storeSpeechClip).toHaveBeenLastCalledWith({ text: 'Once', voiceId: 'v2', purpose: 'book_narration' });
    expect(tts.synthesizeSpeech).not.toHaveBeenCalled();
    for (const call of directAccess) expect(call).not.toHaveBeenCalled();
  });
});

describe('resolveAudioUrl', () => {
  it('passes playable URLs through and turns a bucket path into the public URL', () => {
    expect(resolveAudioUrl(null)).toBeNull();
    expect(resolveAudioUrl('https://a/b.mp3')).toBe('https://a/b.mp3');
    expect(resolveAudioUrl('blob:xyz')).toBe('blob:xyz');
    expect(resolveAudioUrl('instructions/foo.mp3')).toBe('https://files/curriculum-audio/instructions/foo.mp3');
  });
});
