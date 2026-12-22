/**
 * The public URL of a stored file, built from the current environment's
 * file host. No request is made.
 *
 * Use it for a bucket path Studio holds without a URL (a relative instruction
 * audio path, a review draft's picture path). A file the backend answers with
 * a `url` uses that one.
 */

import { getConfigForEnvironment, getPersistedEnvironment } from '@/lib/stores/environmentStore';

export function publicFileUrl(bucket: string, path: string): string {
  const base = getConfigForEnvironment(getPersistedEnvironment()).url.replace(/\/+$/, '');
  return `${base}/storage/v1/object/public/${bucket}/${encodeURI(path)}`;
}
