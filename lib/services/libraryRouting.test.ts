import { beforeEach, describe, expect, it, vi } from 'vitest';
import { backendCapabilitiesFor } from '@/lib/backend/capabilities';

// The library services pick the registry route (DEV) or the direct writes
// (PROD) from the `assetRegistry` capability alone.
let env = 'prod';
vi.mock('@/lib/backend/useBackendCapabilities', () => ({
  currentBackendCapabilities: () => backendCapabilitiesFor(env),
}));

const row = {
  id: 'a1', name: 'n.mp3', display_name: 'N', storage_path: 'audio/feedback/n.mp3', category: 'feedback',
  tags: [], duration_ms: null, file_size: 3, mime_type: 'audio/mpeg', metadata: {},
  created_at: '2026-11-25T00:00:00Z', updated_at: '2026-11-25T00:00:00Z',
};
const fromTable = vi.fn();
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: (table: string) => {
      fromTable(table);
      const chain = { select: () => chain, eq: () => chain, in: async () => ({ data: [], error: null }), single: async () => ({ data: row, error: null }) };
      return chain;
    },
    storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://x/${p}` } }) }) },
  }),
  getEnvironmentBaseUrl: () => 'https://x',
  getEdgeFunctionAuthHeaders: () => ({}),
}));

const legacy = vi.hoisted(() => ({
  insertLegacyAudio: vi.fn(),
  updateLegacyAudio: vi.fn(),
  replaceLegacyAudio: vi.fn(),
  uploadLegacyImage: vi.fn(),
}));
vi.mock('@/lib/services/legacyLibrary', async (orig) => ({ ...(await orig<object>()), ...legacy }));

const api = vi.hoisted(() => ({
  uploadLibraryAsset: vi.fn(),
  updateRegistryAssetLibrary: vi.fn(),
  replaceRegistryAsset: vi.fn(),
  setRegistryAssetStatus: vi.fn(),
}));
vi.mock('@/lib/api/assets', () => api);
vi.mock('@/lib/utils/imageUpload', () => ({ compressImage: async (f: File) => f }));

import { replaceAudioAsset, setAudioStatus, updateAudioAsset, uploadAudioAsset } from './audioService';
import { setAssetStatus, updateAsset, uploadAsset } from './assetService';
import { getRegistryEntries, listRegistryEntries } from './assetRegistryService';

const mp3 = new File([new Uint8Array([1, 2, 3])], 'n.mp3', { type: 'audio/mpeg' });
const upload = { displayName: 'N', category: 'feedback' as const, tags: [], file: mp3 };

beforeEach(() => {
  vi.clearAllMocks();
  legacy.insertLegacyAudio.mockResolvedValue(row);
  legacy.updateLegacyAudio.mockResolvedValue(row);
  legacy.replaceLegacyAudio.mockResolvedValue(row);
  legacy.uploadLegacyImage.mockResolvedValue({ path: 'assets/animals/C__1.png', name: 'C__1.png', publicUrl: 'https://x/c' });
  api.uploadLibraryAsset.mockResolvedValue({ asset: { id: 'a1' }, created: true, audioAssetId: 'a1' });
  api.updateRegistryAssetLibrary.mockResolvedValue({ asset: null, audioAsset: { id: 'a1' } });
  api.replaceRegistryAsset.mockResolvedValue({ asset: { id: 'a1' }, audioAssetId: 'a1', repointed: { activities: 2, activityIds: [] } });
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
    expect(api.uploadLibraryAsset).not.toHaveBeenCalled();
    expect(api.updateRegistryAssetLibrary).not.toHaveBeenCalled();
    expect(api.replaceRegistryAsset).not.toHaveBeenCalled();
  });

  it('a partial failure reaches the caller', async () => {
    legacy.insertLegacyAudio.mockRejectedValue(new Error('uploaded but its library entry was not saved'));
    await expect(uploadAudioAsset(upload)).rejects.toThrow('library entry was not saved');
  });

  it('image upload stores the file directly', async () => {
    const png = new File([new Uint8Array([1])], 'c.png', { type: 'image/png' });
    const asset = await uploadAsset({ displayName: 'C', category: 'animals', tags: ['x'], file: png });
    expect(asset).toMatchObject({ id: 'assets/animals/C__1.png', registryId: null, category: 'animals', status: null });
    expect(api.uploadLibraryAsset).not.toHaveBeenCalled();
  });

  it('status changes and image edits are refused with a clear message', async () => {
    await expect(setAudioStatus('a1', 'retired')).rejects.toThrow(/not available on production/);
    await expect(setAssetStatus('a1', 'retired')).rejects.toThrow(/not available on production/);
    await expect(updateAsset('a1', { displayName: 'C', category: 'animals', tags: [] })).rejects.toThrow(/not available on production/);
    expect(api.setRegistryAssetStatus).not.toHaveBeenCalled();
  });

  it('registry reads answer nothing without querying the missing table', async () => {
    expect((await getRegistryEntries(['a1'])).size).toBe(0);
    expect(await listRegistryEntries('image')).toEqual([]);
    expect(fromTable).not.toHaveBeenCalledWith('assets');
  });
});

describe('DEV (asset registry)', () => {
  beforeEach(() => { env = 'dev'; });

  it('audio writes go through the assets function', async () => {
    await uploadAudioAsset(upload);
    await updateAudioAsset('a1', { displayName: 'M' });
    expect(await replaceAudioAsset('a1', upload)).toMatchObject({ repointedActivities: 2 });
    expect(api.uploadLibraryAsset).toHaveBeenCalledOnce();
    expect(api.updateRegistryAssetLibrary).toHaveBeenCalledOnce();
    expect(api.replaceRegistryAsset).toHaveBeenCalledOnce();
    expect(legacy.insertLegacyAudio).not.toHaveBeenCalled();
    expect(legacy.updateLegacyAudio).not.toHaveBeenCalled();
    expect(legacy.replaceLegacyAudio).not.toHaveBeenCalled();
  });

  it('registry reads query the assets table', async () => {
    await getRegistryEntries(['a1']);
    expect(fromTable).toHaveBeenCalledWith('assets');
  });
});
