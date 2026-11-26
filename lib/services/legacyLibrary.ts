/**
 * Library writes for a backend without the asset registry (PROD today).
 *
 * The PRODUCTION backend has no `assets` edge function and no `assets` table
 * (`assetRegistry` off in `lib/backend/capabilities.ts`), so Studio writes the
 * library itself as it did before CM-S4 (2f3a7a2):
 * - audio: a file in `curriculum-audio/audio/<category>/` plus its
 *   `audio_assets` row; an edit updates the row; a replace overwrites the file
 *   at the same path (so every activity that plays it gets the new clip) and
 *   updates the row;
 * - images: a file in `curriculum-images/assets/<category>/` (no table).
 *
 * PROD's policies (checked 2026-11-25): staff may INSERT into both buckets,
 * UPDATE `curriculum-audio` objects, and INSERT/UPDATE `audio_assets`. No
 * one may delete from either bucket or update `curriculum-images` objects, so
 * image edits and replaces cannot be done here, and a file whose row was not
 * saved cannot be removed: that partial failure is reported, never hidden.
 *
 * RELEASE CHECKLIST: delete this file with `lib/backend/capabilities.ts`.
 */

import { createClient } from '@/lib/supabase/client';
import type { AudioCategory } from '@/lib/types/audio';

export const AUDIO_BUCKET = 'curriculum-audio';
export const IMAGE_BUCKET = 'curriculum-images';

/** An `audio_assets` row (PROD and DEV have the same columns). */
export interface AudioAssetRow {
  id: string;
  name: string;
  display_name: string;
  storage_path: string;
  category: AudioCategory;
  tags: string[];
  duration_ms: number | null;
  file_size: number | null;
  mime_type: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

/**
 * The file was stored but its library row was not written. The message says
 * what happened to the file, so the person knows the library is not in step.
 */
export class PartialLibraryWriteError extends Error {
  constructor(
    message: string,
    readonly bucket: string,
    readonly path: string,
    /** True when the stored file is still there (it could not be removed, or must stay). */
    readonly fileLeft: boolean,
  ) {
    super(message);
    this.name = 'PartialLibraryWriteError';
  }
}

/** The `<displayName>__<timestamp>.<ext>` file name the library used before CM-S4. */
export function libraryFileName(displayName: string, originalName: string, fallbackExt: string): string {
  const extension = originalName.includes('.') ? originalName.split('.').pop() || fallbackExt : fallbackExt;
  const safe = displayName.replace(/[^a-zA-Z0-9\s-]/g, '').trim().replace(/\s+/g, '-') || 'file';
  return `${safe}__${Date.now()}.${extension}`;
}

/**
 * Read an audio file's duration (ms) in the browser via an <audio> element.
 * Null when it cannot be read; the row then stores NULL rather than a guess.
 */
export async function getAudioDurationMs(file: Blob): Promise<number | null> {
  if (typeof window === 'undefined' || typeof window.Audio === 'undefined') return null;
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new window.Audio();
    const finish = (value: number | null) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    audio.onloadedmetadata = () => {
      const seconds = audio.duration;
      finish(Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : null);
    };
    audio.onerror = () => finish(null);
    audio.src = url;
  });
}

export interface LegacyAudioUpload {
  file: File;
  displayName: string;
  category: AudioCategory;
  tags: string[];
  metadata: Record<string, unknown>;
}

/** Stores a new clip and writes its `audio_assets` row. */
export async function insertLegacyAudio(input: LegacyAudioUpload): Promise<AudioAssetRow> {
  const supabase = createClient();
  const { file, displayName, category, tags, metadata } = input;
  const durationMs = await getAudioDurationMs(file);
  const name = libraryFileName(displayName, file.name, 'mp3');
  const storagePath = `audio/${category}/${name}`;

  const { error: uploadError } = await supabase.storage
    .from(AUDIO_BUCKET)
    .upload(storagePath, file, { cacheControl: '31536000', upsert: false, contentType: file.type || undefined });
  if (uploadError) throw new Error(`Failed to upload audio: ${uploadError.message}`);

  const { data: row, error: insertError } = await supabase
    .from('audio_assets')
    .insert({
      name,
      display_name: displayName,
      storage_path: storagePath,
      category,
      tags,
      duration_ms: durationMs,
      file_size: file.size,
      mime_type: file.type || 'audio/mpeg',
      metadata,
    })
    .select()
    .single();

  if (insertError || !row) {
    const reason = insertError?.message ?? 'no row was returned';
    // Storage answers a remove it may not do (no delete policy on PROD) with
    // an empty list, not an error: only a listed object was really removed.
    const { data: removed } = await supabase.storage.from(AUDIO_BUCKET).remove([storagePath]);
    const fileLeft = !removed || removed.length === 0;
    throw new PartialLibraryWriteError(
      `The audio file was uploaded but its library entry was not saved (${reason}), so it is not in the library. ` +
        (fileLeft
          ? `The uploaded file could not be removed and is left at ${AUDIO_BUCKET}/${storagePath}.`
          : 'The uploaded file was removed; try again.'),
      AUDIO_BUCKET,
      storagePath,
      fileLeft,
    );
  }
  return row as AudioAssetRow;
}

export interface LegacyAudioFields {
  displayName?: string;
  category?: AudioCategory;
  tags?: string[];
  metadata?: Record<string, unknown>;
}

function rowFields(fields: LegacyAudioFields): Record<string, unknown> {
  const update: Record<string, unknown> = {};
  if (fields.displayName !== undefined) update.display_name = fields.displayName;
  if (fields.category !== undefined) update.category = fields.category;
  if (fields.tags !== undefined) update.tags = fields.tags;
  if (fields.metadata !== undefined) update.metadata = fields.metadata;
  return update;
}

/** Updates a clip's display name, category, tags or metadata (the file and its path stay). */
export async function updateLegacyAudio(id: string, fields: LegacyAudioFields): Promise<AudioAssetRow> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('audio_assets')
    .update(rowFields(fields))
    .eq('id', id)
    .select()
    .single();
  if (error || !data) throw new Error(`Failed to update audio: ${error?.message ?? 'the row was not found'}`);
  return data as AudioAssetRow;
}

/**
 * Replaces a clip's file in place: the new bytes go to the same path, so every
 * activity that plays it gets the new clip, then the row takes the new size,
 * duration and fields (metadata merged). A short cache keeps the old bytes
 * from being served for long.
 */
export async function replaceLegacyAudio(
  id: string,
  input: LegacyAudioFields & { file: File },
): Promise<AudioAssetRow> {
  const supabase = createClient();
  const { file, metadata, ...fields } = input;
  const durationMs = await getAudioDurationMs(file);

  const { data: existing, error: fetchError } = await supabase
    .from('audio_assets')
    .select('storage_path, metadata')
    .eq('id', id)
    .single();
  if (fetchError || !existing) {
    throw new Error(`Failed to find the audio to replace: ${fetchError?.message ?? 'the row was not found'}`);
  }
  const storagePath = existing.storage_path as string;

  const { error: uploadError } = await supabase.storage
    .from(AUDIO_BUCKET)
    .upload(storagePath, file, { cacheControl: '60', upsert: true, contentType: file.type || undefined });
  if (uploadError) throw new Error(`Failed to replace audio: ${uploadError.message}`);

  const { data: row, error: updateError } = await supabase
    .from('audio_assets')
    .update({
      ...rowFields(fields),
      duration_ms: durationMs,
      file_size: file.size,
      mime_type: file.type || 'audio/mpeg',
      metadata: { ...((existing.metadata as Record<string, unknown> | null) ?? {}), ...(metadata ?? {}) },
    })
    .eq('id', id)
    .select()
    .single();
  if (updateError || !row) {
    throw new PartialLibraryWriteError(
      `The new audio file replaced the old one (activities that use it now play the new clip), but its library details were not saved (${updateError?.message ?? 'no row was returned'}). The library still shows the old name, length and size.`,
      AUDIO_BUCKET,
      storagePath,
      true,
    );
  }
  return row as AudioAssetRow;
}

/** Stores a new image under `assets/<category>/`; the library lists that folder. */
export async function uploadLegacyImage(
  file: File,
  displayName: string,
  category: string,
): Promise<{ path: string; name: string; publicUrl: string }> {
  const supabase = createClient();
  const name = libraryFileName(displayName, file.name, 'png');
  const path = `assets/${category}/${name}`;
  const { error } = await supabase.storage
    .from(IMAGE_BUCKET)
    .upload(path, file, { cacheControl: '31536000', upsert: false, contentType: file.type || undefined });
  if (error) throw new Error(`Failed to upload image: ${error.message}`);
  const { data: { publicUrl } } = supabase.storage.from(IMAGE_BUCKET).getPublicUrl(path);
  return { path, name, publicUrl };
}

/** The error for a library action the PRODUCTION backend cannot do yet. */
export function notOnThisBackend(action: string): Error {
  return new Error(
    `${action} is not available on production yet: the production backend has no asset registry. Switch to dev, or wait for the backend release.`,
  );
}
