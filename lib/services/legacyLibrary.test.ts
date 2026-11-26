import { beforeEach, describe, expect, it, vi } from 'vitest';

// A fake Supabase client: storage and `audio_assets` answers set per test.
const calls: { op: string; args: unknown[] }[] = [];
let uploadError: { message: string } | null = null;
let rowResult: { data: unknown; error: { message: string } | null } = { data: null, error: null };
let removed: unknown[] = [];
const existing: { data: unknown; error: { message: string } | null } = {
  data: { storage_path: 'audio/introduction/Old__1.mp3', metadata: { voiceId: 'v1' } },
  error: null,
};

function query(table: string) {
  let mode = 'select';
  const chain: Record<string, (...args: unknown[]) => unknown> = {
    insert: (...args) => { mode = 'insert'; calls.push({ op: `${table}.insert`, args }); return chain; },
    update: (...args) => { mode = 'update'; calls.push({ op: `${table}.update`, args }); return chain; },
    select: () => chain,
    eq: (...args) => { calls.push({ op: `${table}.eq`, args }); return chain; },
    single: async () => (mode === 'select' ? existing : rowResult),
  };
  return chain;
}

const fake = {
  from: (table: string) => query(table),
  storage: {
    from: (bucket: string) => ({
      upload: async (...args: unknown[]) => {
        calls.push({ op: `${bucket}.upload`, args });
        return { data: uploadError ? null : { path: args[0] }, error: uploadError };
      },
      remove: async (...args: unknown[]) => {
        calls.push({ op: `${bucket}.remove`, args });
        return { data: removed, error: null };
      },
      getPublicUrl: (path: string) => ({ data: { publicUrl: `https://prod.example/${bucket}/${path}` } }),
    }),
  },
};

vi.mock('@/lib/supabase/client', () => ({ createClient: () => fake }));

import {
  PartialLibraryWriteError,
  insertLegacyAudio,
  replaceLegacyAudio,
  updateLegacyAudio,
  uploadLegacyImage,
} from './legacyLibrary';

const file = (name: string, type: string) => new File([new Uint8Array([1, 2, 3])], name, { type });

beforeEach(() => {
  calls.length = 0;
  uploadError = null;
  rowResult = { data: { id: 'a1' }, error: null };
  removed = [];
});

describe('insertLegacyAudio', () => {
  const input = {
    file: file('clip.mp3', 'audio/mpeg'),
    displayName: "We're close!",
    category: 'introduction' as const,
    tags: ['t'],
    metadata: { ttsText: 'x' },
  };

  it('stores the file under audio/<category>/ and writes the audio_assets row', async () => {
    const row = await insertLegacyAudio(input);
    expect(row).toEqual({ id: 'a1' });
    const upload = calls.find((c) => c.op === 'curriculum-audio.upload')!;
    const path = upload.args[0] as string;
    expect(path).toMatch(/^audio\/introduction\/Were-close__\d+\.mp3$/);
    expect(upload.args[2]).toMatchObject({ upsert: false });
    const insert = calls.find((c) => c.op === 'audio_assets.insert')!;
    expect(insert.args[0]).toEqual({
      name: path.split('/').pop(),
      display_name: "We're close!",
      storage_path: path,
      category: 'introduction',
      tags: ['t'],
      duration_ms: null,
      file_size: 3,
      mime_type: 'audio/mpeg',
      metadata: { ttsText: 'x' },
    });
  });

  it('writes no row when the upload fails', async () => {
    uploadError = { message: 'denied' };
    await expect(insertLegacyAudio(input)).rejects.toThrow('Failed to upload audio: denied');
    expect(calls.some((c) => c.op === 'audio_assets.insert')).toBe(false);
  });

  it('reports a stored file whose row failed and could not be removed', async () => {
    rowResult = { data: null, error: { message: 'permission denied for table audio_assets' } };
    const err = await insertLegacyAudio(input).catch((e) => e);
    expect(err).toBeInstanceOf(PartialLibraryWriteError);
    expect(err.fileLeft).toBe(true);
    expect(err.message).toContain('was uploaded but its library entry was not saved');
    expect(err.message).toContain('permission denied for table audio_assets');
    expect(err.message).toContain(`curriculum-audio/${err.path}`);
    expect(calls.some((c) => c.op === 'curriculum-audio.remove')).toBe(true);
  });

  it('says so when the stored file was removed', async () => {
    rowResult = { data: null, error: { message: 'boom' } };
    removed = [{ name: 'x' }];
    const err = await insertLegacyAudio(input).catch((e) => e);
    expect(err).toBeInstanceOf(PartialLibraryWriteError);
    expect(err.fileLeft).toBe(false);
    expect(err.message).toContain('was removed');
  });
});

describe('updateLegacyAudio', () => {
  it('updates only the given fields', async () => {
    await updateLegacyAudio('a1', { displayName: 'New', category: 'feedback' });
    expect(calls.find((c) => c.op === 'audio_assets.update')!.args[0]).toEqual({
      display_name: 'New',
      category: 'feedback',
    });
    expect(calls.find((c) => c.op === 'audio_assets.eq')!.args).toEqual(['id', 'a1']);
  });

  it('throws when the row is not updated', async () => {
    rowResult = { data: null, error: { message: 'nope' } };
    await expect(updateLegacyAudio('a1', { tags: [] })).rejects.toThrow('Failed to update audio: nope');
  });
});

describe('replaceLegacyAudio', () => {
  it('overwrites the same path and merges the metadata', async () => {
    await replaceLegacyAudio('a1', { file: file('n.mp3', 'audio/mpeg'), metadata: { ttsText: 'y' } });
    const upload = calls.find((c) => c.op === 'curriculum-audio.upload')!;
    expect(upload.args[0]).toBe('audio/introduction/Old__1.mp3');
    expect(upload.args[2]).toMatchObject({ upsert: true, cacheControl: '60' });
    expect(calls.find((c) => c.op === 'audio_assets.update')!.args[0]).toMatchObject({
      file_size: 3,
      metadata: { voiceId: 'v1', ttsText: 'y' },
    });
  });

  it('reports a replaced file whose row was not updated', async () => {
    rowResult = { data: null, error: { message: 'boom' } };
    const err = await replaceLegacyAudio('a1', { file: file('n.mp3', 'audio/mpeg') }).catch((e) => e);
    expect(err).toBeInstanceOf(PartialLibraryWriteError);
    expect(err.message).toContain('replaced the old one');
    expect(err.message).toContain('boom');
  });
});

describe('uploadLegacyImage', () => {
  it('stores the image under assets/<category>/', async () => {
    const stored = await uploadLegacyImage(file('cat.png', 'image/png'), 'Cat', 'animals');
    expect(stored.path).toMatch(/^assets\/animals\/Cat__\d+\.png$/);
    expect(stored.publicUrl).toBe(`https://prod.example/curriculum-images/${stored.path}`);
  });
});
