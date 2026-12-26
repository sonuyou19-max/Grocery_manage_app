/**
 * A pretend server for the tester. It lives in memory, belongs to one story and
 * is gone afterwards, so nobody's real lists are touched and no AI is paid for.
 *
 * It remembers what the app does, shows each person only their own households,
 * refuses duplicates and unknown columns, and tells other phones about changes,
 * because that is what a two-phone story has to rely on.
 */
import { randomUUID } from 'node:crypto';

import { answer } from './ai.mjs';
import { TABLES, UNIQUE } from './columns.mjs';

/** The code every pretend sign-in accepts. */
export const CODE = '123456';
const DAY = 864e5;
const iso = (t = Date.now()) => new Date(t).toISOString();
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const key = (name) => String(name).trim().toLowerCase().replace(/\s+/g, ' ');
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
  'access-control-expose-headers': '*',
};

export class Server {
  constructor({ slowMs = 60 } = {}) {
    this.t = Object.fromEntries(Object.keys(TABLES).map((n) => [n, []]));
    this.people = [];
    this.sockets = new Set();
    this.log = [];
    this.slowMs = slowMs;
    /** A story can break one thing on purpose: (path, method) => status or null. */
    this.fault = null;
    /** Days until the free Plus month is over. */
    this.trialDays = 30;
    /** Whether Plus is on sale. Off, nothing is locked and nothing says Plus. */
    this.selling = true;
  }

  /* ------------------------------ people ------------------------------ */

  person(email) {
    let p = this.people.find((x) => x.email === email);
    if (!p) this.people.push((p = { id: randomUUID(), email, created_at: iso(), trialEnds: Date.now() + this.trialDays * DAY }));
    return p;
  }

  session(p) {
    const exp = Math.floor(Date.now() / 1000) + 3600 * 24;
    const user = {
      id: p.id, aud: 'authenticated', role: 'authenticated', email: p.email,
      app_metadata: {}, user_metadata: {}, created_at: p.created_at,
    };
    const access_token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: p.id, exp, role: 'authenticated' })}.x`;
    return { access_token, refresh_token: `r-${p.id}`, token_type: 'bearer', expires_in: 86400, expires_at: exp, user };
  }

  whoIs(headers) {
    try {
      const c = JSON.parse(Buffer.from((headers.authorization ?? '').split('.')[1], 'base64url'));
      return this.people.find((p) => p.id === c.sub) ?? null;
    } catch {
      return null;
    }
  }

  homes(uid) {
    return new Set(this.t.household_members.filter((m) => m.user_id === uid).map((m) => m.household_id));
  }

  /** The database's own rule about who sees a row. */
  allowed(table, row, uid) {
    if (table === 'item_lexicon') return true;
    if (!uid) return false;
    const homes = this.homes(uid);
    if (table === 'households') return homes.has(row.id);
    if (table === 'list_items') {
      const list = this.t.shopping_lists.find((l) => l.id === row.list_id);
      return !!list && homes.has(list.household_id);
    }
    if (table === 'household_join_requests') return row.user_id === uid || homes.has(row.household_id);
    return homes.has(row.household_id);
  }

  /* ------------------------------ requests ------------------------------ */

  async handle({ method, url, headers, body }) {
    const u = new URL(url);
    const p = u.pathname;
    if (method === 'OPTIONS') return { status: 200, headers: CORS, body: '' };
    const who = this.whoIs(headers);
    const entry = { at: Date.now(), method, path: p + u.search, who: who?.email ?? 'nobody', status: 0 };
    this.log.push(entry);
    await new Promise((r) => setTimeout(r, this.slowMs));

    const broken = this.fault?.(p, method);
    let out;
    if (broken) out = { status: broken, body: { message: 'broken on purpose' } };
    else if (p.startsWith('/auth/v1/')) out = this.auth(p.slice(9), method, u, body, who);
    else if (p.startsWith('/rest/v1/rpc/')) out = this.rpc(p.split('/').pop(), body ?? {}, who);
    else if (p.startsWith('/rest/v1/')) out = this.rest(p.split('/').pop(), method, u, headers, body, who);
    else if (p.startsWith('/functions/v1/')) {
      out = await (this.answer ?? answer)(p.split('/').pop(), body ?? {});
    } else out = { status: 404, body: { message: `no such address: ${p}` } };

    entry.status = out.status;
    return {
      status: out.status,
      headers: { ...CORS, 'content-type': 'application/json' },
      body: out.body === undefined ? '' : JSON.stringify(out.body),
    };
  }

  auth(path, method, u, body, who) {
    if (path === 'otp') return { status: 200, body: {} };
    if (path === 'verify') {
      if (body?.token !== CODE) {
        return { status: 403, body: { code: 'otp_expired', error_code: 'otp_expired', msg: 'Token has expired or is invalid' } };
      }
      return { status: 200, body: this.session(this.person(body.email)) };
    }
    if (path === 'token' && u.searchParams.get('grant_type') === 'password') {
      // Capitals in an address do not matter to Supabase either.
      const p = this.people.find((x) => x.email === body?.email?.toLowerCase() && x.password && x.password === body.password);
      return p ? { status: 200, body: this.session(p) } : { status: 400, body: { error_code: 'invalid_credentials', msg: 'Invalid login credentials' } };
    }
    if (path === 'token') {
      const p = this.people.find((x) => `r-${x.id}` === body?.refresh_token);
      return p ? { status: 200, body: this.session(p) } : { status: 400, body: { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' } };
    }
    if (path === 'user') return who ? { status: 200, body: this.session(who).user } : { status: 401, body: { msg: 'no session' } };
    if (path === 'logout') return { status: 204 };
    return { status: 404, body: { msg: `auth ${path}` } };
  }

  /* ------------------------------ tables ------------------------------ */

  rest(table, method, u, headers, body, who) {
    const cols = TABLES[table];
    if (!cols) return { status: 404, body: { code: '42P01', message: `relation "${table}" does not exist` } };
    const uid = who?.id ?? null;
    const q = u.searchParams;
    let bad = null;

    const tests = [];
    for (const [name, raw] of q) {
      if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(name)) continue;
      if (!cols[name]) bad ??= name;
      tests.push(filter(name, raw));
    }
    const mine = () => this.t[table].filter((r) => this.allowed(table, r, uid) && tests.every((f) => f(r)));
    const missing = (name) => ({ status: 400, body: { code: '42703', message: `column ${table}.${name} does not exist` } });
    if (bad) return missing(bad);

    const prefer = headers.prefer ?? '';
    const show = (rows) => {
      const { names, embed } = parseSelect(q.get('select') ?? '*');
      for (const n of names) if (n !== '*' && !cols[n.from ?? n]) return missing(n.from ?? n);
      let list = [...rows];
      for (const part of (q.get('order') ?? '').split(',').filter(Boolean).reverse()) {
        const [c, dir] = part.split('.');
        list.sort((a, b) => cmp(a[c], b[c]) * (dir === 'desc' ? -1 : 1));
      }
      if (q.get('limit')) list = list.slice(0, Number(q.get('limit')));
      const shaped = list.map((r) => {
        const o = names.includes('*')
          ? { ...r }
          : Object.fromEntries(names.map((n) => (n.from ? [n.as, r[n.from]?.[n.inside] ?? null] : [n, r[n] ?? null])));
        for (const e of embed) {
          o[e.table] = this.t[e.table]
            .filter((c) => c.list_id === r.id)
            .map((c) => Object.fromEntries(e.names.map((n) => [n, c[n] ?? null])));
        }
        return o;
      });
      for (const e of embed) for (const n of e.names) if (!TABLES[e.table]?.[n]) return missing(`${e.table}.${n}`);
      if ((headers.accept ?? '').includes('vnd.pgrst.object')) {
        return shaped.length === 1
          ? { status: 200, body: shaped[0] }
          : { status: 406, body: { code: 'PGRST116', message: 'not exactly one row', details: `${shaped.length} rows` } };
      }
      return { status: 200, body: shaped };
    };

    if (method === 'GET') return show(mine());

    if (method === 'POST') {
      const rows = [body ?? []].flat();
      const onto = q.get('on_conflict')?.split(',');
      const done = [];
      for (const given of rows) {
        for (const n of Object.keys(given)) if (!cols[n]) return missing(n);
        const row = fill(cols, given);
        if (table === 'list_items') row.item_key = key(row.name);
        for (const [n, c] of Object.entries(cols)) {
          if (c.must && row[n] == null) return { status: 400, body: { code: '23502', message: `null value in column "${n}"` } };
        }
        if (!this.allowed(table, row, uid)) {
          return { status: 403, body: { code: '42501', message: `new row violates row-level security policy for table "${table}"` } };
        }
        const same = (cn) => this.t[table].find((r) => cn.every((c) => r[c] === row[c]));
        const hit = onto && same(onto);
        if (hit) {
          if (!prefer.includes('ignore-duplicates')) {
            const before = { ...hit };
            Object.assign(hit, given);
            this.tell(table, 'UPDATE', hit, before);
            done.push(hit);
          }
          continue;
        }
        const clash = (UNIQUE[table] ?? []).find(
          (x) => (!x.when || x.when(row)) && this.t[table].some((r) => (!x.when || x.when(r)) && x.on.every((c) => r[c] != null && r[c] === row[c])),
        );
        if (clash) return { status: 409, body: { code: '23505', message: `duplicate key value violates unique constraint "${clash.name}"` } };
        this.t[table].push(row);
        this.tell(table, 'INSERT', row);
        done.push(row);
      }
      if (!prefer.includes('return=representation')) return { status: 201 };
      const back = show(done);
      return { ...back, status: back.status === 200 ? 201 : back.status };
    }

    if (method === 'PATCH') {
      for (const n of Object.keys(body ?? {})) if (!cols[n]) return missing(n);
      const rows = mine();
      for (const r of rows) {
        const before = { ...r };
        Object.assign(r, body);
        if (table === 'list_items') r.item_key = key(r.name);
        this.tell(table, 'UPDATE', r, before);
      }
      return prefer.includes('return=representation') ? show(rows) : { status: 204 };
    }

    if (method === 'DELETE') {
      const gone = new Set(mine());
      for (const r of gone) this.drop(table, r);
      return prefer.includes('return=representation') ? show([...gone]) : { status: 204 };
    }
    return { status: 405, body: { message: method } };
  }

  /** Remove a row and everything that hangs on it. */
  drop(table, row) {
    this.t[table] = this.t[table].filter((r) => r !== row);
    if (table === 'recipes') for (const l of this.t.shopping_lists) if (l.recipe_id === row.id) l.recipe_id = null;
    if (table === 'shopping_lists') for (const i of this.t.list_items.filter((x) => x.list_id === row.id)) this.drop('list_items', i);
    if (table === 'households') {
      for (const n of Object.keys(TABLES)) {
        if (n === 'households' || n === 'list_items' || !TABLES[n].household_id) continue;
        for (const r of this.t[n].filter((x) => x.household_id === row.id)) this.drop(n, r);
      }
    }
    this.tell(table, 'DELETE', row);
  }

  /* ------------------------------ household actions ------------------------------ */

  rpc(name, a, who) {
    const oops = (message) => ({ status: 400, body: { code: 'P0001', message } });
    if (!who) return oops('not_authenticated');
    const entitled = who.trialEnds > Date.now() || who.plus;
    const members = this.t.household_members;
    const me = (h) => members.find((m) => m.household_id === h && m.user_id === who.id);
    const add = (table, row) => {
      const full = fill(TABLES[table], row);
      this.t[table].push(full);
      this.tell(table, 'INSERT', full);
      return full;
    };
    const count = members.filter((m) => m.user_id === who.id).length;

    switch (name) {
      case 'my_entitlement':
        return {
          status: 200,
          body: [{
            entitled, trial_ends_at: iso(who.trialEnds), subscribed_until: who.plus ? iso(Date.now() + 200 * DAY) : null,
            history_cutoff: iso(Date.now() - (entitled ? 365 : 30) * DAY), plus_gate_active: this.selling,
          }],
        };
      case 'create_household': {
        if (!entitled && count >= 1) return oops('household_limit');
        if (!a.p_name?.trim()) return { status: 400, body: { code: '23502', message: 'null value in column "name"' } };
        const h = add('households', { name: a.p_name.trim(), invite_code: `KORB${this.t.households.length + 42}` });
        add('household_members', { household_id: h.id, user_id: who.id, role: 'owner', display_name: a.p_display_name?.trim() || 'Me' });
        return { status: 200, body: h };
      }
      case 'request_join_household': {
        const h = this.t.households.find((x) => x.invite_code === String(a.p_code).trim().toUpperCase());
        if (!h) return oops('invalid_code');
        if (me(h.id)) return { status: 200, body: { status: 'member', request_id: null, household_id: h.id, household_name: h.name } };
        if (!entitled && count >= 1) return oops('household_limit');
        const r =
          this.t.household_join_requests.find((x) => x.household_id === h.id && x.user_id === who.id && x.status === 'pending') ??
          add('household_join_requests', { household_id: h.id, user_id: who.id, display_name: a.p_display_name?.trim() || 'Me', household_name: h.name });
        return { status: 200, body: { status: 'pending', request_id: r.id, household_id: h.id, household_name: h.name } };
      }
      case 'decide_join_request': {
        const r = this.t.household_join_requests.find((x) => x.id === a.p_request);
        if (!r) return oops('no_request');
        if (me(r.household_id)?.role !== 'owner') return oops('not_owner');
        if (r.status !== 'pending') return { status: 204 };
        if (a.p_approve) add('household_members', { household_id: r.household_id, user_id: r.user_id, role: 'member', display_name: r.display_name });
        Object.assign(r, { status: a.p_approve ? 'approved' : 'declined', decided_at: iso(), decided_by: who.id });
        this.tell('household_join_requests', 'UPDATE', r);
        return { status: 204 };
      }
      case 'cancel_join_request':
        this.t.household_join_requests = this.t.household_join_requests.filter((x) => !(x.id === a.p_request && x.user_id === who.id));
        return { status: 204 };
      case 'mark_join_requests_seen':
        for (const r of this.t.household_join_requests) if (r.household_id === a.p_household) r.seen_at ??= iso();
        return { status: 204 };
      case 'leave_household': {
        if (me(a.p_household)) this.drop('household_members', me(a.p_household));
        const left = members.length && this.t.household_members.filter((m) => m.household_id === a.p_household);
        const home = this.t.households.find((h) => h.id === a.p_household);
        if (home && !left.length) this.drop('households', home);
        else if (left.length && !left.some((m) => m.role === 'owner')) left[0].role = 'owner';
        return { status: 204 };
      }
      case 'remove_member': {
        if (me(a.p_household)?.role !== 'owner') return oops('not_owner');
        if (a.p_user === who.id) return oops('use_leave');
        const m = members.find((x) => x.household_id === a.p_household && x.user_id === a.p_user && x.role !== 'owner');
        if (m) this.drop('household_members', m);
        return { status: 204 };
      }
      case 'set_display_name':
        for (const m of members) if (m.user_id === who.id) m.display_name = a.p_name;
        return { status: 204 };
      case 'delete_account':
        for (const h of this.homes(who.id)) this.rpc('leave_household', { p_household: h }, who);
        this.people = this.people.filter((p) => p !== who);
        return { status: 204 };
      case 'register_device_token':
      case 'forget_device_token':
        return { status: 204 };
      default:
        return { status: 404, body: { code: 'PGRST202', message: `no function ${name}` } };
    }
  }

  /* ------------------------------ live updates ------------------------------ */

  /** One phone's open line. `send` gets a ready message. */
  connect(send) {
    const s = { send, joined: new Map() };
    this.sockets.add(s);
    return {
      message: (raw) => this.heard(s, raw),
      close: () => {
        this.sockets.delete(s);
        for (const [topic, j] of s.joined) if (j.presence) this.presence(topic);
      },
    };
  }

  heard(s, raw) {
    if (typeof raw !== 'string') return;
    const [joinRef, ref, topic, event, payload] = JSON.parse(raw);
    const reply = (response = {}) => s.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]));
    if (event === 'heartbeat' || event === 'access_token') return reply();
    if (event === 'phx_join') {
      const uid = this.whoIs({ authorization: `Bearer ${payload.access_token ?? ''}` })?.id ?? null;
      const wants = (payload.config?.postgres_changes ?? []).map((c, i) => ({ id: i + 1, ...c }));
      s.joined.set(topic, { joinRef, uid, wants, key: payload.config?.presence?.key, presence: null });
      reply({ postgres_changes: wants });
      s.send(JSON.stringify([joinRef, null, topic, 'presence_state', this.presenceOf(topic)]));
      return;
    }
    if (event === 'phx_leave') {
      const had = s.joined.get(topic)?.presence;
      s.joined.delete(topic);
      reply();
      if (had) this.presence(topic);
      return;
    }
    if (event === 'presence') {
      const j = s.joined.get(topic);
      if (j) j.presence = payload.event === 'untrack' ? null : (payload.payload ?? {});
      reply();
      this.presence(topic);
    }
  }

  presenceOf(topic) {
    const all = {};
    let n = 0;
    for (const s of this.sockets) {
      const j = s.joined.get(topic);
      if (j?.presence) (all[j.key] ??= { metas: [] }).metas.push({ phx_ref: String(++n), ...j.presence });
    }
    return all;
  }

  presence(topic) {
    for (const s of this.sockets) {
      const j = s.joined.get(topic);
      if (j) s.send(JSON.stringify([j.joinRef, null, topic, 'presence_state', this.presenceOf(topic)]));
    }
  }

  tell(table, type, row, before) {
    const record = { ...row };
    setTimeout(() => {
      for (const s of this.sockets) {
        for (const [topic, j] of s.joined) {
          // Somebody who was just removed has to hear that as well.
          if (type !== 'DELETE' && !this.allowed(table, record, j.uid)) continue;
          const ids = j.wants
            .filter((w) => w.table === table && (w.event === '*' || w.event === type))
            .filter((w) => !w.filter || filter(...splitFilter(w.filter))(record))
            .map((w) => w.id);
          if (!ids.length) continue;
          const data = {
            schema: 'public', table, type, commit_timestamp: iso(), columns: [], errors: null,
            record: type === 'DELETE' ? {} : record, old_record: type === 'INSERT' ? {} : { id: (before ?? record).id },
          };
          s.send(JSON.stringify([j.joinRef, null, topic, 'postgres_changes', { ids, data }]));
        }
      }
    }, 40);
  }
}

/* ------------------------------ helpers ------------------------------ */

function fill(cols, given) {
  const row = {};
  for (const [n, { def }] of Object.entries(cols)) {
    row[n] = given[n] !== undefined ? given[n]
      : def === undefined ? null
      : def === 'uuid' ? randomUUID()
      : def === 'now' ? iso()
      : def === 'false' ? false
      : /^\d+$/.test(def) ? Number(def)
      : def;
  }
  return row;
}

const cmp = (a, b) => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : a < b ? -1 : a > b ? 1 : 0);

function splitFilter(s) {
  const at = s.indexOf('=');
  return [s.slice(0, at), s.slice(at + 1)];
}

/** One `column=op.value` part of an address. */
function filter(name, raw) {
  const not = raw.startsWith('not.');
  const rest = not ? raw.slice(4) : raw;
  const at = rest.indexOf('.');
  const op = rest.slice(0, at);
  const val = rest.slice(at + 1);
  const same = (a, b) => String(a) === b;
  const test = {
    eq: (x) => x != null && same(x, val),
    neq: (x) => x != null && !same(x, val),
    is: (x) => (val === 'null' ? x == null : String(x) === val),
    in: (x) => x != null && (val.slice(1, -1).match(/"(?:[^"\\]|\\.)*"|[^,]+/g) ?? []).map((v) => v.replace(/^"|"$/g, '').replace(/\\(.)/g, '$1')).includes(String(x)),
    gt: (x) => x != null && String(x) > val,
    gte: (x) => x != null && String(x) >= val,
    lt: (x) => x != null && String(x) < val,
    lte: (x) => x != null && String(x) <= val,
  }[op];
  if (!test) throw new Error(`the pretend server does not know the filter "${name}=${raw}"`);
  return (r) => test(r[name]) !== not;
}

function parseSelect(s) {
  const embed = [];
  const flat = s.replace(/\s/g, '').replace(/([a-z_]+)\(([^)]*)\),?/g, (_, table, names) => {
    embed.push({ table, names: names.split(',') });
    return '';
  });
  // `scan_version:scan->version` reads one value out of a json column.
  const names = flat
    .split(',')
    .filter(Boolean)
    .map((n) => {
      const m = /^(?:([a-z_]+):)?([a-z_]+)->>?([a-z_]+)$/i.exec(n);
      return m ? { as: m[1] ?? m[3], from: m[2], inside: m[3] } : n;
    });
  return { names, embed };
}
