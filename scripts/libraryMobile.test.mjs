import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyLibraryResource, matchesLibraryFilter } from '../src/pages/library/libraryPrefs.ts';

test('library filters classify real catalog resource types', () => {
  assert.equal(classifyLibraryResource('handwritten_notes'), 'notes');
  assert.equal(classifyLibraryResource('pyq'), 'pyq');
  assert.equal(classifyLibraryResource('lecture_video'), 'video');
  assert.equal(classifyLibraryResource('typed_notes', 'https://youtu.be/abc'), 'video');
  assert.equal(matchesLibraryFilter('pyq', null, 'notes'), false);
  assert.equal(matchesLibraryFilter('revision_notes', null, 'all'), true);
});
