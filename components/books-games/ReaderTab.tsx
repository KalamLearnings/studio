"use client";

/**
 * The book's Reader (v2) tab: the English source editor and, beside it, the
 * language editions generated from that source (status, translated text,
 * narration, regenerate).
 */

import * as React from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ReaderSourceEditor } from "@/components/books-games/ReaderSourceEditor";
import { ReaderLanguages } from "@/components/books-games/reader-languages/ReaderLanguages";
import { useReaderSource } from "@/lib/hooks/useReaderSource";

export function ReaderTab({ bookId }: { bookId: string }) {
  const source = useReaderSource(bookId);
  const hasSource = !!source.data?.source;
  // Open on the languages once the book has a source; on the source until then.
  const [tab, setTab] = React.useState<string | null>(null);
  const value = tab ?? (source.isLoading ? "source" : hasSource ? "languages" : "source");

  return (
    <Tabs value={value} onValueChange={setTab}>
      <TabsList>
        <TabsTrigger value="languages" disabled={!hasSource}>
          Languages
        </TabsTrigger>
        <TabsTrigger value="source">Source (English)</TabsTrigger>
      </TabsList>
      <TabsContent value="languages" className="pt-4">
        <ReaderLanguages bookId={bookId} />
      </TabsContent>
      <TabsContent value="source" className="pt-4">
        <ReaderSourceEditor bookId={bookId} />
      </TabsContent>
    </Tabs>
  );
}
