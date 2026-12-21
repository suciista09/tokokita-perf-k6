// Endpoint module: POST /chat. Request, tag, checks, own Trends, handoff_rate.
import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';
import { Trend, Rate } from 'k6/metrics';
import { recordErrors } from '../metrics.js';

const BASE_URL = __ENV.BASE_URL || 'http://host.docker.internal:8000';
const MESSAGES = new SharedArray('messages', () => JSON.parse(open('../../data/messages.json')));
export const chatDuration = new Trend('chat_duration', true);
export const chatWaiting = new Trend('chat_waiting', true);
// Share of replies with needs_human=true. If it moves under load, bot behaviour changed.
export const handoffRate = new Rate('handoff_rate');

export function chat(extraTags = {}) {
  const msg = MESSAGES[Math.floor(Math.random() * MESSAGES.length)].message;
  const res = http.post(`${BASE_URL}/chat`, JSON.stringify({ message: msg, history: [] }),
    { headers: { 'Content-Type': 'application/json' }, tags: { endpoint: 'chat', ...extraTags } });
  chatDuration.add(res.timings.duration);
  chatWaiting.add(res.timings.waiting);
  recordErrors(res, 'chat', extraTags);

  const ok = check(res, {
    'chat 200': (r) => r.status === 200,
    'answer not empty': (r) => { try { return (r.json('answer') || '').length > 0; } catch (e) { return false; } },
    'needs_human is boolean': (r) => { try { return typeof r.json('needs_human') === 'boolean'; } catch (e) { return false; } },
  }, { endpoint: 'chat' });
  if (ok) handoffRate.add(res.json('needs_human') === true);
  return res;
}
