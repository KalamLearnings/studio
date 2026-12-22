/**
 * Audio Service Layer
 *
 * The audio library. Where the backend has the asset registry
 * (`assetRegistry`, DEV), everything goes through it: the list is read from
 * `GET /assets/library/audio` (the catalogue with each clip's registry status
 * and label), uploads, replaces, status changes and edits of the display
 * name, category, tags and metadata go through the `assets` function (CM-B5,
 * CM-S4), and a spoken clip kept by URL is made and stored by `POST
 * /tts/clips`. Studio then reads and writes no table and no bucket itself.
 * Where it does not (PROD), the list, uploads, edits and replaces go through
 * `lib/services/legacyLibrary.ts` and status changes are not available.
 * Studio never deletes a file (D9).
 */

import type { AudioAsset, AudioCategory, AudioUploadData } from '@/lib/types/audio';
import { SUPPORTED_AUDIO_TYPES, MAX_AUDIO_FILE_SIZE } from '@/lib/types/audio';
import type { AssetProvenance, PersonStatus, StatusFilter } from '@/lib/types/assetRegistry';
import { currentBackendCapabilities } from '@/lib/backend/useBackendCapabilities';
import {
  AUDIO_BUCKET,
  insertLegacyAudio,
  listLegacyAudioRows,
  notOnThisBackend,
  replaceLegacyAudio,
  updateLegacyAudio,
  uploadLegacySpeech,
  type AudioAssetRow,
} from '@/lib/services/legacyLibrary';
import {
  getAudioLibraryItem,
  listAudioLibrary,
  replaceRegistryAsset,
  setRegistryAssetStatus,
  updateRegistryAssetLibrary,
  uploadLibraryAsset,
  type AudioLibraryItem,
} from '@/lib/api/assets';
import { storeSpeechClip, synthesizeSpeech, type SpeechPurpose, type SpeechRequest } from '@/lib/api/tts';
import { matchesStatusFilter } from '@/lib/assets/label';
import { publicFileUrl } from '@/lib/utils/publicFileUrl';

/** Where a clip kept by URL is stored when Studio stores it itself (PROD). */
const LEGACY_SPEECH_FOLDER: Record<SpeechPurpose, string> = {
  conditional_audio: 'audio/conditional',
  book_narration: 'books',
};

/**
 * Makes a spoken clip from text, stores it and returns its FULL public URL,
 * for the places that keep a clip by URL outside the library: an activity's
 * conditional audio and a book page's narration.
 *
 * Where the backend has `/tts/clips` it makes, stores and registers the clip.
 * On PROD the backend only makes it and Studio stores the file.
 *
 * The URL is fully qualified because the schema's audio_url is .url() and the
 * mobile player uses the value as it is, with no resolver.
 */
export async function generateStoredSpeech(
  request: SpeechRequest & { purpose: SpeechPurpose },
): Promise<string> {
  if (currentBackendCapabilities().assetRegistry) {
    return (await storeSpeechClip(request)).url;
  }
  const { bytes, contentType } = await synthesizeSpeech(request);
  const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return uploadLegacySpeech(bytes, `${LEGACY_SPEECH_FOLDER[request.purpose]}/${unique}.mp3`, contentType);
}

/** Conditional-response audio (Arabic) for an activity: the stored clip's URL. */
export function generateConditionalAudio(text: string, voiceId?: string): Promise<string> {
  return generateStoredSpeech({ text, voiceId, language: 'ar', purpose: 'conditional_audio' });
}

/**
 * Resolve an audio reference to a playable URL.
 *
 * The backend stores instruction audio as a RELATIVE storage path (e.g.
 * `instructions/foo.mp3`) so it is portable across environments. Such a path is
 * not playable as-is: a browser resolves it against the current page origin
 * and 404s. This converts a relative bucket path into the environment's public
 * URL, while passing through values that are already playable (absolute
 * http(s) URLs and blob: URLs).
 *
 * Returns null for empty input.
 */
export function resolveAudioUrl(ref: string | null | undefined): string | null {
  if (!ref) return null;
  if (/^(https?:|blob:|data:)/.test(ref)) return ref;
  return publicFileUrl(AUDIO_BUCKET, ref);
}

export interface AudioFilters {
  category?: AudioCategory;
  searchQuery?: string;
  tags?: string[];
  /** Registry status (quarantined, orphan, ...) or `unregistered`. */
  status?: StatusFilter;
}

/**
 * Append a version query derived from `updatedAt` so Studio fetches fresh bytes
 * after an in-place overwrite (PROD's replace). The storage path, and so the
 * URL activity configs hold, is unchanged: only Studio's own reads bust the
 * browser/CDN cache.
 */
function withCacheBuster(publicUrl: string, updatedAt: string): string {
  if (!updatedAt) return publicUrl;
  const version = Date.parse(updatedAt);
  if (Number.isNaN(version)) return publicUrl;
  const separator = publicUrl.includes('?') ? '&' : '?';
  return `${publicUrl}${separator}v=${version}`;
}

/** A library clip from the backend's list, with its registry status and label. */
function itemToAudioAsset(item: AudioLibraryItem): AudioAsset {
  return {
    id: item.id,
    name: item.name,
    displayName: item.displayName,
    url: withCacheBuster(item.url, item.updatedAt),
    storagePath: item.storagePath,
    category: item.category,
    tags: item.tags || [],
    durationMs: item.durationMs ?? undefined,
    fileSize: item.fileSize ?? undefined,
    mimeType: item.mimeType,
    metadata: item.metadata ?? undefined,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    status: item.asset?.status ?? null,
    label: item.asset?.label ?? null,
  };
}

/** A library clip from an `audio_assets` row (PROD: no registry, so no status or label). */
function rowToAudioAsset(row: AudioAssetRow): AudioAsset {
  return {
    id: row.id,
    name: row.name,
    displayName: row.display_name,
    url: withCacheBuster(publicFileUrl(AUDIO_BUCKET, row.storage_path), row.updated_at),
    storagePath: row.storage_path,
    category: row.category,
    tags: row.tags || [],
    durationMs: row.duration_ms ?? undefined,
    fileSize: row.file_size ?? undefined,
    mimeType: row.mime_type,
    metadata: row.metadata ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    status: null,
    label: null,
  };
}

/**
 * The audio library, newest first, with optional filtering. The category is
 * filtered where the list is read; tags, the search term and the status here.
 */
export async function getAudioAssets(filters?: AudioFilters): Promise<AudioAsset[]> {
  const assets = currentBackendCapabilities().assetRegistry
    ? (await listAudioLibrary(filters?.category)).map(itemToAudioAsset)
    : (await listLegacyAudioRows(filters?.category)).map(rowToAudioAsset);

  const wantedTags = filters?.tags ?? [];
  // Search matches display name, name, and tags (substring, case-insensitive).
  const term = filters?.searchQuery?.toLowerCase();
  return assets.filter(
    (asset) =>
      wantedTags.every((tag) => asset.tags.includes(tag)) &&
      (!term ||
        asset.displayName?.toLowerCase().includes(term) ||
        asset.name?.toLowerCase().includes(term) ||
        asset.tags.some((tag) => tag.toLowerCase().includes(term))) &&
      (!filters?.status || matchesStatusFilter(asset.status, filters.status)),
  );
}

/** One clip of the library as the backend has it now; null when it has none. */
async function getAudioAsset(id: string): Promise<AudioAsset | null> {
  const item = await getAudioLibraryItem(id);
  return item ? itemToAudioAsset(item) : null;
}

/**
 * Validates audio file before upload
 */
function validateAudioFile(file: File): void {
  if (!SUPPORTED_AUDIO_TYPES.includes(file.type)) {
    throw new Error(`Unsupported audio format: ${file.type}. Supported: MP3, WAV, OGG, M4A`);
  }

  if (file.size > MAX_AUDIO_FILE_SIZE) {
    throw new Error(`File too large. Maximum size is 10MB`);
  }
}

/**
 * The provenance of a library clip made by the `/tts` function (ElevenLabs),
 * from the catalogue metadata the audio form writes; null for an upload.
 */
function ttsProvenance(metadata: Record<string, unknown> | undefined): AssetProvenance | null {
  const text = metadata?.ttsText;
  const voiceId = metadata?.voiceId;
  if (typeof text !== 'string' || typeof voiceId !== 'string' || !voiceId) return null;
  return {
    provider: 'elevenlabs',
    model: null,
    voiceId,
    promptVersion: null,
    request: { text, language: 'ar' },
  };
}

/**
 * Uploads a new audio asset through the backend (`POST /assets/library`).
 * The backend measures the file, names its path and writes both the `assets`
 * and the `audio_assets` rows under one id; the same file uploaded twice
 * answers the asset already registered.
 */
export async function uploadAudioAsset(data: AudioUploadData): Promise<AudioAsset> {
  const { displayName, file, category, tags, metadata } = data;

  validateAudioFile(file);

  if (!currentBackendCapabilities().assetRegistry) {
    const row = await insertLegacyAudio({ file, displayName, category, tags, metadata: metadata || {} });
    return rowToAudioAsset(row);
  }

  const provenance = ttsProvenance(metadata);
  const result = await uploadLibraryAsset({
    file,
    displayName,
    category,
    tags,
    metadata: metadata || {},
    ...(provenance ? { provenance, locale: 'ar' } : {}),
  });

  const audioId = result.audioAssetId ?? result.asset.id;
  const asset = await getAudioAsset(audioId);
  if (!asset) {
    throw new Error('The audio was stored but its library row could not be read');
  }
  return asset;
}

/**
 * Updates the library fields (display name, category, tags, metadata) through
 * the backend (`PUT /assets/:assetId/library`), which writes the
 * `audio_assets` row and the `assets` row of the same id. The file, its path
 * and its label are untouched.
 */
export async function updateAudioAsset(
  id: string,
  updates: Partial<Pick<AudioAsset, 'displayName' | 'category' | 'tags' | 'metadata'>>
): Promise<AudioAsset> {
  if (!currentBackendCapabilities().assetRegistry) {
    return rowToAudioAsset(await updateLegacyAudio(id, updates));
  }
  await updateRegistryAssetLibrary(id, {
    ...(updates.displayName !== undefined ? { displayName: updates.displayName } : {}),
    ...(updates.category !== undefined ? { category: updates.category } : {}),
    ...(updates.tags !== undefined ? { tags: updates.tags } : {}),
    ...(updates.metadata !== undefined ? { metadata: updates.metadata } : {}),
  });
  const asset = await getAudioAsset(id);
  if (!asset) throw new Error('The audio was updated but its library row could not be read');
  return asset;
}

/**
 * Replaces the file of a library clip ("Replace with File", "Regenerate from
 * Text"). Without the registry (PROD) the file is overwritten in place
 * (`replaceLegacyAudio`). Otherwise through the backend
 * (`POST /assets/:assetId/replace`). The new file
 * gets a new id and its own library row; the old clip becomes `superseded`
 * and stays stored. Every activity that used the old clip now uses the new
 * one (the backend repoints them in the same transaction). Returns the new
 * clip and how many activities were repointed.
 */
export async function replaceAudioAsset(
  id: string,
  data: Omit<AudioUploadData, 'file'> & { file: File },
): Promise<{ audio: AudioAsset; repointedActivities: number }> {
  validateAudioFile(data.file);
  if (!currentBackendCapabilities().assetRegistry) {
    // In place: the same id and path, so no activity needs repointing.
    const row = await replaceLegacyAudio(id, data);
    return { audio: rowToAudioAsset(row), repointedActivities: 0 };
  }
  const provenance = ttsProvenance(data.metadata);
  const result = await replaceRegistryAsset(id, {
    file: data.file,
    displayName: data.displayName,
    category: data.category,
    tags: data.tags,
    ...(data.metadata ? { metadata: data.metadata } : {}),
    ...(provenance ? { provenance } : {}),
  });
  const asset = await getAudioAsset(result.audioAssetId ?? result.asset.id);
  if (!asset) throw new Error('The new audio was stored but its library row could not be read');
  return { audio: asset, repointedActivities: result.repointed.activities };
}

/**
 * Changes a clip's registry status (`PUT /assets/:assetId/status`): retire,
 * or make active again. Nothing is deleted; the clip keeps playing wherever
 * it is already used. Returns the clip with its new status.
 */
export async function setAudioStatus(id: string, status: PersonStatus): Promise<AudioAsset> {
  if (!currentBackendCapabilities().assetRegistry) throw notOnThisBackend('Retiring or restoring audio');
  await setRegistryAssetStatus(id, status);
  const asset = await getAudioAsset(id);
  if (!asset) throw new Error('The status was changed but the library row could not be read');
  return asset;
}
