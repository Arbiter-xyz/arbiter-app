import { describe, expect, it } from 'vitest';
import { filterQuestions, questionStatus } from './questionFilter.js';

describe('questionStatus (#613)', () => {
  it('labels non-settled questions as in-progress', () => {
    expect(questionStatus({ status: 'pending' })).toBe('in-progress');
  });

  it('labels settled resolved questions as resolved', () => {
    expect(questionStatus({ status: 'settled', outcome: 'resolved' })).toBe('resolved');
  });

  it('labels other settled outcomes as refunded', () => {
    expect(questionStatus({ status: 'settled', outcome: 'refunded' })).toBe('refunded');
  });
});

describe('filterQuestions (#613)', () => {
  const questions = [
    { questionId: 'Q-1', question: 'Will it rain?', status: 'pending' },
    { questionId: 'Q-2', question: 'Will it snow?', status: 'settled', outcome: 'resolved' },
    { questionId: 'Q-3', question: 'Will it shine?', status: 'settled', outcome: 'refunded' },
  ];

  it('returns all questions for an empty query', () => {
    expect(filterQuestions(questions, { query: '' })).toEqual(questions);
  });

  it('trims and case-folds the query', () => {
    expect(filterQuestions(questions, { query: '  RAIN  ' })).toEqual([questions[0]]);
  });

  it('matches against questionId', () => {
    expect(filterQuestions(questions, { query: 'q-2' })).toEqual([questions[1]]);
  });

  it('combines the status filter with the query', () => {
    expect(filterQuestions(questions, { status: 'resolved', query: 'snow' })).toEqual([questions[1]]);
    expect(filterQuestions(questions, { status: 'refunded', query: 'snow' })).toEqual([]);
  });

  it('does not throw when question text is undefined', () => {
    const withoutQuestion = [{ questionId: 'Q-4', status: 'pending' }];
    expect(() => filterQuestions(withoutQuestion, { query: 'q-4' })).not.toThrow();
    expect(filterQuestions(withoutQuestion, { query: 'q-4' })).toEqual(withoutQuestion);
  });
});
