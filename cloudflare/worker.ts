// Cloudflare Worker adapter implementing the exact same /api/* contract against Cloudflare D1 & R2.

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  all<T = Record<string, unknown>>(): Promise<{results: T[]}>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{success: boolean}>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {'Content-Type': 'application/json'},
  });
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function parseJsonSafe(raw: unknown, fallback: unknown): unknown {
  if (typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const {pathname, searchParams} = url;
    const method = request.method;

    if (!pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    try {
      if (pathname === '/api/health') {
        return json({ok: true});
      }

      if (pathname === '/api/customers' && method === 'GET') {
        const q = (searchParams.get('q') || '').trim();
        const res = q
          ? await env.DB.prepare(
              `SELECT * FROM customers WHERE name LIKE ? OR phone LIKE ? OR project_name LIKE ? OR address LIKE ? ORDER BY updated_at DESC`,
            )
              .bind(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
              .all()
          : await env.DB.prepare(`SELECT * FROM customers ORDER BY updated_at DESC`).all();
        return json({customers: res.results});
      }

      if (pathname === '/api/customers' && method === 'POST') {
        const body = (await request.json()) as Record<string, unknown>;
        const name = String(body.name || '').trim();
        if (!name) return json({error: 'Customer name is required.'}, 400);
        const now = new Date().toISOString();
        const id = String(body.id || makeId('cust'));
        await env.DB.prepare(
          `INSERT OR REPLACE INTO customers (id, name, designation, attention, phone, nid, father_name, address, project_name, area_code, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT created_at FROM customers WHERE id = ?), ?), ?)`,
        )
          .bind(
            id,
            name,
            String(body.designation || ''),
            String(body.attention || ''),
            String(body.phone || ''),
            String(body.nid || ''),
            String(body.father_name || ''),
            String(body.address || ''),
            String(body.project_name || ''),
            String(body.area_code || ''),
            String(body.notes || ''),
            id,
            now,
            now,
          )
          .run();
        const customer = await env.DB.prepare(`SELECT * FROM customers WHERE id = ?`).bind(id).first();
        return json({customer});
      }

      if (pathname.startsWith('/api/customers/') && method === 'DELETE') {
        const id = decodeURIComponent(pathname.slice('/api/customers/'.length));
        await env.DB.prepare(`DELETE FROM customers WHERE id = ?`).bind(id).run();
        return json({ok: true});
      }

      if (pathname === '/api/next-ref' && method === 'GET') {
        const kind = searchParams.get('kind') || 'quotation';
        const areaCode =
          (searchParams.get('areaCode') || 'cc')
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '')
            .slice(0, 4) || 'cc';
        const dateStr = searchParams.get('date') || new Date().toISOString().slice(0, 10);
        const parts = dateStr.split('-');
        const yymmdd = `${(parts[0] || '2026').slice(-2)}${parts[1] || '01'}${parts[2] || '01'}`;

        if (kind === 'agreement') {
          const existing = await env.DB.prepare(`SELECT ref_number FROM agreements`).all<{ref_number: string}>();
          const used = new Set(existing.results.map((r) => r.ref_number));
          let seq = existing.results.length + 1;
          let ref = `CC/AGR/${yymmdd}${String(seq).padStart(3, '0')}`;
          while (used.has(ref)) {
            seq++;
            ref = `CC/AGR/${yymmdd}${String(seq).padStart(3, '0')}`;
          }
          return json({ref_number: ref});
        }

        const existing = await env.DB.prepare(`SELECT ref_number, quotation_no FROM quotations`).all<{
          ref_number: string;
          quotation_no: string;
        }>();
        const usedRefs = new Set(existing.results.map((r) => r.ref_number));
        const usedQNos = new Set(existing.results.map((r) => r.quotation_no));
        let seq = existing.results.filter((r) => r.quotation_no.includes(yymmdd)).length + 1;
        let refNumber = `${areaCode}-${yymmdd}${String(seq).padStart(3, '0')}`;
        let quotationNo = `CC/QTN/${yymmdd}${String(seq).padStart(3, '0')}`;
        while (usedRefs.has(refNumber) || usedQNos.has(quotationNo)) {
          seq++;
          refNumber = `${areaCode}-${yymmdd}${String(seq).padStart(3, '0')}`;
          quotationNo = `CC/QTN/${yymmdd}${String(seq).padStart(3, '0')}`;
        }
        return json({ref_number: refNumber, quotation_no: quotationNo});
      }

      if (pathname === '/api/quotations' && method === 'GET') {
        const res = await env.DB.prepare(`SELECT * FROM quotations ORDER BY updated_at DESC`).all();
        return json({quotations: res.results});
      }

      if (pathname.startsWith('/api/quotations/') && !pathname.endsWith('/status') && method === 'GET') {
        const id = decodeURIComponent(pathname.slice('/api/quotations/'.length));
        const quotation = await env.DB.prepare(`SELECT * FROM quotations WHERE id = ?`).bind(id).first();
        if (!quotation) return json({error: 'Quotation not found.'}, 404);
        const vers = await env.DB.prepare(
          `SELECT * FROM quotation_versions WHERE quotation_id = ? ORDER BY version_number DESC`,
        )
          .bind(id)
          .all();
        return json({
          quotation,
          versions: vers.results.map((v) => ({
            ...v,
            answers: parseJsonSafe(v.answers_json, {}),
            boq_rows: parseJsonSafe(v.boq_rows_json, []),
            extra_config: parseJsonSafe(v.extra_config_json, {}),
          })),
        });
      }

      if (pathname === '/api/quotations' && method === 'POST') {
        const body = (await request.json()) as Record<string, unknown>;
        const now = new Date().toISOString();
        const id = String(body.id || makeId('qt'));
        const refNumber = String(body.ref_number || '').trim();
        const quotationNo = String(body.quotation_no || '').trim();
        const existing = await env.DB.prepare(`SELECT current_version FROM quotations WHERE id = ?`)
          .bind(id)
          .first<{current_version: number}>();
        const nextVer = existing ? existing.current_version + 1 : 1;

        await env.DB.prepare(
          `INSERT OR REPLACE INTO quotations (id, ref_number, quotation_no, customer_id, client_name, phone, project_name, quote_date, status, language, length_mode, format_pref, current_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT created_at FROM quotations WHERE id = ?), ?), ?)`,
        )
          .bind(
            id,
            refNumber,
            quotationNo,
            body.customer_id || null,
            String(body.client_name || ''),
            String(body.phone || ''),
            String(body.project_name || ''),
            String(body.quote_date || now.slice(0, 10)),
            String(body.status || 'Draft'),
            String(body.language || 'English'),
            String(body.length_mode || 'Full'),
            String(body.format_pref || 'Both'),
            nextVer,
            id,
            now,
            now,
          )
          .run();

        await env.DB.prepare(
          `INSERT INTO quotation_versions (id, quotation_id, version_number, ref_number, quotation_no, quote_date, status, language, length_mode, format_pref, answers_json, boq_rows_json, extra_config_json, version_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
          .bind(
            makeId('qtv'),
            id,
            nextVer,
            refNumber,
            quotationNo,
            String(body.quote_date || now.slice(0, 10)),
            String(body.status || 'Draft'),
            String(body.language || 'English'),
            String(body.length_mode || 'Full'),
            String(body.format_pref || 'Both'),
            JSON.stringify(body.answers || {}),
            JSON.stringify(body.boq_rows || []),
            JSON.stringify(body.extra_config || {}),
            String(body.version_note || ''),
            now,
          )
          .run();

        const quotation = await env.DB.prepare(`SELECT * FROM quotations WHERE id = ?`).bind(id).first();
        return json({quotation, version_number: nextVer});
      }

      if (pathname === '/api/agreements' && method === 'GET') {
        const res = await env.DB.prepare(`SELECT * FROM agreements ORDER BY updated_at DESC`).all();
        return json({agreements: res.results});
      }

      if (pathname === '/api/settings' && method === 'GET') {
        const rows = await env.DB.prepare(`SELECT key, value_json FROM app_settings`).all<{
          key: string;
          value_json: string;
        }>();
        const settings: Record<string, unknown> = {};
        for (const r of rows.results) settings[r.key] = parseJsonSafe(r.value_json, null);
        return json({settings});
      }

      if (pathname.startsWith('/api/settings/') && method === 'PUT') {
        const key = decodeURIComponent(pathname.slice('/api/settings/'.length));
        const body = (await request.json()) as Record<string, unknown>;
        await env.DB.prepare(
          `INSERT OR REPLACE INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`,
        )
          .bind(key, JSON.stringify(body.value ?? null), new Date().toISOString())
          .run();
        return json({ok: true});
      }

      return json({error: 'Endpoint not implemented in edge worker.'}, 404);
    } catch (err) {
      return json({error: err instanceof Error ? err.message : 'Internal worker error'}, 500);
    }
  },
};
