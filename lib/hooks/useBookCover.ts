/**
 * React Query hooks for a book's cover picture. The save mutation leaves
 * errors to the caller: a refused picture is shown beside the upload, not
 * only as a toast.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getBookCover, removeBookCover, saveBookCover, uploadCoverPicture } from "@/lib/api/bookCover";
import { COVER_SLOTS, coverSaveBody, type BookCover, type CoverFocal, type CoverSlot } from "@/lib/books/cover";

const key = (bookId: string | null) => ["book-cover", bookId] as const;

export function useBookCover(bookId: string | null) {
  return useQuery({
    queryKey: key(bookId),
    queryFn: () => getBookCover(bookId!),
    enabled: !!bookId,
    staleTime: 60 * 1000,
  });
}

/** What a slot holds when the cover is saved: a picture already in the library, a new file, or nothing. */
export type CoverSlotValue = { assetId: string } | { file: File } | null;

export interface SaveCoverInput {
  bookTitle: string;
  slots: Record<CoverSlot, CoverSlotValue>;
  focal: CoverFocal;
}

/** Uploads the new files, then sets the cover. */
export function useSaveBookCover(bookId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ bookTitle, slots, focal }: SaveCoverInput): Promise<BookCover> => {
      const ids = { paper: null, paper_compact: null, night: null, night_compact: null } as Record<
        CoverSlot,
        string | null
      >;
      for (const slot of COVER_SLOTS) {
        const value = slots[slot];
        if (!value) continue;
        ids[slot] = "assetId" in value ? value.assetId : await uploadCoverPicture(bookId, bookTitle, slot, value.file);
      }
      return saveBookCover(bookId, coverSaveBody(ids, focal));
    },
    onSuccess: (cover) => {
      queryClient.setQueryData(key(bookId), cover);
      toast.success("Cover saved");
    },
  });
}

export function useRemoveBookCover(bookId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => removeBookCover(bookId),
    onSuccess: () => {
      queryClient.setQueryData(key(bookId), null);
      toast.success("Cover removed");
    },
    onError: (error: Error) => {
      toast.error(error.message || "Could not remove the cover");
    },
  });
}
