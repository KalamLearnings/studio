/**
 * Pure rules of the Translations review page (I18N R-10): labels, what can be
 * approved, the approve request, applying its answer to the page, error text
 * and the keyboard map. No React, no fetch.
 */

import type {
  ApproveTranslationBody,
  ApprovedTranslation,
  ReviewFilter,
  ReviewKind,
  FeedbackOutcome,
  ReviewRegister,
  TranslationReviewItem,
  TranslationReviewPage,
} from '@/lib/api/translationReview';

export const REVIEW_FILTERS: ReadonlyArray<{ value: ReviewFilter; label: string; key: string }> = [
  { value: 'unreviewed', label: 'Not reviewed', key: '1' },
  { value: 'failed', label: 'Failed gates', key: '2' },
  { value: 'recent', label: 'Recently changed', key: '3' },
  { value: 'all', label: 'All', key: '4' },
];

export const REVIEW_REGISTERS: ReadonlyArray<{ value: ReviewRegister; label: string; hint: string }> = [
  { value: 'child', label: 'Child', hint: 'What a child reads and hears: buddy, lessons, map titles, rewards' },
  { value: 'parent', label: 'Parent', hint: 'What a parent reads: settings, purchases, account, descriptions' },
];

export const REVIEW_KINDS: ReadonlyArray<{ value: ReviewKind; label: string }> = [
  { value: 'app_string', label: 'App strings' },
  { value: 'instruction', label: 'Instructions' },
  { value: 'feedback', label: 'Feedback' },
  { value: 'label', label: 'Labels' },
];

/** Kinds a register has (instructions are always Child). */
export function kindsFor(register: ReviewRegister): ReviewKind[] {
  return register === 'child' ? ['app_string', 'instruction', 'feedback', 'label'] : ['app_string', 'label'];
}

const LABEL_NAMES: Record<string, string> = {
  curriculum_title: 'Level title',
  curriculum_description: 'Level description',
  level_subtitle: 'Level subtitle',
  topic_title: 'Topic title',
  node_title: 'Lesson title',
  node_description: 'Lesson description',
  achievement_name: 'Achievement name',
  achievement_description: 'Achievement description',
};

const OUTCOME_NAMES: Record<FeedbackOutcome, string> = {
  correct: 'Correct',
  partial: 'Partly correct',
  wrong: 'Wrong',
  custom: 'Custom rule',
  other: 'Other',
};

/** The outcome a feedback line answers: Correct, Wrong, or Custom rule (with its id). */
export function feedbackOutcomeLabel(item: TranslationReviewItem): string {
  const place = item.feedback;
  if (!place) return 'Feedback';
  if (place.outcome === 'custom') return place.ruleId ? `Custom rule ${place.ruleId}` : OUTCOME_NAMES.custom;
  // An outcome clip not named correct or wrong keeps its key so it can be told apart.
  return place.outcome === 'other' ? place.slot : OUTCOME_NAMES[place.outcome];
}

/** The activity a feedback line belongs to: its type in words and a short id; null for other kinds. */
export function feedbackActivityLabel(item: TranslationReviewItem): string | null {
  const place = item.feedback;
  if (!place) return null;
  const type = place.activityType ? place.activityType.replace(/_/g, ' ') : 'activity';
  return `${type} ${place.activityId.slice(0, 8)}`;
}

/** Whether the kind is spoken (its approved text gets a clip). */
export function isVoiced(item: TranslationReviewItem): boolean {
  return item.audioUrl !== null && (item.kind === 'instruction' || item.kind === 'feedback');
}

/** The heading of a row: the app string's key(s), or what the text is. */
export function itemTitle(item: TranslationReviewItem): string {
  if (item.kind === 'app_string') {
    const [first, ...rest] = item.keys;
    return rest.length > 0 ? `${first} (+${rest.length} more)` : first ?? item.entityId.slice(0, 12);
  }
  if (item.kind === 'instruction') return 'Lesson instruction';
  if (item.kind === 'feedback') return `Feedback: ${feedbackOutcomeLabel(item)}`;
  return LABEL_NAMES[item.entityType] ?? item.entityType;
}

const RTL_LANGUAGES = new Set(['ar', 'fa', 'ur', 'he', 'ps', 'sd', 'ug', 'ckb']);

/** The writing direction of a language's text. */
export function textDirection(locale: string): 'rtl' | 'ltr' {
  return RTL_LANGUAGES.has(locale.split('-')[0]) ? 'rtl' : 'ltr';
}

/** The translation as one string (a plural group's forms joined), or null when there is none. */
export function translationOf(item: TranslationReviewItem): string | null {
  if (item.forms) return Object.values(item.forms).join(' | ');
  return item.text;
}

function hasText(item: TranslationReviewItem): boolean {
  return item.forms !== null ? Object.keys(item.forms).length > 0 : Boolean(item.text && item.text.trim() !== '');
}

/** Approve (as translated) needs a translation made from the current English. */
export function canApprove(item: TranslationReviewItem): boolean {
  return item.status !== 'stale' && hasText(item);
}

/** Edit and approve needs only the current English (a failed row can be written by hand). */
export function canEdit(item: TranslationReviewItem): boolean {
  return item.status !== 'stale';
}

/** The categories an edit of a plural group fills: the translation's own, else the English ones. */
export function editCategories(item: TranslationReviewItem, languageCategories?: string[]): string[] {
  if (item.forms) return Object.keys(item.forms);
  if (languageCategories && languageCategories.length > 0) return languageCategories;
  return Object.keys(item.englishForms ?? {});
}

/** The plural categories a language uses (what the backend requires for an edit). */
export function pluralCategoriesOf(locale: string): string[] {
  const order = ['zero', 'one', 'two', 'few', 'many', 'other'];
  const used = new Set<string>(new Intl.PluralRules(locale).resolvedOptions().pluralCategories);
  return order.filter((c) => used.has(c));
}

export type ReviewEdit = { text: string } | { forms: Record<string, string> };

/** The approve request for a row, with the edit when one is given and it changes something. */
export function approveBody(item: TranslationReviewItem, locale: string, edit?: ReviewEdit): ApproveTranslationBody {
  const body: ApproveTranslationBody = {
    locale,
    entityType: item.entityType,
    entityId: item.entityId,
    expected: { sourceHash: item.sourceHash, updatedAt: item.updatedAt },
  };
  if (!edit) return body;
  if ('forms' in edit) {
    const same = item.forms !== null && Object.entries(edit.forms).every(([c, t]) => item.forms?.[c] === t.trim());
    return same && Object.keys(edit.forms).length === Object.keys(item.forms ?? {}).length ? body : { ...body, forms: edit.forms };
  }
  return edit.text.trim() === (item.text ?? '').trim() ? body : { ...body, text: edit.text };
}

/** The page with an approval applied: the row's new text, status and stamp, and the counts moved. */
export function applyApproval(page: TranslationReviewPage, result: ApprovedTranslation): TranslationReviewPage {
  let wasUnreviewed = false;
  const items = page.items.map((item) => {
    if (item.entityType !== result.entityType || item.entityId !== result.entityId) return item;
    wasUnreviewed = item.reviewedAt === null;
    return {
      ...item,
      status: result.status,
      text: result.forms ? null : result.text,
      forms: result.forms,
      sourceHash: result.sourceHash,
      updatedAt: result.updatedAt,
      reviewedAt: result.reviewedAt,
      reviewedBy: result.reviewedBy,
      model: result.edited ? 'reviewer-edit' : item.model,
      error: null,
      gates: result.gates,
      audioUrl: result.revoicing ? null : item.audioUrl,
    };
  });
  const counts = { ...page.counts };
  if (wasUnreviewed) counts.unreviewed = Math.max(0, counts.unreviewed - 1);
  return { ...page, items, counts };
}

/** What the owner sees when a request fails. */
export function reviewErrorText(error: unknown): string {
  const e = error as { code?: string; status?: number; message?: string } | null;
  switch (e?.code) {
    case 'TRANSLATION_CHANGED':
      return 'This translation changed since the page loaded. Refresh and look again.';
    case 'TRANSLATION_STALE':
      return 'The English changed since this was translated. Wait for the new translation.';
    case 'VALIDATION_ERROR':
      return e.message ? `Not saved: ${e.message}` : 'Not saved: the text is not valid.';
    case 'FORBIDDEN':
      return 'Only staff can review translations.';
    case 'NOT_FOUND':
      return 'Not found. The language may have been turned off; refresh.';
  }
  return e?.message ? e.message : 'Something went wrong.';
}

export type ReviewKeyAction =
  | 'next'
  | 'previous'
  | 'approve'
  | 'edit'
  | 'save'
  | 'cancel'
  | 'play'
  | 'search'
  | 'nextPage'
  | 'previousPage'
  | { filter: ReviewFilter };

/**
 * The keyboard map. While typing (an input or text area has focus) only
 * Escape (cancel) and Cmd/Ctrl+Enter (save the edit and approve) count.
 */
export function keyAction(
  event: { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean },
  typing: boolean,
): ReviewKeyAction | null {
  if (event.key === 'Escape') return 'cancel';
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) return 'save';
  if (typing || event.metaKey || event.ctrlKey || event.altKey) return null;
  switch (event.key) {
    case 'j':
    case 'ArrowDown':
      return 'next';
    case 'k':
    case 'ArrowUp':
      return 'previous';
    case 'a':
      return 'approve';
    case 'e':
      return 'edit';
    case 'p':
    case ' ':
      return 'play';
    case '/':
      return 'search';
    case ']':
      return 'nextPage';
    case '[':
      return 'previousPage';
  }
  const filter = REVIEW_FILTERS.find((f) => f.key === event.key);
  return filter ? { filter: filter.value } : null;
}

export const KEYBOARD_HELP: ReadonlyArray<[string, string]> = [
  ['j / k', 'next / previous'],
  ['a', 'approve'],
  ['e', 'edit'],
  ['⌘ Enter', 'save edit and approve'],
  ['Esc', 'cancel edit'],
  ['p / space', 'play clip'],
  ['[ / ]', 'previous / next page'],
  ['1 to 4', 'filters'],
  ['/', 'search'],
];
