import assert from 'node:assert/strict';
import test from 'node:test';
import { passwordProblem, recoveryReportQuery, resetFragmentToken } from '../src/services/passwordRecovery.js';

test('recovery forwards only validated internal student QR context', () => {
  assert.equal(recoveryReportQuery('?report=1&location=CS-LAB-01&next=https://example.test'), '?report=1&location=CS-LAB-01');
  assert.equal(recoveryReportQuery('?report=1&location=https://example.test'), '');
  assert.equal(recoveryReportQuery('?report=1&location=CS-LAB-01&location=CS-LAB-02'), '');
  assert.equal(recoveryReportQuery('?location=CS-LAB-01'), '');
});

test('reset accepts only a single base64url token in the fragment', () => {
  const token = 'a'.repeat(43);
  assert.equal(resetFragmentToken('#token=' + token), token);
  for (const fragment of ['', '#token=short', '#token=' + token + '&token=' + token, '#token=' + token + '&next=x']) {
    assert.equal(resetFragmentToken(fragment), null);
  }
});

test('shared frontend validation allows student minimum and counts UTF-8 bytes', () => {
  assert.equal(passwordProblem('abcdefgh', 'abcdefgh'), '');
  assert.match(passwordProblem('abcdefgh', 'abcdefgh!'), /match/);
  assert.match(passwordProblem('1234567', '1234567'), /8 characters/);
  assert.equal(passwordProblem('é'.repeat(36), 'é'.repeat(36)), '');
  assert.match(passwordProblem('é'.repeat(37), 'é'.repeat(37)), /72 UTF-8 bytes/);
});
