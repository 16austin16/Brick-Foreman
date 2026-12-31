// The order of the agents on the Agents page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inOrder, requests, waitsFor } from '../web/src/order.ts';

const task = (id: number, status: any, more: { busy?: boolean; needs?: number[]; urgent?: number } = {}) => ({ id, status, busy: more.busy ?? false, urgent: more.urgent ?? 0, depends_on: JSON.stringify(more.needs ?? []) });
test('what is being checked and agents at work come first, and what has not started comes last, the next one to start before the others', () => {
  const all = [task(1, 'approved'), task(2, 'queued', { needs: [9] }), task(3, 'queued', { needs: [1, 14] }), task(4, 'review'), task(5, 'stopped'), task(6, 'waiting'), task(7, 'checking', { busy: true }), task(8, 'running', { busy: true }), task(9, 'running', { busy: true }), task(10, 'queued', { urgent: 1 }), task(11, 'review', { busy: true }), task(12, 'failed'), task(13, 'queued', { needs: [9], urgent: 1 }), task(14, 'unneeded')];
  assert.deepEqual(inOrder(all.filter((t) => !['approved', 'unneeded'].includes(t.status)), all).map((t) => t.id), [7, 8, 9, 11, 6, 12, 4, 5, 10, 3, 13, 2]);
  assert.deepEqual(waitsFor(all[1], all).map((t) => t.id), [9]); assert.deepEqual(waitsFor(all[2], all), [], 'approved or not needed any more');
});
test('a review shows what was asked to change before it, the last one first, and nothing from before an approval', () => {
  const v = (id: number, status: any, note: string | null = null, more: { sent_back?: number; note_pics?: string } = {}) => ({ id, status, note, sent_back: more.sent_back ?? 0, note_pics: more.note_pics ?? '[]' });
  const all = [v(1, 'changes', 'Red'), v(2, 'approved'), v(3, 'changes', 'Bigger'), v(4, 'replaced', 'overlap'), v(5, 'changes', 'A fault', { sent_back: 1 }), v(6, 'changes', 'The orchestrator asked: rounder'), v(7, 'pending')], ids = (id: number) => requests(all, id).map((r) => r.id);
  assert.deepEqual(ids(7), [6, 3]); assert.deepEqual(ids(5), [3]); assert.deepEqual(ids(3), []); assert.deepEqual(ids(1), []);
});
