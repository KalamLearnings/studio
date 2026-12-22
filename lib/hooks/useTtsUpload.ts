/**
 * useTtsUpload
 *
 * Makes narration audio for a piece of text, stored for good, and returns its
 * public URL (`generateStoredSpeech`). Used by the book page editor for a
 * page's `audio_url`.
 */

import { useState, useCallback } from "react";
import { toast } from "sonner";
import { generateStoredSpeech } from "@/lib/services/audioService";

interface GenerateAndUploadArgs {
  text: string;
  voiceId: string;
}

export function useTtsUpload() {
  const [isGenerating, setIsGenerating] = useState(false);

  const generateAndUpload = useCallback(
    async ({ text, voiceId }: GenerateAndUploadArgs): Promise<string | null> => {
      const trimmed = text.trim();
      if (!trimmed) {
        toast.error("Please enter text for audio generation");
        return null;
      }

      setIsGenerating(true);
      try {
        const url = await generateStoredSpeech({
          text: trimmed,
          voiceId,
          purpose: "book_narration",
        });
        toast.success("Audio generated and uploaded!");
        return url;
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to generate audio"
        );
        return null;
      } finally {
        setIsGenerating(false);
      }
    },
    []
  );

  return { isGenerating, generateAndUpload };
}
