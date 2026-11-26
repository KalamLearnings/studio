/**
 * Image library service.
 *
 * Lists the `assets` registry's images (staff read) together with the legacy
 * files under `assets/<category>/` in the `curriculum-images` bucket that are
 * not registered yet. Uploads, replaces, status changes and edits of the
 * display name, category and tags go through the backend (`assets`
 * function, CM-B5), which names paths and writes the registry. Studio never
 * writes, moves or deletes image files or registry rows itself (D8, D9; CM-S4).
 *
 * Where the backend has no registry (`assetRegistry` off, PROD), an upload
 * stores the file under `assets/<category>/` itself (`legacyLibrary.ts`), and
 * edits, replaces and status changes are not available (every image is
 * unregistered there, so the screens disable them).
 */

import { createClient } from '@/lib/supabase/client';
import type { Asset, AssetCategory, AssetUploadData } from '@/lib/types/assets';
import { ASSET_CATEGORIES } from '@/lib/types/assets';
import type { PersonStatus, RegistryAsset, StatusFilter } from '@/lib/types/assetRegistry';
import { compressImage } from '@/lib/utils/imageUpload';
import { currentBackendCapabilities } from '@/lib/backend/useBackendCapabilities';
import { notOnThisBackend, uploadLegacyImage } from '@/lib/services/legacyLibrary';
import {
  replaceRegistryAsset,
  setRegistryAssetStatus,
  updateRegistryAssetLibrary,
  uploadLibraryAsset,
} from '@/lib/api/assets';
import {
  listRegistryEntries,
  registryPublicUrl,
  type RegistryEntry,
} from '@/lib/services/assetRegistryService';
import { describeLabel, matchesStatusFilter } from '@/lib/assets/label';

const BUCKET_NAME = 'curriculum-images';
const ASSETS_FOLDER = 'assets';

export interface AssetFilters {
  category?: AssetCategory;
  searchQuery?: string;
  tags?: string[];
  /** Registry status (quarantined, orphan, ...) or `unregistered`. */
  status?: StatusFilter;
}

/**
 * Fetches the image library: registered images plus legacy files not yet in
 * the registry, newest first, with optional filtering.
 */
export async function getAssets(filters?: AssetFilters): Promise<Asset[]> {
  const [legacy, registered] = await Promise.all([
    listLegacyFiles(filters?.category),
    listRegistryEntries('image'),
  ]);

  const byPath = new Map<string, RegistryEntry>();
  for (const entry of registered) {
    if (entry.bucket === BUCKET_NAME) byPath.set(entry.path, entry);
  }

  // A legacy file that the registry knows shows as the registered asset,
  // keeping its folder category and file-name display name.
  const merged: Asset[] = legacy.map((asset) => {
    const entry = byPath.get(asset.id);
    if (!entry) return asset;
    byPath.delete(asset.id);
    return withRegistryEntry(asset, entry);
  });
  byPath.forEach((entry) => merged.push(registeredOnlyAsset(entry)));

  merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const query = filters?.searchQuery?.toLowerCase();
  return merged.filter(
    (asset) =>
      (!filters?.category || asset.category === filters.category) &&
      matchesStatusFilter(asset.status, filters?.status) &&
      (!query ||
        asset.name.toLowerCase().includes(query) ||
        asset.displayName.toLowerCase().includes(query) ||
        asset.tags.some((tag) => tag.toLowerCase().includes(query)) ||
        (describeLabel(asset.label) ?? '').toLowerCase().includes(query))
  );
}

/** The legacy files under `assets/<category>/` (one category, or all). */
async function listLegacyFiles(category?: AssetCategory): Promise<Asset[]> {
  const supabase = createClient();
  // Derived from ASSET_CATEGORIES so adding a category needs one edit, not three
  const categories = category ? [category] : (Object.keys(ASSET_CATEGORIES) as AssetCategory[]);

  const results = await Promise.all(
    categories.map(async (cat) => {
      const folderPath = `${ASSETS_FOLDER}/${cat}`;
      const { data: files, error } = await supabase.storage
        .from(BUCKET_NAME)
        .list(folderPath, {
          limit: 1000,
          sortBy: { column: 'created_at', order: 'desc' },
        });

      if (error) {
        if (category) {
          console.error('Error fetching assets:', error);
          throw new Error(`Failed to fetch assets: ${error.message}`);
        }
        console.warn(`Error fetching assets from ${cat}:`, error);
        return [];
      }

      return files ? convertFilesToAssets(files, cat, supabase) : [];
    })
  );
  return results.flat();
}

/** A known image category, else null (the registry keeps any slug; Studio shows its own). */
function imageCategory(value: string | null): AssetCategory | null {
  return value && value in ASSET_CATEGORIES ? (value as AssetCategory) : null;
}

function withRegistryEntry(asset: Asset, entry: RegistryEntry): Asset {
  return {
    ...asset,
    id: entry.id,
    registryId: entry.id,
    displayName: entry.displayName ?? asset.displayName,
    category: imageCategory(entry.category) ?? asset.category,
    tags: entry.tags.length > 0 ? entry.tags : asset.tags,
    status: entry.status,
    label: entry.label,
    fileSize: entry.bytes,
    dimensions:
      entry.width && entry.height ? { width: entry.width, height: entry.height } : asset.dimensions,
  };
}

/** The legacy folder category of a path (`assets/<category>/...`), else null. */
function categoryOfPath(path: string): AssetCategory | null {
  const [folder, cat] = path.split('/');
  return folder === ASSETS_FOLDER && !!cat && cat in ASSET_CATEGORIES ? (cat as AssetCategory) : null;
}

/** A registered image (backend-named path), named and filed by its library fields. */
function registeredOnlyAsset(entry: RegistryEntry): Asset {
  const name = entry.path.split('/').pop() ?? entry.path;
  return {
    id: entry.id,
    registryId: entry.id,
    name,
    displayName: entry.displayName ?? describeLabel(entry.label) ?? 'Unlabelled image',
    url: registryPublicUrl(entry),
    category: imageCategory(entry.category) ?? categoryOfPath(entry.path),
    status: entry.status,
    label: entry.label,
    tags: entry.tags,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    fileSize: entry.bytes,
    dimensions:
      entry.width && entry.height ? { width: entry.width, height: entry.height } : undefined,
  };
}

/** The library entry for an image the backend just registered. */
export function assetFromRegistry(asset: RegistryAsset): Asset {
  return registeredOnlyAsset({
    id: asset.id,
    bucket: asset.bucket,
    path: asset.path,
    media: asset.media,
    mime: asset.mime,
    bytes: asset.bytes,
    width: asset.width,
    height: asset.height,
    durationMs: asset.durationMs,
    status: asset.status,
    supersededBy: asset.supersededBy,
    displayName: asset.library.displayName,
    category: asset.library.category,
    tags: asset.library.tags,
    label: asset.label,
    createdAt: asset.createdAt,
    updatedAt: asset.updatedAt,
  });
}

/**
 * Helper: Convert storage files to Asset objects
 */
function convertFilesToAssets(
  files: any[],
  category: AssetCategory,
  supabase: any
): Asset[] {
  return files
    .filter(file => {
      // Skip folders and hidden files
      const isHidden = file.name.startsWith('.');
      const isEmpty = !file.name || file.name.length === 0;
      return !isHidden && !isEmpty;
    })
    .map(file => {
      const filePath = `${ASSETS_FOLDER}/${category}/${file.name}`;

      const { data: { publicUrl } } = supabase.storage
        .from(BUCKET_NAME)
        .getPublicUrl(filePath);

      return {
        id: filePath,
        registryId: null,
        name: file.name,
        displayName: extractDisplayNameFromFilename(file.name),
        url: publicUrl,
        category,
        status: null,
        label: null,
        tags: extractTagsFromFilename(file.name),
        createdAt: file.created_at || new Date().toISOString(),
        updatedAt: file.updated_at || new Date().toISOString(),
        fileSize: file.metadata?.size,
      };
    });
}

/**
 * Uploads a new image through the backend (`POST /assets/library`). The
 * backend names the path, registers the file and keeps its display name,
 * category and tags; with no label it starts quarantined until a person
 * labels it.
 */
export async function uploadAsset(data: AssetUploadData): Promise<Asset> {
  const { displayName, category, file, tags } = data;
  const compressedFile = await compressImage(file);
  if (!currentBackendCapabilities().assetRegistry) {
    const stored = await uploadLegacyImage(compressedFile, displayName, category);
    const now = new Date().toISOString();
    return {
      id: stored.path,
      registryId: null,
      name: stored.name,
      displayName,
      url: stored.publicUrl,
      category,
      status: null,
      label: null,
      tags,
      createdAt: now,
      updatedAt: now,
      fileSize: compressedFile.size,
    };
  }
  const result = await uploadLibraryAsset({ file: compressedFile, displayName, category, tags });
  return assetFromRegistry(result.asset);
}

export interface AssetEditData {
  displayName: string;
  category: AssetCategory;
  tags: string[];
  /** A new file: replaces the image (the old one is superseded, never deleted). */
  file?: File;
}

/**
 * Saves the image edit form through the backend. Without a file: the library
 * fields (`PUT /assets/:assetId/library`). With a file: a replace (`POST
 * /assets/:assetId/replace`); the new image gets a new id, the old one is
 * superseded and stays stored, and every activity that used it now uses the
 * new one. Returns the image as it now is (the new one after a replace) and
 * how many activities were repointed (0 without a file).
 */
export async function updateAsset(
  registryId: string,
  data: AssetEditData,
): Promise<{ asset: Asset; repointedActivities: number }> {
  if (!currentBackendCapabilities().assetRegistry) throw notOnThisBackend('Editing or replacing an image');
  const { displayName, category, tags, file } = data;
  if (file) {
    const compressedFile = await compressImage(file);
    const result = await replaceRegistryAsset(registryId, {
      file: compressedFile,
      displayName,
      category,
      tags,
    });
    return {
      asset: assetFromRegistry(result.asset),
      repointedActivities: result.repointed.activities,
    };
  }
  const result = await updateRegistryAssetLibrary(registryId, { displayName, category, tags });
  if (!result.asset) throw new Error('The image is not in the registry');
  return { asset: assetFromRegistry(result.asset), repointedActivities: 0 };
}

/** Retires an image or makes it active again (`PUT /assets/:assetId/status`); nothing is deleted. */
export async function setAssetStatus(registryId: string, status: PersonStatus): Promise<RegistryAsset> {
  if (!currentBackendCapabilities().assetRegistry) throw notOnThisBackend('Retiring or restoring an image');
  return setRegistryAssetStatus(registryId, status);
}

/**
 * Helper: Extract tags from filename
 * Expects format: tag1-tag2_timestamp_filename.ext
 */
function extractTagsFromFilename(filename: string): string[] {
  const parts = filename.split('_');
  if (parts.length > 1) {
    const tagsPart = parts[0];
    return tagsPart.split('-').filter(tag => tag.length > 0 && !/^\d+$/.test(tag));
  }
  return [];
}

/**
 * Helper: Extract display name from filename
 * Expects format: {displayName}__{timestamp}.{ext}
 * Falls back to filename without extension for legacy files
 */
function extractDisplayNameFromFilename(filename: string): string {
  // Remove extension
  const nameWithoutExt = filename.replace(/\.[^/.]+$/, '');

  // Check if it has our format (displayName__timestamp)
  if (nameWithoutExt.includes('__')) {
    const parts = nameWithoutExt.split('__');
    // Replace hyphens with spaces and capitalize
    return parts[0].replace(/-/g, ' ');
  }

  // Fallback for legacy files or files without our format
  // Just return the filename without extension
  return nameWithoutExt.replace(/-/g, ' ');
}
