/**
 * Image library service.
 *
 * Lists the `assets` registry's images together with the files under
 * `assets/<category>/` in the `curriculum-images` bucket that were stored
 * before the registry and are not registered yet. Where the backend has the
 * registry (`assetRegistry`, DEV) both lists are read from it (`GET /assets`,
 * `GET /assets/library/files`), and uploads, replaces, status changes and
 * edits of the display name, category and tags go through it too (`assets`
 * function, CM-B5), which names paths and writes the registry. Studio then
 * reads and writes no bucket and no table itself (D8, D9; CM-S4).
 *
 * Where the backend has no registry (PROD), the files are listed and an
 * upload is stored through `lib/services/legacyLibrary.ts`, and edits,
 * replaces and status changes are not available (every image is unregistered
 * there, so the screens disable them).
 */

import type { Asset, AssetCategory, AssetUploadData } from '@/lib/types/assets';
import { ASSET_CATEGORIES } from '@/lib/types/assets';
import type { PersonStatus, RegistryAsset, StatusFilter } from '@/lib/types/assetRegistry';
import { compressImage } from '@/lib/utils/imageUpload';
import { currentBackendCapabilities } from '@/lib/backend/useBackendCapabilities';
import {
  IMAGE_BUCKET,
  listLegacyFolder,
  notOnThisBackend,
  uploadLegacyImage,
} from '@/lib/services/legacyLibrary';
import {
  listLegacyLibraryFiles,
  replaceRegistryAsset,
  setRegistryAssetStatus,
  updateRegistryAssetLibrary,
  uploadLibraryAsset,
  type LibraryFile,
} from '@/lib/api/assets';
import { listAllRegistryAssets } from '@/lib/api/assetSearch';
import { describeLabel, matchesStatusFilter } from '@/lib/assets/label';

const ASSETS_FOLDER = 'assets';

export interface AssetFilters {
  category?: AssetCategory;
  searchQuery?: string;
  tags?: string[];
  /** Registry status (quarantined, orphan, ...) or `unregistered`. */
  status?: StatusFilter;
}

/**
 * Fetches the image library: registered images plus the files not yet in
 * the registry, newest first, with optional filtering.
 */
export async function getAssets(filters?: AssetFilters): Promise<Asset[]> {
  const registry = currentBackendCapabilities().assetRegistry;
  const [files, registered] = await Promise.all([
    registry ? listLegacyLibraryFiles('image') : listLegacyImageFiles(filters?.category),
    registry ? listAllRegistryAssets('image') : Promise.resolve([]),
  ]);

  const byPath = new Map<string, RegistryAsset>();
  for (const entry of registered) {
    if (entry.bucket === IMAGE_BUCKET) byPath.set(entry.path, entry);
  }

  // A stored file that the registry knows shows as the registered asset,
  // keeping its folder category and file-name display name.
  const merged: Asset[] = [];
  for (const file of files) {
    const asset = fileToAsset(file);
    if (!asset) continue;
    const entry = byPath.get(file.path);
    if (entry) byPath.delete(file.path);
    merged.push(entry ? withRegistryEntry(asset, entry) : asset);
  }
  byPath.forEach((entry) => merged.push(assetFromRegistry(entry)));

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

/** PROD: the files under `assets/<category>/`, read from the bucket (one category, or all). */
async function listLegacyImageFiles(category?: AssetCategory): Promise<LibraryFile[]> {
  // Derived from ASSET_CATEGORIES so adding a category needs one edit, not three
  const categories = category ? [category] : (Object.keys(ASSET_CATEGORIES) as AssetCategory[]);
  const results = await Promise.all(
    categories.map(async (cat) => {
      try {
        return await listLegacyFolder(IMAGE_BUCKET, `${ASSETS_FOLDER}/${cat}`);
      } catch (error) {
        // One named category that cannot be read is an error; one of many is skipped.
        if (category) throw error;
        console.warn(`Error fetching assets from ${cat}:`, error);
        return [];
      }
    })
  );
  return results.flat();
}

/** A known image category, else null (the registry keeps any slug; Studio shows its own). */
function imageCategory(value: string | null): AssetCategory | null {
  return value && value in ASSET_CATEGORIES ? (value as AssetCategory) : null;
}

/** The library folder category of a file directly in `assets/<category>/`, else null. */
function categoryOfPath(path: string): AssetCategory | null {
  const parts = path.split('/');
  return parts.length === 3 && parts[0] === ASSETS_FOLDER ? imageCategory(parts[1]) : null;
}

/** A stored file as a library entry; null when it is not in a category folder. */
function fileToAsset(file: LibraryFile): Asset | null {
  const category = categoryOfPath(file.path);
  if (!category) return null;
  const name = file.path.split('/').pop() ?? file.path;
  const now = new Date().toISOString();
  return {
    id: file.path,
    registryId: null,
    name,
    displayName: extractDisplayNameFromFilename(name),
    url: file.url,
    category,
    status: null,
    label: null,
    tags: extractTagsFromFilename(name),
    createdAt: file.createdAt || now,
    updatedAt: file.updatedAt || now,
    fileSize: file.bytes ?? undefined,
  };
}

function withRegistryEntry(asset: Asset, entry: RegistryAsset): Asset {
  return {
    ...asset,
    id: entry.id,
    registryId: entry.id,
    displayName: entry.library.displayName ?? asset.displayName,
    category: imageCategory(entry.library.category) ?? asset.category,
    tags: entry.library.tags.length > 0 ? entry.library.tags : asset.tags,
    status: entry.status,
    label: entry.label,
    fileSize: entry.bytes,
    dimensions:
      entry.width && entry.height ? { width: entry.width, height: entry.height } : asset.dimensions,
  };
}

/** The library entry of a registered image (backend-named path), named and filed by its library fields. */
export function assetFromRegistry(entry: RegistryAsset): Asset {
  const name = entry.path.split('/').pop() ?? entry.path;
  return {
    id: entry.id,
    registryId: entry.id,
    name,
    displayName: entry.library.displayName ?? describeLabel(entry.label) ?? 'Unlabelled image',
    url: entry.url,
    category: imageCategory(entry.library.category) ?? categoryOfPath(entry.path),
    status: entry.status,
    label: entry.label,
    tags: entry.library.tags,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    fileSize: entry.bytes,
    dimensions:
      entry.width && entry.height ? { width: entry.width, height: entry.height } : undefined,
  };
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
