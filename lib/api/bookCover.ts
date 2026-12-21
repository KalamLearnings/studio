/**
 * The storybook cover picture on the `books` edge function. Staff only.
 * The pictures are library assets: each file goes through the asset registry
 * upload (`POST /assets/library`, which measures it and names its path), and
 * the cover names the asset ids with the focal point.
 */

import { fetchWithAuth } from "@/lib/api/client";
import { uploadLibraryAsset } from "@/lib/api/assets";
import { COVER_SLOT_INFO, type BookCover, type CoverSaveBody, type CoverSlot } from "@/lib/books/cover";

const enc = encodeURIComponent;
const path = (bookId: string) => `/books/admin/${enc(bookId)}/cover`;

/** `GET /books/admin/:bookId/cover`: the saved cover, or null. */
export async function getBookCover(bookId: string): Promise<BookCover | null> {
  return (await fetchWithAuth<{ cover: BookCover | null }>(path(bookId))).cover ?? null;
}

/** `PUT /books/admin/:bookId/cover`: sets or replaces the whole cover. */
export async function saveBookCover(bookId: string, body: CoverSaveBody): Promise<BookCover> {
  return (
    await fetchWithAuth<{ cover: BookCover }>(path(bookId), { method: "PUT", body: JSON.stringify(body) })
  ).cover;
}

/** `DELETE /books/admin/:bookId/cover`: removes the cover; its pictures stay in the library. */
export async function removeBookCover(bookId: string): Promise<void> {
  await fetchWithAuth<unknown>(path(bookId), { method: "DELETE" });
}

/** Uploads one cover picture to the library, labelled as this book's cover; answers its asset id. */
export async function uploadCoverPicture(
  bookId: string,
  bookTitle: string,
  slot: CoverSlot,
  file: File,
): Promise<string> {
  const { asset } = await uploadLibraryAsset({
    file,
    displayName: `${bookTitle || "Book"} cover (${COVER_SLOT_INFO[slot].label})`.slice(0, 120),
    label: { ownerType: "book", ownerId: bookId, role: "cover" },
  });
  return asset.id;
}
