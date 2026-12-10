/** The parents' reports on the Translations review page (I18N R-12). Read only. */

import { useQuery } from '@tanstack/react-query';
import { listTranslationReports } from '@/lib/api/translationReports';
import { getPersistedEnvironment } from '@/lib/stores/environmentStore';

export function useTranslationReports(enabled: boolean) {
  const env = getPersistedEnvironment();
  return useQuery({
    queryKey: ['translation-reports', env],
    queryFn: () => listTranslationReports(),
    enabled,
    staleTime: 60_000,
  });
}
