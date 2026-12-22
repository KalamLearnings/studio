/**
 * Animation Upload Utilities
 *
 * Rive (.riv) animations for activities. Where the backend has the asset
 * registry (`assetRegistry`, DEV) an upload goes through it (`POST
 * /assets/library`, which stores and registers the file) and the list is the
 * registry's animations plus the files stored before it (`GET
 * /assets/library/files`). On PROD the files are listed and stored through
 * `lib/services/legacyLibrary.ts`.
 */

import { currentBackendCapabilities } from '@/lib/backend/useBackendCapabilities';
import { listLegacyLibraryFiles, uploadLibraryAsset, type LibraryFile } from '@/lib/api/assets';
import { listAllRegistryAssets } from '@/lib/api/assetSearch';
import { ANIMATION_BUCKET, listLegacyFolder, uploadLegacyAnimation } from '@/lib/services/legacyLibrary';
import type { AssetStatus, RegistryAsset } from '@/lib/types/assetRegistry';

const ANIMATIONS_FOLDER = 'activities';
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

/** Registry statuses that take an animation out of the picker. */
const HIDDEN_STATUSES: readonly AssetStatus[] = ['superseded', 'retired', 'broken'];

export interface AnimationAsset {
  /** The registry id when registered, else the storage path. */
  id: string;
  name: string;
  displayName: string;
  url: string;
  createdAt: string;
  fileSize?: number;
}

const fileName = (path: string) => path.split('/').pop() ?? path;

function fileToAnimation(file: LibraryFile): AnimationAsset {
  const name = fileName(file.path);
  return {
    id: file.path,
    name,
    displayName: extractDisplayName(name),
    url: file.url,
    createdAt: file.createdAt || new Date().toISOString(),
    fileSize: file.bytes ?? undefined,
  };
}

function registeredAnimation(asset: RegistryAsset): AnimationAsset {
  const name = fileName(asset.path);
  return {
    id: asset.id,
    name,
    displayName: asset.library.displayName ?? extractDisplayName(name),
    url: asset.url,
    createdAt: asset.createdAt,
    fileSize: asset.bytes,
  };
}

/**
 * Upload a .riv animation.
 *
 * Validates by extension rather than MIME type: browsers report .riv files
 * as application/octet-stream (or nothing), so file.type is unreliable. The
 * backend checks the file's own bytes.
 */
export async function uploadAnimation(file: File, displayName?: string): Promise<AnimationAsset> {
  if (!file.name.toLowerCase().endsWith('.riv')) {
    throw new Error('Invalid file type. Only Rive (.riv) files are allowed.');
  }

  if (file.size > MAX_FILE_SIZE) {
    throw new Error(`File too large. Maximum size is ${MAX_FILE_SIZE / 1024 / 1024}MB`);
  }

  const title = displayName || file.name.replace(/\.riv$/i, '');
  if (currentBackendCapabilities().assetRegistry) {
    const { asset } = await uploadLibraryAsset({ file, displayName: title });
    return registeredAnimation(asset);
  }

  const baseName = title.replace(/[^a-zA-Z0-9\s-]/g, '').replace(/\s+/g, '-');
  const stored = await uploadLegacyAnimation(file, `${ANIMATIONS_FOLDER}/${baseName}__${Date.now()}.riv`);
  return fileToAnimation(stored);
}

/**
 * List all uploaded animations, newest first.
 */
export async function listAnimations(): Promise<AnimationAsset[]> {
  if (!currentBackendCapabilities().assetRegistry) {
    return (await listLegacyFolder(ANIMATION_BUCKET, ANIMATIONS_FOLDER))
      .filter(isRive)
      .map(fileToAnimation);
  }

  const [files, registered] = await Promise.all([
    listLegacyLibraryFiles('animation'),
    listAllRegistryAssets('animation'),
  ]);
  // A stored file the registry knows is shown once, as the registered animation.
  const registeredPaths = new Set(
    registered.filter((asset) => asset.bucket === ANIMATION_BUCKET).map((asset) => asset.path),
  );
  return [
    ...registered.filter((asset) => !HIDDEN_STATUSES.includes(asset.status)).map(registeredAnimation),
    ...files.filter((file) => isRive(file) && !registeredPaths.has(file.path)).map(fileToAnimation),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

const isRive = (file: LibraryFile) => file.path.toLowerCase().endsWith('.riv');

/**
 * Extract display name from `{displayName}__{timestamp}.riv` filenames,
 * falling back to the raw filename for files uploaded outside the studio.
 */
function extractDisplayName(filename: string): string {
  const nameWithoutExt = filename.replace(/\.riv$/i, '');
  const base = nameWithoutExt.includes('__')
    ? nameWithoutExt.split('__')[0]
    : nameWithoutExt;
  return base.replace(/-/g, ' ');
}
