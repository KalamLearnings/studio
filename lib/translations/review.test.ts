import { describe, it, expect } from 'vitest';
import type { ApprovedTranslation, FeedbackOutcome, TranslationReviewItem, TranslationReviewPage } from '@/lib/api/translationReview';
import {
  applyApproval,
  approveBody,
  canApprove,
  canEdit,
  feedbackActivityLabel,
  isVoiced,
  kindsFor,
  itemTitle,
  keyAction,
  pluralCategoriesOf,
  reviewErrorText,
  textDirection,
} from './review';

const item = (over: Partial<TranslationReviewItem> = {}): TranslationReviewItem => ({
  kind: 'app_string',
  entityType: 'app_string',
  entityId: 'h1',
  keys: ['parent.save'],
  register: 'parent',
  english: 'Save',
  englishForms: null,
  text: 'Enregistrer',
  forms: null,
  status: 'ready',
  sourceHash: 'h1',
  updatedAt: '2026-12-09T00:00:00Z',
  model: 'm',
  error: null,
  reviewedAt: null,
  reviewedBy: null,
  gates: { ok: true, failures: [] },
  glossary: [],
  audioUrl: null,
  ...over,
});

describe('translation review rules', () => {
  it('titles a row by its keys, or by what the text is', () => {
    expect(itemTitle(item())).toBe('parent.save');
    expect(itemTitle(item({ keys: ['a.b', 'c.d', 'e.f'] }))).toBe('a.b (+2 more)');
    expect(itemTitle(item({ kind: 'label', entityType: 'node_title', keys: [] }))).toBe('Lesson title');
    expect(itemTitle(item({ kind: 'instruction', entityType: 'activity_instruction', keys: [] }))).toBe('Lesson instruction');
  });

  it('shows which activity and outcome a feedback line belongs to, and that it is voiced', () => {
    const line = (slot: string, outcome: FeedbackOutcome, ruleId: string | null = null) =>
      item({
        kind: 'feedback',
        entityType: 'feedback_line',
        entityId: `a3b4c5d6e7f8:${slot}`,
        keys: [],
        audioUrl: 'https://cdn.test/x.mp3',
        feedback: { activityId: 'a3b4c5d6e7f8', activityType: 'multiple_choice_question', slot, outcome, ruleId },
      });
    expect(itemTitle(line('onSuccess', 'correct'))).toBe('Feedback: Correct');
    expect(itemTitle(line('onFirstWrongAttempt', 'wrong'))).toBe('Feedback: Wrong');
    expect(itemTitle(line('rules.r1', 'custom', 'r1'))).toBe('Feedback: Custom rule r1');
    expect(feedbackActivityLabel(line('onSuccess', 'correct'))).toBe('multiple choice question a3b4c5d6');
    expect(feedbackActivityLabel(item())).toBeNull();
    expect(isVoiced(line('onSuccess', 'correct'))).toBe(true);
    expect(isVoiced({ ...line('onSuccess', 'correct'), audioUrl: null })).toBe(false);
    expect(kindsFor('child')).toContain('feedback');
    expect(kindsFor('parent')).not.toContain('feedback');
  });

  it('approves only a translation of the current English; edits anything but a stale row', () => {
    expect(canApprove(item())).toBe(true);
    expect(canApprove(item({ status: 'stale' }))).toBe(false);
    expect(canApprove(item({ status: 'failed', text: null }))).toBe(false);
    expect(canEdit(item({ status: 'failed', text: null }))).toBe(true);
    expect(canEdit(item({ status: 'stale' }))).toBe(false);
  });

  it('sends the edit only when it changes the text', () => {
    const base = { locale: 'fr', entityType: 'app_string', entityId: 'h1', expected: { sourceHash: 'h1', updatedAt: '2026-12-09T00:00:00Z' } };
    expect(approveBody(item(), 'fr')).toEqual(base);
    expect(approveBody(item(), 'fr', { text: ' Enregistrer ' })).toEqual(base);
    expect(approveBody(item(), 'fr', { text: 'Sauver' })).toEqual({ ...base, text: 'Sauver' });
    const plural = item({ forms: { one: 'un', other: 'des' }, text: null });
    expect(approveBody(plural, 'fr', { forms: { one: 'un', other: 'des' } })).toEqual(base);
    expect(approveBody(plural, 'fr', { forms: { one: 'un', other: 'plusieurs' } })).toEqual({ ...base, forms: { one: 'un', other: 'plusieurs' } });
  });

  it('applies an approval to its row and counts it reviewed', () => {
    const page: TranslationReviewPage = {
      locale: 'fr',
      register: 'parent',
      filter: 'unreviewed',
      counts: { unreviewed: 2, failed: 0, recent: 2, all: 2 },
      total: 2,
      offset: 0,
      limit: 50,
      items: [item(), item({ entityId: 'h2', keys: ['parent.cancel'] })],
    };
    const result: ApprovedTranslation = {
      entityType: 'app_string',
      entityId: 'h1',
      locale: 'fr',
      status: 'ready',
      text: 'Sauver',
      forms: null,
      sourceHash: 'h1',
      updatedAt: '2026-12-09T01:00:00Z',
      reviewedAt: '2026-12-09T01:00:00Z',
      reviewedBy: 'u1',
      edited: true,
      revoicing: false,
      gates: { ok: true, failures: [] },
    };
    const next = applyApproval(page, result);
    expect(next.items[0]).toMatchObject({ text: 'Sauver', reviewedAt: '2026-12-09T01:00:00Z', model: 'reviewer-edit' });
    expect(next.items[1]).toBe(page.items[1]);
    expect(next.counts.unreviewed).toBe(1);
    expect(applyApproval(next, result).counts.unreviewed).toBe(1);
  });

  it('maps keys, and only Escape and Cmd+Enter while typing', () => {
    expect(keyAction({ key: 'j' }, false)).toBe('next');
    expect(keyAction({ key: 'a' }, false)).toBe('approve');
    expect(keyAction({ key: '2' }, false)).toEqual({ filter: 'failed' });
    expect(keyAction({ key: 'a' }, true)).toBeNull();
    expect(keyAction({ key: 'Enter', metaKey: true }, true)).toBe('save');
    expect(keyAction({ key: 'Escape' }, true)).toBe('cancel');
    expect(keyAction({ key: 'a', metaKey: true }, false)).toBeNull();
  });

  it('knows right-to-left languages and plural categories', () => {
    expect(textDirection('ar')).toBe('rtl');
    expect(textDirection('ur')).toBe('rtl');
    expect(textDirection('fr')).toBe('ltr');
    expect(pluralCategoriesOf('fr')).toEqual(['one', 'many', 'other']);
    expect(pluralCategoriesOf('ar')).toEqual(['zero', 'one', 'two', 'few', 'many', 'other']);
  });

  it('says plainly why an approval failed', () => {
    expect(reviewErrorText({ code: 'TRANSLATION_CHANGED' })).toMatch(/Refresh/);
    expect(reviewErrorText({ code: 'TRANSLATION_STALE' })).toMatch(/English changed/);
    expect(reviewErrorText(new Error('boom'))).toBe('boom');
  });
});
