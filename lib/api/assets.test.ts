import { beforeEach, describe, expect, it, vi } from 'vitest';
import { backendCapabilitiesFor } from '@/lib/backend/capabilities';

let env = 'prod';
vi.mock('@/lib/backend/useBackendCapabilities', () => ({
  currentBackendCapabilities: () => backendCapabilitiesFor(env),
}));
const fetchWithAuth = vi.hoisted(() => vi.fn());
vi.mock('./client', () => ({ ApiError: class extends Error {}, fetchWithAuth }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));

import {
  clearLetterSoundFlag,
  flagLetterSound,
  getRegistryAsset,
  labelRegistryAsset,
  listLetterSoundFlags,
} from './assets';

beforeEach(() => fetchWithAuth.mockReset());

describe('the asset registry capability', () => {
  it('is on for dev only; an unknown environment fails closed', () => {
    expect(backendCapabilitiesFor('dev').assetRegistry).toBe(true);
    expect(backendCapabilitiesFor('prod').assetRegistry).toBe(false);
    expect(backendCapabilitiesFor('staging').assetRegistry).toBe(false);
  });
});

describe('registry-only routes on PROD', () => {
  beforeEach(() => { env = 'prod'; });

  it('reads answer nothing and writes are refused, without a request', async () => {
    expect(await getRegistryAsset('a1')).toBeNull();
    expect(await listLetterSoundFlags()).toEqual([]);
    await expect(labelRegistryAsset('a1', {} as never)).rejects.toThrow(/not available on production/);
    await expect(flagLetterSound('a1', { reason: 'other', note: 'x' } as never)).rejects.toThrow(/not available on production/);
    await expect(clearLetterSoundFlag('a1')).rejects.toThrow(/not available on production/);
    expect(fetchWithAuth).not.toHaveBeenCalled();
  });
});

describe('registry-only routes on DEV', () => {
  beforeEach(() => { env = 'dev'; });

  it('call the assets function', async () => {
    fetchWithAuth.mockResolvedValue({ items: [] });
    await listLetterSoundFlags();
    expect(fetchWithAuth).toHaveBeenCalledWith('/assets/letter-sounds/review-flags');
  });
});
