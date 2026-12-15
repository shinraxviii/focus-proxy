// Agent status cards for the Focus app's Agents tab. Pure functions, no
// Firebase, so they can be tested without a network.
//
// Stored in users/{uid}/data/agents as { agents: "<JSON object>" }, keyed by a
// short agent id ("card-hunter", "lfto", ...). Each entry is the latest output
// of one of the user's scheduled Claude agents, written by a sync job through
// the set_agent_update tool and only read by the app.
import { ToolError } from './edit.js';

const KEY_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const MAX_TITLE = 80;
const MAX_SCHEDULE = 120;
const MAX_OUTPUT = 12000;
const MAX_AGENTS = 20;
const STATUSES = ['ok', 'failed', 'no_run_yet'];

function str(v, field, max, { required = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw new ToolError(`${field} is required`);
    return '';
  }
  if (typeof v !== 'string') throw new ToolError(`${field} must be a string`);
  const s = v.trim();
  if (required && !s) throw new ToolError(`${field} cannot be empty`);
  if (s.length > max) throw new ToolError(`${field} is too long (max ${max} characters)`);
  return s;
}

// Where the card's "Open in Duet" button goes: an https address only.
function httpsUrl(v, field) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string' || v.length > 500) throw new ToolError(`${field} must be an https address`);
  let u;
  try { u = new URL(v.trim()); } catch { throw new ToolError(`${field} must be an https address`); }
  if (u.protocol !== 'https:') throw new ToolError(`${field} must be an https address`);
  return u.href;
}

function isoTime(v, field) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) throw new ToolError(`${field} must be an ISO 8601 time`);
  return new Date(v).toISOString();
}

// Validates one update and returns the entry to store.
export function cleanAgentUpdate(args, now = new Date()) {
  const agent = str(args.agent, 'agent', 40, { required: true });
  if (!KEY_RE.test(agent)) throw new ToolError('agent must be lowercase letters, digits and dashes');
  const status = args.status === undefined ? 'ok' : args.status;
  if (!STATUSES.includes(status)) throw new ToolError(`status must be one of ${STATUSES.join(', ')}`);
  return {
    agent,
    title: str(args.title, 'title', MAX_TITLE, { required: true }),
    schedule: str(args.schedule, 'schedule', MAX_SCHEDULE),
    status,
    output: str(args.output, 'output', MAX_OUTPUT, { required: status === 'ok' }),
    ran_at: isoTime(args.ran_at, 'ran_at'),
    next_run_at: isoTime(args.next_run_at, 'next_run_at'),
    link: httpsUrl(args.link, 'link'),
    synced_at: now.toISOString(),
  };
}

// Merges an entry into the stored object (mutated in place). Returns it.
export function mergeAgent(stored, entry) {
  const out = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  if (!(entry.agent in out) && Object.keys(out).length >= MAX_AGENTS) {
    throw new ToolError(`At most ${MAX_AGENTS} agents can be stored`);
  }
  out[entry.agent] = entry;
  return out;
}
