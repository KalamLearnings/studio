/**
 * The `tts` edge function: speech from text.
 *
 * - `POST /tts/clips` (backend `dev`): the backend makes the clip, stores it
 *   and registers it, and answers the asset with its URL. Studio never
 *   uploads the file.
 * - `POST /tts`: the clip's bytes only. The production backend has no
 *   `/tts/clips` yet, so there Studio stores the bytes itself
 *   (`lib/services/legacyLibrary.ts`).
 */

import { fetchWithAuth } from './client';
import type { RegistryAsset } from '@/lib/types/assetRegistry';

export type SpeechLanguage = 'en' | 'ar';

/** What a stored clip is for; the backend files and labels it by this. */
export type SpeechPurpose = 'conditional_audio' | 'book_narration';

export interface SpeechRequest {
  text: string;
  voiceId?: string;
  /** Absent: the backend's default (its English voice). */
  language?: SpeechLanguage;
}

/** `POST /tts/clips`: the stored, registered clip. */
export async function storeSpeechClip(
  request: SpeechRequest & { purpose: SpeechPurpose },
): Promise<RegistryAsset> {
  const res = await fetchWithAuth<{ asset: RegistryAsset }>('/tts/clips', {
    method: 'POST',
    body: JSON.stringify({
      text: request.text,
      purpose: request.purpose,
      ...(request.language ? { language: request.language } : {}),
      ...(request.voiceId ? { voice_id: request.voiceId } : {}),
    }),
  });
  return res.asset;
}

/** `POST /tts`: the clip's bytes, not stored anywhere. */
export async function synthesizeSpeech(
  request: SpeechRequest,
): Promise<{ bytes: Uint8Array; contentType: string }> {
  const data = await fetchWithAuth<{ audio_data: string; content_type?: string }>('/tts', {
    method: 'POST',
    body: JSON.stringify({
      text: request.text,
      ...(request.language ? { language: request.language } : {}),
      ...(request.voiceId ? { voice_id: request.voiceId } : {}),
    }),
  });
  const binary = atob(data.audio_data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { bytes, contentType: data.content_type || 'audio/mpeg' };
}
