const MAX_BODY_BYTES = 8192;
const ALLOWED_PLATFORMS = new Set(['Android', 'iOS', 'Windows', 'Linux', 'macOS', 'Web']);
const PLACEHOLDER_RE = /^(n\/?a|tbd|todo|none|null|test|testing|demo|sample|placeholder|app name|developer|desc|description|string)$/i;
const FORGE_HOSTS = new Set(['github.com', 'gitlab.com', 'codeberg.org']);
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

function sanitizeCell(value) {
  return String(value || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/\|/g, '/')
    .replace(/\[|\]/g, '')
    .trim();
}

function hasMeaningfulText(value, minAlnum) {
  const cleaned = sanitizeCell(value);
  if (!cleaned || PLACEHOLDER_RE.test(cleaned)) return false;
  const alnum = cleaned.match(/[a-z0-9]/gi) || [];
  return alnum.length >= minAlnum;
}

function isValidPublicHttpUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.length > 400) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (!host.includes('.') || IPV4_RE.test(host) || host.startsWith('[')) return false;
    if (
      host === 'localhost' ||
      host === 'example.com' ||
      host.endsWith('.example.com') ||
      host.endsWith('.local') ||
      host.endsWith('.invalid')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function normalizeName(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function normalizeUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const pathname = parsed.pathname.replace(/\/+$/, '').toLowerCase();

    if (host === 'play.google.com' && pathname === '/store/apps/details') {
      const appId = parsed.searchParams.get('id')?.toLowerCase() || '';
      return appId ? `${host}${pathname}?id=${appId}` : '';
    }
    if (host === 'apps.apple.com') {
      const idMatch = pathname.match(/\/id(\d+)/);
      return idMatch ? `${host}/app/id${idMatch[1]}` : `${host}${pathname}`;
    }
    if (FORGE_HOSTS.has(host)) {
      const parts = pathname.split('/').filter(Boolean);
      if (parts.length >= 2) {
        const repo = parts[1].replace(/\.git$/, '');
        return `${host}/${parts[0]}/${repo}`;
      }
    }
    return `${host}${pathname.replace(/\.git$/, '')}`;
  } catch {
    return '';
  }
}

function corsHeaders(env, origin) {
  const allowed = (env.ALLOWED_ORIGIN || 'https://nothingarchive.tech')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allow = origin && allowed.includes(origin) ? origin : allowed[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
}

function jsonResponse(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...headers,
    },
  });
}

async function verifyTurnstile(secret, token, remoteIp) {
  const form = new URLSearchParams();
  form.set('secret', secret);
  form.set('response', token);
  if (remoteIp) form.set('remoteip', remoteIp);

  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) return false;
  const data = await res.json();
  return Boolean(data.success);
}

async function fetchCatalogFile(repo, path, token) {
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/${path}?ref=main`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github.raw+json',
      'User-Agent': 'nothing-archive-showcase-worker',
    },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${path}: HTTP ${res.status}`);
  }
  return res.text();
}

async function fetchOpenShowcasePrs(repo, token) {
  const res = await fetch(`https://api.github.com/repos/${repo}/pulls?state=open&per_page=100`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'nothing-archive-showcase-worker',
    },
  });
  if (!res.ok) return [];
  const prs = await res.json();
  return Array.isArray(prs)
    ? prs.filter((pr) => typeof pr.head?.ref === 'string' && pr.head.ref.startsWith('showcase/add-'))
    : [];
}

function hasSectionTable(markdown, category, subCategory) {
  const lines = markdown.split(/\r?\n/);
  const catTarget = category.toLowerCase();
  const subTarget = subCategory.toLowerCase();

  let catStart = -1;
  let catEnd = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith('## ')) {
      const heading = trimmed.slice(3).trim().toLowerCase();
      if (catStart === -1 && heading === catTarget) catStart = i;
      else if (catStart !== -1) {
        catEnd = i;
        break;
      }
    }
  }
  if (catStart === -1) return false;

  let sectionStart = catStart;
  let sectionEnd = catEnd;
  if (subTarget && subTarget !== 'none') {
    let foundSub = -1;
    for (let i = catStart + 1; i < catEnd; i++) {
      const trimmed = lines[i].trim();
      if (trimmed.startsWith('### ')) {
        const heading = trimmed.slice(4).trim().toLowerCase();
        if (foundSub === -1 && heading === subTarget) foundSub = i;
        else if (foundSub !== -1) {
          sectionEnd = i;
          break;
        }
      }
    }
    if (foundSub === -1) return false;
    sectionStart = foundSub;
  }

  for (let i = sectionStart + 1; i < sectionEnd; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith('|') && /^[\s|:-]+$/.test(trimmed) && trimmed.includes('-')) {
      return true;
    }
  }
  return false;
}

function extractRowName(rowLine) {
  const m = rowLine.match(/^\|\s*\[([^\]]+)\]/);
  return m ? m[1].trim() : '';
}

function extractRowDeveloper(rowLine) {
  const cols = rowLine.replace(/^\|/, '').replace(/\|$/, '').split('|');
  return cols.length >= 2 ? cols[1].trim() : '';
}

function findDuplicate(markdowns, targets, targetName, targetDev) {
  const re = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
  for (const { file, content } of markdowns) {
    for (const line of content.split(/\r?\n/)) {
      if (!line.trim().startsWith('|')) continue;
      if (/^[\s|:-]+$/.test(line.trim())) continue;
      let m;
      re.lastIndex = 0;
      while ((m = re.exec(line)) !== null) {
        const normalized = normalizeUrl(m[2]);
        if (normalized && targets.includes(normalized)) {
          return { file, name: extractRowName(line) || m[1].trim(), url: m[2].trim() };
        }
      }
      if (
        targetName.length >= 2 &&
        targetDev.length >= 2 &&
        normalizeName(extractRowName(line)) === targetName &&
        normalizeName(extractRowDeveloper(line)) === targetDev
      ) {
        return { file, name: extractRowName(line), url: '' };
      }
    }
  }
  return null;
}

function findDuplicateInOpenPrs(prs, targets, targetName) {
  const re = /https?:\/\/[^\s)>\]]+/g;
  for (const pr of prs) {
    const body = String(pr.body || '');
    const titleMatch = String(pr.title || '').replace(/^docs\(showcase\):\s*Add\s+/i, '').trim();
    const urls = body.match(re) || [];
    for (const raw of urls) {
      const norm = normalizeUrl(raw);
      if (norm && targets.includes(norm)) {
        return { number: pr.number, title: titleMatch || pr.title };
      }
    }
    if (targetName.length >= 2 && normalizeName(titleMatch) === targetName) {
      return { number: pr.number, title: titleMatch };
    }
  }
  return null;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const cors = corsHeaders(env, origin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(request.url);
    if (request.method !== 'POST' || url.pathname !== '/submit') {
      return jsonResponse({ ok: false, error: 'Not found.' }, 404, cors);
    }

    const contentType = request.headers.get('Content-Type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return jsonResponse({ ok: false, error: 'Expected application/json.' }, 415, cors);
    }

    const contentLength = Number(request.headers.get('Content-Length') || '0');
    if (contentLength > MAX_BODY_BYTES) {
      return jsonResponse({ ok: false, error: 'Payload too large.' }, 413, cors);
    }

    const rawText = await request.text();
    if (!rawText.trim() || rawText.length > MAX_BODY_BYTES) {
      return jsonResponse({ ok: false, error: 'Empty or oversized payload.' }, 400, cors);
    }

    let body;
    try {
      body = JSON.parse(rawText);
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid JSON body.' }, 400, cors);
    }

    // Drop honeypot bot submissions quietly without touching Turnstile or GitHub API.
    if (body.hp && String(body.hp).trim() !== '') {
      return jsonResponse({ ok: true, message: 'Submission queued.' }, 202, cors);
    }

    const source = body.source === 'projects' ? 'projects' : body.source === 'apps' ? 'apps' : '';
    const name = sanitizeCell(body.name).slice(0, 80);
    const developer = sanitizeCell(body.developer).slice(0, 80);
    const primaryUrl = String(body.url || '').trim().slice(0, 400);
    const repoUrl = String(body.repoUrl || '').trim().slice(0, 400);
    const category = sanitizeCell(body.category).slice(0, 120);
    const subCategory = sanitizeCell(body.subCategory).slice(0, 120);
    const description = sanitizeCell(body.description).slice(0, 360);
    const platforms = Array.isArray(body.platforms)
      ? [...new Set(body.platforms.map((p) => sanitizeCell(p)).filter((p) => ALLOWED_PLATFORMS.has(p)))]
      : [];
    const turnstileToken = String(body.turnstileToken || '').trim();

    if (!source || !category || platforms.length === 0) {
      return jsonResponse({ ok: false, error: 'Missing required submission fields.' }, 400, cors);
    }
    if (!hasMeaningfulText(name, 2) || !hasMeaningfulText(developer, 2) || !hasMeaningfulText(description, 10)) {
      return jsonResponse({ ok: false, error: 'Name, developer, and description cannot be blank or placeholders.' }, 400, cors);
    }
    if (!isValidPublicHttpUrl(primaryUrl) || (repoUrl && !isValidPublicHttpUrl(repoUrl))) {
      return jsonResponse({ ok: false, error: 'URLs must be valid public http or https links.' }, 400, cors);
    }
    if (!turnstileToken) {
      return jsonResponse({ ok: false, error: 'Complete the verification check first.' }, 400, cors);
    }

    const ip = request.headers.get('CF-Connecting-IP') || '';
    const humanOk = await verifyTurnstile(env.TURNSTILE_SECRET_KEY, turnstileToken, ip);
    if (!humanOk) {
      return jsonResponse({ ok: false, error: 'Verification failed. Retry and submit again.' }, 403, cors);
    }

    const repo = env.GITHUB_REPO || 'spike0en/nothing_archive';
    const [appsMd, projectsMd, openPrs] = await Promise.all([
      fetchCatalogFile(repo, 'website/docs/apps.md', env.GITHUB_TOKEN),
      fetchCatalogFile(repo, 'website/docs/projects.md', env.GITHUB_TOKEN),
      fetchOpenShowcasePrs(repo, env.GITHUB_TOKEN),
    ]);

    const targetMd = source === 'apps' ? appsMd : projectsMd;
    if (!hasSectionTable(targetMd, category, subCategory)) {
      return jsonResponse({ ok: false, error: 'Selected category or subcategory does not exist.' }, 400, cors);
    }

    const targets = [normalizeUrl(primaryUrl), normalizeUrl(repoUrl)].filter(Boolean);
    const targetName = normalizeName(name);
    const targetDev = normalizeName(developer);

    const duplicate = findDuplicate(
      [
        { file: 'apps.md', content: appsMd },
        { file: 'projects.md', content: projectsMd },
      ],
      targets,
      targetName,
      targetDev,
    );
    if (duplicate) {
      return jsonResponse(
        {
          ok: false,
          code: 'DUPLICATE_URL',
          error: `Already listed as "${duplicate.name}" in ${duplicate.file}.`,
        },
        409,
        cors,
      );
    }

    const pendingDup = findDuplicateInOpenPrs(openPrs, targets, targetName);
    if (pendingDup) {
      return jsonResponse(
        {
          ok: false,
          code: 'DUPLICATE_PENDING_PR',
          error: `Already pending review in PR #${pendingDup.number} (${pendingDup.title}).`,
        },
        409,
        cors,
      );
    }

    const dispatchRes = await fetch(`https://api.github.com/repos/${repo}/dispatches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'nothing-archive-showcase-worker',
      },
      body: JSON.stringify({
        event_type: 'showcase-submission',
        client_payload: {
          source,
          name,
          developer,
          url: primaryUrl,
          repoUrl,
          category,
          subCategory,
          platforms,
          description,
        },
      }),
    });

    if (!dispatchRes.ok) {
      return jsonResponse({ ok: false, error: 'Could not queue submission PR.' }, 502, cors);
    }

    return jsonResponse(
      { ok: true, message: 'Submission queued. A review PR will open shortly.' },
      202,
      cors,
    );
  },
};
