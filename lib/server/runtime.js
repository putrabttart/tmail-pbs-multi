import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { platform, result, currentSite, scopedDb as getSupabaseAdmin, requireAdmin, HttpError, inbound, limit } from './platform';
import { adminDomains, addDomain, updateDomain, deleteDomain } from './domains';
import { z } from 'zod';

import { simpleParser } from 'mailparser';

const MODULE_INSTANCE_ID =
  typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : crypto.randomBytes(16).toString('hex');

function supabaseErrorToHttpError(action, table, error, fallbackMessage = 'Supabase operation failed') {
  const rawMessage = String(error?.message || fallbackMessage);
  const normalizedMessage = rawMessage.toLowerCase();
  const status = Number(error?.code || error?.status || error?.response?.status || 0);
  const schemaCacheError = normalizedMessage.includes('schema cache');
  const missingColumn = normalizedMessage.includes('could not find') && normalizedMessage.includes('column');
  const unavailable = [502, 503, 504].includes(status) ||
    normalizedMessage.includes('bad gateway') ||
    normalizedMessage.includes('service unavailable') ||
    normalizedMessage.includes('gateway timeout');
  const code = schemaCacheError || missingColumn ? 'SUPABASE_SCHEMA_CACHE_MISMATCH' : 'SUPABASE_ERROR';
  const resolvedCode = unavailable ? 'SUPABASE_UNAVAILABLE' : code;
  const message = resolvedCode === 'SUPABASE_SCHEMA_CACHE_MISMATCH'
    ? `Skema Supabase belum sinkron untuk tabel ${table}: ${rawMessage}. Jalankan migrasi terbaru lalu reload schema cache.`
    : resolvedCode === 'SUPABASE_UNAVAILABLE'
      ? `Supabase sementara tidak dapat dihubungi saat ${action} tabel ${table}. Coba lagi dalam beberapa detik.`
    : `${fallbackMessage}: ${rawMessage}`;

  return new HttpError(unavailable ? 503 : 500, message, {
    code: resolvedCode,
    details: {
      action,
      table,
      supabaseCode: error?.code || null,
      hint: error?.hint || null,
      details: error?.details || null,
      ...(unavailable ? { retryAfterSeconds: 15 } : {})
    }
  });
}

function isTransientSupabaseError(error) {
  const status = Number(error?.code || error?.status || error?.response?.status || 0);
  const message = String(error?.message || '').toLowerCase();
  return [502, 503, 504].includes(status) ||
    message.includes('bad gateway') ||
    message.includes('service unavailable') ||
    message.includes('gateway timeout');
}

const LOG_LEVELS = { info: 0, warn: 1, error: 2 };
const CURRENT_LOG_LEVEL = LOG_LEVELS[process.env.LOG_LEVEL] ?? LOG_LEVELS.info;

function log(level, message, meta = {}) {
  if (LOG_LEVELS[level] >= CURRENT_LOG_LEVEL) {
    console.log(
      JSON.stringify({ level, message, ...meta, timestamp: new Date().toISOString() })
    );
  }
}

// ========== ENV VALIDATION ==========
const envSchema = z.object({
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().optional(),
  ADMIN_API_KEY: z.string().optional(),
  ADMIN_EMAILS: z.string().optional(),
  PARTNER_API_ENABLED: z.string().optional(),
  PARTNER_KEY_PEPPER: z.string().optional(),
  PARTNER_DEFAULT_RATE_LIMIT: z.string().optional(),
  PARTNER_MAX_WAIT_SECONDS: z.string().optional(),
  ALLOWED_ORIGINS: z.string().optional(),
  MAX_MESSAGES: z.string().optional(),
  MAX_LOGS: z.string().optional(),
  TOKEN_ENCRYPTION_KEY: z.string().optional(),
  TOKEN_PATH: z.string().optional(),
  DATA_DIR: z.string().optional(),
  SUPABASE_URL: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  SUPABASE_KV_TABLE: z.string().optional(),
  SUPABASE_TABLE_ALIASES: z.string().optional(),
  SUPABASE_TABLE_DOMAINS: z.string().optional(),
  SUPABASE_TABLE_LOGS: z.string().optional(),
  SUPABASE_TABLE_MESSAGES: z.string().optional(),
  SUPABASE_TABLE_AUDIT: z.string().optional(),
  SUPABASE_TABLE_API_KEYS: z.string().optional(),
  SUPABASE_TABLE_PARTNER_ALIASES: z.string().optional(),
  SUPABASE_TABLE_PARTNER_ACCESS_LOGS: z.string().optional()
});

function loadEnv() {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(
      `Missing required environment variables: ${parsed.error.issues
        .map((i) => i.path.join('.'))
        .join(', ')}`
    );
  }
  return parsed.data;
}

const env = loadEnv();
const ROOT_DIR = process.cwd();
const fsPromises = fs.promises;

const DEFAULT_DATA_DIR = path.join(ROOT_DIR, 'data');
const LEGACY_DATA_DIR = path.join(ROOT_DIR, 'gmail-backend', 'data');
const DATA_DIR = env.DATA_DIR || (fs.existsSync(DEFAULT_DATA_DIR) ? DEFAULT_DATA_DIR : LEGACY_DATA_DIR);

const DEFAULT_TOKEN_PATH = path.join(ROOT_DIR, 'token.json');
const LEGACY_TOKEN_PATH = path.join(ROOT_DIR, 'gmail-backend', 'token.json');
// Prefer new location, fallback to legacy hanya jika ada dan default belum ada
const TOKEN_PATH = env.TOKEN_PATH || DEFAULT_TOKEN_PATH;
const ALIASES_PATH = path.join(DATA_DIR, 'aliases.json');
const ALIAS_FILTERS_PATH = path.join(DATA_DIR, 'alias-filters.json');
const DOMAINS_PATH = path.join(DATA_DIR, 'domains.json');
const LOGS_PATH = path.join(DATA_DIR, 'logs.json');
const AUDIT_PATH = path.join(DATA_DIR, 'audit.json');
const API_KEYS_PATH = path.join(DATA_DIR, 'api-keys.json');
const PARTNER_ALIASES_PATH = path.join(DATA_DIR, 'partner-aliases.json');
const PARTNER_ACCESS_LOGS_PATH = path.join(DATA_DIR, 'partner-access-logs.json');

function parseBoolEnv(value, fallback = false) {
  if (typeof value !== 'string') return fallback;
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

const ALLOWED_ORIGINS = (env.ALLOWED_ORIGINS || 'http://localhost:3000').split(',')
  .map((v) => v.trim())
  .filter(Boolean);
const MAX_MESSAGES = Math.min(parseInt(env.MAX_MESSAGES || '20', 10) || 20, 50);
const MAX_LOGS = Math.min(parseInt(env.MAX_LOGS || '5000', 10) || 5000, 20000);
const TOKEN_ENCRYPTION_KEY = env.TOKEN_ENCRYPTION_KEY || null;
const PARTNER_API_ENABLED = parseBoolEnv(env.PARTNER_API_ENABLED, true);
const PARTNER_KEY_PEPPER = env.PARTNER_KEY_PEPPER || '';
const PARTNER_DEFAULT_RATE_LIMIT = Math.min(
  Math.max(parseInt(env.PARTNER_DEFAULT_RATE_LIMIT || '60', 10) || 60, 10),
  600
);
const PARTNER_MAX_WAIT_SECONDS = Math.min(
  Math.max(parseInt(env.PARTNER_MAX_WAIT_SECONDS || '20', 10) || 20, 0),
  60
);
const GMAIL_LIST_CACHE_TTL_MS = 15 * 1000;
const GMAIL_METADATA_CONCURRENCY = 3;
const SUPABASE_PAGE_SIZE = 1000;
const ADMIN_EMAILS = (env.ADMIN_EMAILS || '')
  .split(',')
  .map((v) => v.trim().toLowerCase())
  .filter(Boolean);

const SUPABASE_URL = env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const SUPABASE_KV_TABLE = 'app_kv';
const SUPABASE_TABLE_ALIASES = 'app_aliases';
const SUPABASE_TABLE_DOMAINS = 'app_domains';
const SUPABASE_TABLE_LOGS = 'app_logs';
const SUPABASE_TABLE_MESSAGES = 'app_messages';
const SUPABASE_TABLE_AUDIT = 'app_audit';
const SUPABASE_TABLE_API_KEYS = 'app_api_keys';
const SUPABASE_TABLE_PARTNER_ALIASES =
  'app_partner_aliases';
const SUPABASE_TABLE_PARTNER_ACCESS_LOGS =
  'app_partner_access_logs';
const USE_SUPABASE_STORAGE = true;

const STORAGE_KEYS = {
  [TOKEN_PATH]: 'token',
  [ALIASES_PATH]: 'aliases',
  [ALIAS_FILTERS_PATH]: 'alias_filters',
  [DOMAINS_PATH]: 'domains',
  [LOGS_PATH]: 'logs',
  [AUDIT_PATH]: 'audit',
  [API_KEYS_PATH]: 'api_keys',
  [PARTNER_ALIASES_PATH]: 'partner_aliases',
  [PARTNER_ACCESS_LOGS_PATH]: 'partner_access_logs'
};

function getStorageKey(file) {
  return STORAGE_KEYS[file] || path.basename(file);
}

async function supabaseGet(key) {
  const client = getSupabaseAdmin();
  if (!client) return null;
  const { data, error } = await client
    .from(SUPABASE_KV_TABLE)
    .select('value')
    .eq('key', key)
    .maybeSingle();
  if (error) {
    log('error', 'Supabase get failed', { key, error: error.message });
    return null;
  }
  return data?.value ?? null;
}

async function supabaseSet(key, value) {
  const client = getSupabaseAdmin();
  if (!client) return;
  const { error } = await client
    .from(SUPABASE_KV_TABLE)
    .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  if (error) {
    log('error', 'Supabase set failed', { key, error: error.message });
    throw supabaseErrorToHttpError('upsert', SUPABASE_KV_TABLE, error, 'Gagal menyimpan data Supabase');
  }
}

async function supabaseSelectAll(table, orderBy = null) {
  const client = getSupabaseAdmin();
  if (!client) return null;
  const selectPage = async (from, to) => {
    let query = client.from(table).select('*');
    if (orderBy) query = query.order(orderBy, { ascending: true });
    return query.range(from, to);
  };
  const rows = [];
  let from = 0;

  while (true) {
    let { data, error } = await selectPage(from, from + SUPABASE_PAGE_SIZE - 1);
    if (error && isTransientSupabaseError(error)) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      ({ data, error } = await selectPage(from, from + SUPABASE_PAGE_SIZE - 1));
    }
    if (error) {
      log('error', 'Supabase select failed', { table, error: error.message, from });
      throw supabaseErrorToHttpError('select', table, error, 'Gagal membaca data Supabase');
    }

    const page = data || [];
    rows.push(...page);
    if (page.length < SUPABASE_PAGE_SIZE) break;
    from += SUPABASE_PAGE_SIZE;
  }
  return rows;
}

async function supabaseReplaceAll(table, rows, pkField) {
  const client = getSupabaseAdmin();
  if (!client) return;
  if (!rows.length) return;
  // Use upsert instead of delete-all + insert to prevent data loss from race conditions
  const { error } = await client.from(table).upsert(rows, { onConflict: pkField });
  if (error) {
    log('error', 'Supabase upsert failed', { table, error: error.message });
    throw supabaseErrorToHttpError('upsert', table, error, 'Gagal menyimpan data Supabase');
  }
}

async function supabaseInsert(table, row) {
  const client = getSupabaseAdmin();
  if (!client) return;
  const { error } = await client.from(table).insert(row);
  if (error) {
    log('error', 'Supabase insert failed', { table, error: error.message });
    throw supabaseErrorToHttpError('insert', table, error, 'Gagal menambah data Supabase');
  }
}

async function supabaseTrimByIdentity(table, orderColumn, limit) {
  const client = getSupabaseAdmin();
  if (!client) return;
  const { data, error } = await client
    .from(table)
    .select('id')
    .order(orderColumn, { ascending: false })
    .range(limit, limit + 1000);
  if (error || !data || !data.length) return;
  const ids = data.map((row) => row.id);
  await client.from(table).delete().in('id', ids);
}

async function supabaseTrimAudit(limit) {
  await supabaseTrimByIdentity(SUPABASE_TABLE_AUDIT, 'timestamp', limit);
}

async function supabaseTrimPartnerAccessLogs(limit) {
  await supabaseTrimByIdentity(SUPABASE_TABLE_PARTNER_ACCESS_LOGS, 'timestamp', limit);
}

async function loadJson(file, fallback) {
  return (await supabaseGet(getStorageKey(file))) ?? fallback;
}

async function saveJson(file, data) {
  await supabaseSet(getStorageKey(file),data);
}

async function readAlias(address) {
  const {data,error} = await getSupabaseAdmin().from(SUPABASE_TABLE_ALIASES).select('active,filter_config').eq('address',address).maybeSingle();
  if (error) throw new HttpError(503,'Alias tidak tersedia');
  return data && {active:data.active,filterConfig:data.filter_config};
}

async function loadAliases() {
  if (USE_SUPABASE_STORAGE) {
    const data = await supabaseSelectAll(SUPABASE_TABLE_ALIASES, 'created_at');
    if (!data) return [];
    const filterMap = await loadAliasFilterMap();
    return data.map((row) => ({
      address: row.address,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at,
      hits: row.hits || 0,
      active: row.active,
      pinHash: row.pin_hash || null,
      filterConfig: normalizeAliasFilterConfig(
        hasAliasFilter(normalizeAliasFilterConfig(row.filter_config || {}))
          ? row.filter_config
          : filterMap?.[String(row.address || '').toLowerCase()] || filterMap?.[row.address] || {}
      )
    }));
  }
  const data = await loadJson(ALIASES_PATH, []);
  return data.map((item) => ({
    ...item,
    filterConfig: normalizeAliasFilterConfig(item?.filterConfig || {})
  }));
}

async function saveAliases(list) {
  if (USE_SUPABASE_STORAGE) {
    const client = getSupabaseAdmin();
    if (!client) return;
    const rows = list.map((item) => ({
      address: item.address,
      created_at: item.createdAt || null,
      last_used_at: item.lastUsedAt || null,
      hits: item.hits || 0,
      active: typeof item.active === 'boolean' ? item.active : true
    }));
    if (rows.length) {
      const { error } = await client
        .from(SUPABASE_TABLE_ALIASES)
        .upsert(rows, { onConflict: 'address' });
      if (error) {
        log('error', 'Supabase aliases upsert failed', { error: error.message });
      }
    }

    // Only upsert filter keys here; do not delete to prevent accidental filter loss
    const filterMap = await loadAliasFilterMap();
    list.forEach((item) => {
      const key = String(item.address || '').toLowerCase();
      const normalized = normalizeAliasFilterConfig(item?.filterConfig || {});
      if (hasAliasFilter(normalized)) filterMap[key] = normalized;
    });
    await saveAliasFilterMap(filterMap);
    return;
  }
  const normalizedList = list.map((item) => ({
    ...item,
    filterConfig: normalizeAliasFilterConfig(item?.filterConfig || {})
  }));
  await saveJson(ALIASES_PATH, normalizedList);
}

async function loadAliasFilterMap() {
  const raw = await loadJson(ALIAS_FILTERS_PATH, {});
  if (!raw || typeof raw !== 'object') return {};
  const normalized = {};
  Object.entries(raw).forEach(([key, value]) => {
    normalized[String(key || '').toLowerCase()] = normalizeAliasFilterConfig(value || {});
  });
  return normalized;
}

async function saveAliasFilterMap(map) {
  const safe = map && typeof map === 'object' ? map : {};
  await saveJson(ALIAS_FILTERS_PATH, safe);
}

async function setAliasFilterConfig(address, filterConfig, { clearIfEmpty = false } = {}) {
  const key = String(address || '').toLowerCase();
  if (!key) return;
  const normalized = normalizeAliasFilterConfig(filterConfig || {});
  const client = getSupabaseAdmin();
  if (client) {
    const { error } = await client
      .from(SUPABASE_TABLE_ALIASES)
      .update({ filter_config: normalized })
      .eq('address', key);
    if (!error) {
      const map = await loadAliasFilterMap();
      if (hasAliasFilter(normalized)) map[key] = normalized;
      else if (clearIfEmpty) delete map[key];
      await saveAliasFilterMap(map);
      return;
    }
    if (!isMissingRelationError(error)) {
      throw supabaseErrorToHttpError('update', SUPABASE_TABLE_ALIASES, error, 'Gagal menyimpan filter alias');
    }
    log('warn', 'Alias filter column is unavailable, using legacy storage', { error: error.message, address: key });
  }

  const map = await loadAliasFilterMap();
  if (hasAliasFilter(normalized)) {
    map[key] = normalized;
  } else if (clearIfEmpty) {
    delete map[key];
  }
  await saveAliasFilterMap(map);
}

async function loadDomains() {
  const rows = await supabaseSelectAll(SUPABASE_TABLE_DOMAINS, 'created_at');
  return rows.map(row => ({ name:row.name, active:row.active, createdAt:row.created_at }));
}

async function loadLogs() {
  if (USE_SUPABASE_STORAGE) {
    const data = await supabaseSelectAll(SUPABASE_TABLE_LOGS, 'last_seen_at');
    if (!data) return [];
    return data.map((row) => ({
      id: row.id,
      alias: row.alias,
      from: row.from ?? row.from_email ?? '',
      subject: row.subject,
      date: row.date,
      snippet: row.snippet,
      lastSeenAt: row.last_seen_at
    }));
  }
  return loadJson(LOGS_PATH, []);
}

async function saveLogs(list) {
  if (USE_SUPABASE_STORAGE) {
    const rows = list.map((item) => ({
      id: item.id,
      alias: item.alias || null,
      from_email: item.from || null,
      subject: item.subject || '',
      date: item.date || '',
      snippet: item.snippet || '',
      last_seen_at: item.lastSeenAt || null
    }));
    await supabaseReplaceAll(SUPABASE_TABLE_LOGS, rows, 'id');
    return;
  }
  await saveJson(LOGS_PATH, list);
}

// ========== VALIDATION ==========
const emailSchema = z
  .string()
  .email()
  .max(254)
  .refine((email) => {
    const [local, domain] = email.split('@');
    return local && local.length <= 64 && domain && domain.length <= 190;
  });

const domainSchema = z
  .string()
  .regex(/^[a-zA-Z0-9.-]+\.[A-Za-z]{2,}$/)
  .max(190);

function isValidEmail(address) {
  if (!address || typeof address !== 'string') return false;
  const trimmed = address.trim().toLowerCase();
  return emailSchema.safeParse(trimmed).success;
}

const PARTNER_ALLOWED_SCOPES = new Set(['alias:create', 'messages:read', 'otp:read']);
const PARTNER_DEFAULT_SCOPES = ['alias:create', 'messages:read', 'otp:read'];
const PARTNER_ACCESS_LOG_LIMIT = 10000;
const PARTNER_RATE_WINDOW_MS = 60 * 1000;
const partnerRateLimitMap = new Map();

function normalizeStringList(raw, { lowercase = true, max = 50 } = {}) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  raw.forEach((entry) => {
    const text = String(entry || '').trim();
    if (!text) return;
    const value = lowercase ? text.toLowerCase() : text;
    if (seen.has(value)) return;
    seen.add(value);
    out.push(value);
  });
  return out.slice(0, max);
}

function normalizePartnerScopes(raw) {
  const source = normalizeStringList(raw, { lowercase: true, max: 10 });
  const valid = source.filter((scope) => PARTNER_ALLOWED_SCOPES.has(scope));
  return valid.length ? valid : [...PARTNER_DEFAULT_SCOPES];
}

function normalizePartnerDomainList(raw) {
  const source = normalizeStringList(raw, { lowercase: true, max: 20 });
  return source.filter((domain) => domainSchema.safeParse(domain).success);
}

function normalizePartnerIpList(raw) {
  const source = normalizeStringList(raw, { lowercase: false, max: 50 });
  return source.filter((ip) => ip.length <= 64);
}

function normalizePartnerApiKeyRecord(raw = {}) {
  return {
    id: String(raw.id || '').trim(),
    name: String(raw.name || '').trim() || 'Partner Key',
    keyPrefix: String(raw.keyPrefix || '').trim(),
    keyHash: String(raw.keyHash || '').trim(),
    scopes: normalizePartnerScopes(raw.scopes),
    rateLimitPerMin: Math.min(
      Math.max(parseInt(raw.rateLimitPerMin || PARTNER_DEFAULT_RATE_LIMIT, 10) || PARTNER_DEFAULT_RATE_LIMIT, 1),
      2000
    ),
    allowedIps: normalizePartnerIpList(raw.allowedIps),
    allowedDomains: normalizePartnerDomainList(raw.allowedDomains),
    expiresAt: raw.expiresAt || null,
    revokedAt: raw.revokedAt || null,
    createdAt: raw.createdAt || null,
    updatedAt: raw.updatedAt || null,
    lastUsedAt: raw.lastUsedAt || null
  };
}

function normalizePartnerAliasRecord(raw = {}) {
  return {
    alias: String(raw.alias || '').trim().toLowerCase(),
    keyId: String(raw.keyId || '').trim(),
    externalRef: String(raw.externalRef || '').trim() || null,
    createdAt: raw.createdAt || null,
    expiresAt: raw.expiresAt || null,
    lastAccessedAt: raw.lastAccessedAt || null
  };
}

function hashPartnerApiKey(rawKey) {
  return crypto
    .createHash('sha256')
    .update(`${PARTNER_KEY_PEPPER}:${String(rawKey || '')}`)
    .digest('hex');
}

function hashAliasPin(pin) {
  if (!pin) return null;
  return crypto.createHash('sha256').update(String(pin).trim()).digest('hex');
}

function verifyAliasPin(pin, hash) {
  if (!hash) return true; // No PIN set = always pass
  if (!pin) return false; // PIN required but not provided
  const inputHash = hashAliasPin(pin);
  return constantTimeEqualHex(inputHash, hash);
}

function constantTimeEqualHex(hexA, hexB) {
  if (typeof hexA !== 'string' || typeof hexB !== 'string') return false;
  if (hexA.length !== hexB.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(hexA, 'hex'), Buffer.from(hexB, 'hex'));
  } catch {
    return false;
  }
}

function generatePartnerApiKeyRaw() {
  return `tpk_${crypto.randomBytes(24).toString('hex')}`;
}

function getClientIp(request) {
  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) {
    const first = forwardedFor.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get('x-real-ip');
  if (realIp) return realIp.trim();
  return '';
}

async function loadApiKeys() {
  if (USE_SUPABASE_STORAGE) {
    const data = await supabaseSelectAll(SUPABASE_TABLE_API_KEYS, 'created_at');
    if (!data) return [];
    return data.map((row) =>
      normalizePartnerApiKeyRecord({
        id: row.id,
        name: row.name,
        keyPrefix: row.key_prefix,
        keyHash: row.key_hash,
        scopes: row.scopes,
        rateLimitPerMin: row.rate_limit_per_min,
        allowedIps: row.allowed_ips,
        allowedDomains: row.allowed_domains,
        expiresAt: row.expires_at,
        revokedAt: row.revoked_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        lastUsedAt: row.last_used_at
      })
    );
  }
  const list = await loadJson(API_KEYS_PATH, []);
  return list.map((item) => normalizePartnerApiKeyRecord(item));
}

async function saveApiKeys(list) {
  const normalized = list.map((item) => normalizePartnerApiKeyRecord(item));
  if (USE_SUPABASE_STORAGE) {
    const rows = normalized.map((item) => ({
      id: item.id,
      name: item.name,
      key_prefix: item.keyPrefix,
      key_hash: item.keyHash,
      scopes: item.scopes,
      rate_limit_per_min: item.rateLimitPerMin,
      allowed_ips: item.allowedIps,
      allowed_domains: item.allowedDomains,
      expires_at: item.expiresAt,
      revoked_at: item.revokedAt,
      created_at: item.createdAt,
      updated_at: item.updatedAt,
      last_used_at: item.lastUsedAt
    }));
    await supabaseReplaceAll(SUPABASE_TABLE_API_KEYS, rows, 'id');
    return;
  }
  await saveJson(API_KEYS_PATH, normalized);
}

async function loadPartnerAliases() {
  if (USE_SUPABASE_STORAGE) {
    const data = await supabaseSelectAll(SUPABASE_TABLE_PARTNER_ALIASES, 'created_at');
    if (!data) return [];
    return data.map((row) =>
      normalizePartnerAliasRecord({
        alias: row.alias,
        keyId: row.key_id,
        externalRef: row.external_ref,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        lastAccessedAt: row.last_accessed_at
      })
    );
  }
  const list = await loadJson(PARTNER_ALIASES_PATH, []);
  return list.map((item) => normalizePartnerAliasRecord(item));
}


async function appendPartnerAccessLog(entry = {}) {
  const payload = {
    timestamp: entry.timestamp || new Date().toISOString(),
    keyId: entry.keyId || null,
    alias: entry.alias || null,
    route: String(entry.route || 'unknown'),
    status: parseInt(entry.status || 0, 10) || 0,
    ip: entry.ip || null,
    meta: entry.meta || {}
  };

  if (USE_SUPABASE_STORAGE) {
    await supabaseInsert(SUPABASE_TABLE_PARTNER_ACCESS_LOGS, {
      timestamp: payload.timestamp,
      key_id: payload.keyId,
      alias: payload.alias,
      route: payload.route,
      status: payload.status,
      ip: payload.ip,
      meta: payload.meta
    });
    await supabaseTrimPartnerAccessLogs(PARTNER_ACCESS_LOG_LIMIT);
    return;
  }

  const logs = await loadJson(PARTNER_ACCESS_LOGS_PATH, []);
  logs.push(payload);
  if (logs.length > PARTNER_ACCESS_LOG_LIMIT) {
    logs.splice(0, logs.length - PARTNER_ACCESS_LOG_LIMIT);
  }
  await saveJson(PARTNER_ACCESS_LOGS_PATH, logs);
}

function hasPartnerScope(key, requiredScope) {
  if (!requiredScope) return true;
  const scopes = Array.isArray(key?.scopes) ? key.scopes : [];
  return scopes.includes(requiredScope);
}

function isKeyExpired(expiresAt) {
  if (!expiresAt) return false;
  const ts = new Date(expiresAt).getTime();
  return Number.isFinite(ts) && ts <= Date.now();
}

function isKeyActive(key) {
  if (!key || !key.id || !key.keyHash) return false;
  if (key.revokedAt) return false;
  if (isKeyExpired(key.expiresAt)) return false;
  return true;
}

function enforcePartnerRateLimit(keyId, perMinute) {
  const limit = Math.min(Math.max(parseInt(perMinute || PARTNER_DEFAULT_RATE_LIMIT, 10) || PARTNER_DEFAULT_RATE_LIMIT, 1), 5000);
  const now = Date.now();
  keyId = `${currentSite().id}:${keyId}`;
  const current = partnerRateLimitMap.get(keyId);
  if (!current || now >= current.windowEndsAt) {
    partnerRateLimitMap.set(keyId, {
      count: 1,
      limit,
      windowEndsAt: now + PARTNER_RATE_WINDOW_MS
    });
    return;
  }

  if (current.count >= current.limit) {
    throw new HttpError(429, 'Rate limit exceeded for API key');
  }
  current.count += 1;
}

async function findPartnerKeyByRawValue(rawKey) {
  const hash = hashPartnerApiKey(rawKey);
  const keys = await loadApiKeys();
  return keys.find((item) => constantTimeEqualHex(item.keyHash, hash)) || null;
}

async function touchPartnerKeyUsage(keyId) {
  const now = new Date().toISOString();
  if (USE_SUPABASE_STORAGE) {
    const client = getSupabaseAdmin();
    if (!client) return;
    await client
      .from(SUPABASE_TABLE_API_KEYS)
      .update({ last_used_at: now, updated_at: now })
      .eq('id', keyId);
    return;
  }

  const keys = await loadApiKeys();
  const target = keys.find((item) => item.id === keyId);
  if (!target) return;
  target.lastUsedAt = now;
  target.updatedAt = now;
  await saveApiKeys(keys);
}

function sanitizeApiKeyForAdmin(key) {
  return {
    id: key.id,
    name: key.name,
    keyPrefix: key.keyPrefix,
    scopes: key.scopes,
    rateLimitPerMin: key.rateLimitPerMin,
    allowedIps: key.allowedIps,
    allowedDomains: key.allowedDomains,
    expiresAt: key.expiresAt,
    revokedAt: key.revokedAt,
    createdAt: key.createdAt,
    updatedAt: key.updatedAt,
    lastUsedAt: key.lastUsedAt,
    active: isKeyActive(key)
  };
}

async function requirePartnerKey(request, requiredScope = '') {
  if (!currentSite().subscriptions.plans.partner_api) throw new HttpError(403,'Paket tidak mendukung API');
  if (!PARTNER_API_ENABLED) {
    throw new HttpError(503, 'Partner API is disabled');
  }

  const rawKey = String(request.headers.get('x-api-key') || '').trim();
  if (!rawKey) {
    throw new HttpError(401, 'Missing API key');
  }

  const key = await findPartnerKeyByRawValue(rawKey);
  if (!key || !isKeyActive(key)) {
    throw new HttpError(401, 'Invalid API key');
  }

  if (!hasPartnerScope(key, requiredScope)) {
    throw new HttpError(403, 'API key does not have required scope');
  }

  const ip = getClientIp(request);
  if (key.allowedIps.length > 0) {
    if (!ip || !key.allowedIps.includes(ip)) {
      throw new HttpError(403, 'IP not allowed for this API key');
    }
  }

  enforcePartnerRateLimit(key.id, key.rateLimitPerMin);
  await touchPartnerKeyUsage(key.id);
  return { key, ip };
}

async function assertPartnerAliasOwnership(alias, keyId) {
  const normalizedAlias = String(alias || '').trim().toLowerCase();
  if (!isValidEmail(normalizedAlias)) {
    throw new HttpError(400, 'Invalid alias address');
  }

  const bindings = await loadPartnerAliases();
  const binding = bindings.find((row) => row.alias === normalizedAlias);
  if (!binding || binding.keyId !== keyId) {
    throw new HttpError(403, 'Alias does not belong to this API key');
  }
  if (binding.expiresAt && new Date(binding.expiresAt).getTime() <= Date.now()) {
    throw new HttpError(410, 'Alias has expired');
  }
  return binding;
}

async function touchPartnerAlias(alias,keyId) {
  await getSupabaseAdmin().from(SUPABASE_TABLE_PARTNER_ALIASES).update({last_accessed_at:new Date().toISOString()}).eq('alias',alias).eq('key_id',keyId);
}

const otpKeywordRe = /(otp|passcode|pass code|verification|verify|one[\s-]*time|2fa|mfa|auth|authentication|security code|login code|reset code|activation code|kode|kode verifikasi|kode otp|pin|token)/i;

function normalizeOtpCandidate(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  return text.replace(/[^a-zA-Z0-9]/g, '');
}

function formatOtpCandidate(raw) {
  return String(raw || '')
    .trim()
    .replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '')
    .replace(/\s+/g, '-')
    .toUpperCase();
}

function scoreOtpCandidate({ code, idx, raw, input, seedScore = 0 }) {
  let score = seedScore;
  const len = code.length;
  const isNumeric = /^\d+$/.test(code);
  const hasLetter = /[a-zA-Z]/.test(code);
  const hasDigit = /\d/.test(code);
  const digitCount = (code.match(/\d/g) || []).length;

  if (!hasDigit) return -999;

  if (len === 6) score += 7;
  else if (len === 5 || len === 7) score += 5;
  else if (len === 4 || len === 8) score += 3;
  else score += 1;

  if (isNumeric) score += 2;
  if (hasLetter && hasDigit) score += 3;
  if (/^[A-Za-z0-9]{2,8}(?:-[A-Za-z0-9]{2,8}){1,2}$/.test(raw)) score += 6;
  if (/^\d{2,4}(?:[\s-]\d{2,4}){1,3}$/.test(raw)) score += 5;
  if (hasLetter && hasDigit && digitCount === 1 && len >= 8) score -= 8;
  if (hasLetter && !/[A-Z]/.test(raw)) score -= 2;
  if (/^(?:19|20)\d{2}$/.test(code)) score -= 6;
  if (/^(\d)\1{4,}$/.test(code)) score -= 4;
  if (/^\d{9,}$/.test(code)) score -= 5;

  const near = input.slice(Math.max(0, idx - 80), Math.min(input.length, idx + raw.length + 80));
  if (otpKeywordRe.test(near)) score += 10;
  if (/(do not share|jangan bagikan|expires?|expired|berlaku|valid|minutes?|menit)/i.test(near)) score += 2;
  if (/(invoice|order|amount|harga|total|rp\b|idr\b|usd\b)/i.test(near) && !otpKeywordRe.test(near)) score -= 3;

  return score;
}

function pickOtpFromText(text) {
  const input = String(text || '');
  if (!input) return null;

  const candidates = [];
  const seen = new Set();

  function pushCandidate(raw, idx, seedScore = 0) {
    const code = normalizeOtpCandidate(raw);
    const output = formatOtpCandidate(raw);
    if (!code || code.length < 4 || code.length > 12) return;
    if (!/\d/.test(code)) return;
    if ((String(raw).match(/[\s-]/g) || []).length > 3) return;

    const key = `${code}:${idx}`;
    if (seen.has(key)) return;
    seen.add(key);

    const score = scoreOtpCandidate({ code, idx, raw: String(raw || ''), input, seedScore });
    if (score <= 0) return;
    candidates.push({ output, score, idx });
  }

  const contextualRe = /\b(?:otp|passcode|verification(?:\s*code)?|security\s*code|one[\s-]*time(?:\s*(?:password|pin|code))?|kode(?:\s*(?:otp|verifikasi|login))?|pin|token|2fa|mfa|auth(?:entication)?\s*code|confirmation\s*code)\b[^\r\nA-Za-z0-9]{0,20}([A-Za-z0-9]{2,8}(?:[\s-][A-Za-z0-9]{2,8}){0,2})/gi;
  const numericRe = /\b\d{4,8}\b/g;
  const groupedNumericRe = /\b\d{2,4}(?:[\s-]\d{2,4}){1,3}\b/g;
  const groupedAlphaNumRe = /\b[A-Za-z0-9]{2,8}(?:-[A-Za-z0-9]{2,8}){1,2}\b/g;

  let m;
  while ((m = contextualRe.exec(input)) !== null) pushCandidate(m[1], m.index, 9);
  while ((m = groupedNumericRe.exec(input)) !== null) pushCandidate(m[0], m.index, 6);
  while ((m = groupedAlphaNumRe.exec(input)) !== null) pushCandidate(m[0], m.index, 7);
  while ((m = numericRe.exec(input)) !== null) pushCandidate(m[0], m.index, 4);

  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return candidates[0].output;
}

function stripHtmlTags(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeFilterTerms(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const values = [];
  raw.forEach((entry) => {
    const text = String(entry || '').trim().toLowerCase();
    if (!text || seen.has(text)) return;
    seen.add(text);
    values.push(text);
  });
  return values.slice(0, 20);
}

function normalizeAliasFilterConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const normalized = {
    subjectExact: normalizeFilterTerms(source.subjectExact),
    subjectIncludes: normalizeFilterTerms(source.subjectIncludes),
    subjectExcludes: normalizeFilterTerms(source.subjectExcludes),
    senderIncludes: normalizeFilterTerms(source.senderIncludes),
    keywordIncludes: normalizeFilterTerms(source.keywordIncludes),
    customRegex: String(source.customRegex || '').trim()
  };

  if (normalized.customRegex) {
    try {
      // eslint-disable-next-line no-new
      new RegExp(normalized.customRegex, 'i');
    } catch {
      normalized.customRegex = '';
    }
  }

  return normalized;
}

function hasAliasFilter(config = {}) {
  return Boolean(
    (config.subjectExact && config.subjectExact.length) ||
    (config.subjectIncludes && config.subjectIncludes.length) ||
      (config.subjectExcludes && config.subjectExcludes.length) ||
      (config.senderIncludes && config.senderIncludes.length) ||
      (config.keywordIncludes && config.keywordIncludes.length) ||
      config.customRegex
  );
}

function applyAliasMessageFilter(messages, filterConfig = {}) {
  const normalized = normalizeAliasFilterConfig(filterConfig);
  if (!hasAliasFilter(normalized)) return messages;

  let regex = null;
  if (normalized.customRegex) {
    try {
      regex = new RegExp(normalized.customRegex, 'i');
    } catch {
      regex = null;
    }
  }

  return messages.filter((msg) => {
    const subject = String(msg?.subject || '').toLowerCase();
    const from = String(msg?.from || '').toLowerCase();
    const snippet = String(msg?.snippet || '').toLowerCase();
    const to = String(msg?.to || '').toLowerCase();
    const haystack = `${subject}\n${from}\n${snippet}\n${to}`;

    if (normalized.subjectExact.length > 0) {
      const ok = normalized.subjectExact.some((term) => subject === term);
      if (!ok) return false;
    }

    if (normalized.subjectIncludes.length > 0) {
      const ok = normalized.subjectIncludes.some((term) => subject.includes(term));
      if (!ok) return false;
    }

    if (normalized.subjectExcludes.length > 0) {
      const blocked = normalized.subjectExcludes.some((term) => subject.includes(term));
      if (blocked) return false;
    }

    if (normalized.senderIncludes.length > 0) {
      const ok = normalized.senderIncludes.some((term) => from.includes(term));
      if (!ok) return false;
    }

    if (normalized.keywordIncludes.length > 0) {
      const ok = normalized.keywordIncludes.some((term) => haystack.includes(term));
      if (!ok) return false;
    }

    if (regex && !regex.test(`${msg?.subject || ''}\n${msg?.from || ''}\n${msg?.snippet || ''}\n${msg?.to || ''}`)) {
      return false;
    }

    return true;
  });
}

async function isAllowedDomain(domain) {
  const normalized = String(domain || '').trim().toLowerCase();
  const domains = await loadDomains();
  return domains.find((d) => d.name === normalized && d.active !== false);
}

async function auditLog(action, reqMeta = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    action,
    ...reqMeta
  };
  if (USE_SUPABASE_STORAGE) {
    const { ip, userAgent, ...meta } = reqMeta || {};
    await supabaseInsert(SUPABASE_TABLE_AUDIT, {
      timestamp: entry.timestamp,
      action,
      ip: ip || null,
      user_agent: userAgent || null,
      meta
    });
    await supabaseTrimAudit(1000);
    log('info', 'Audit log', entry);
    return;
  }
  log('info', 'Audit log', entry);
}

// ========== CACHE ==========
function invalidateMessageCache() {}
const sseSubscribers = new Map();

function subscribeNewMail(listener) {
  sseSubscribers.set(listener,currentSite().id);
}

function unsubscribeNewMail(listener) {
  sseSubscribers.delete(listener);
}

function notifyNewMail(payload = {}) {
  for (const [listener,siteId] of sseSubscribers) {
    if (siteId !== currentSite().id) continue;
    try { listener(payload); } catch {}
  }
}

// ========== OAUTH STATE ==========
function normalizeHeaderMap(headers = {}) {
  const result = {};
  if (headers && typeof headers.forEach === 'function') {
    headers.forEach((value, key) => {
      result[String(key).toLowerCase()] = String(value || '');
    });
    return result;
  }

  for (const [key, value] of Object.entries(headers || {})) {
    result[String(key).toLowerCase()] = Array.isArray(value)
      ? value.join(', ')
      : String(value || '');
  }
  return result;
}

function extractEmailAddress(value = '') {
  const raw = String(value || '').trim();
  const match = raw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return match ? match[0].toLowerCase() : raw.toLowerCase();
}

function buildSnippet(...parts) {
  return parts
    .map((part) => stripHtmlTags(String(part || '')))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
}

function normalizeStoredMessage(row) {
  if (!row) return null;
  return {
    id: row.id,
    alias: row.alias,
    from: row.from_email || '',
    to: row.to_email || row.alias || '',
    subject: row.subject || '',
    date: row.date || row.created_at || '',
    snippet: row.snippet || '',
    bodyText: row.body_text || '',
    bodyHtml: row.body_html || '',
    headers: row.headers || {},
    source: row.source || 'cloudflare_email_worker',
    createdAt: row.created_at || row.date || ''
  };
}

function isMissingRelationError(error) {
  const message = String(error?.message || '').toLowerCase();
  return error?.code === '42P01' || message.includes('does not exist') || message.includes('schema cache');
}

async function listStoredMessages(alias, limit = MAX_MESSAGES) {
  if (!USE_SUPABASE_STORAGE) return null;
  const client = getSupabaseAdmin();
  if (!client) return null;

  let query = client
    .from(SUPABASE_TABLE_MESSAGES)
    .select('id,alias,from_email,to_email,subject,date,snippet,body_text,body_html,headers,source,created_at')
    .order('created_at', { ascending: false })
    .limit(Math.min(limit, MAX_MESSAGES));
  if (alias) query = query.eq('alias', alias);

  const { data, error } = await query;
  if (error) {
    if (isMissingRelationError(error)) {
      log('warn', 'Stored messages table is unavailable, falling back to Gmail', { error: error.message });
      return null;
    }
    throw supabaseErrorToHttpError('select', SUPABASE_TABLE_MESSAGES, error, 'Gagal membaca pesan tersimpan');
  }
  return (data || []).map(normalizeStoredMessage);
}

async function getStoredMessageDetail(id) {
  if (!USE_SUPABASE_STORAGE) return null;
  const client = getSupabaseAdmin();
  if (!client) return null;

  const { data, error } = await client
    .from(SUPABASE_TABLE_MESSAGES)
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) {
    if (isMissingRelationError(error)) return null;
    throw supabaseErrorToHttpError('select', SUPABASE_TABLE_MESSAGES, error, 'Gagal membaca detail pesan tersimpan');
  }
  return normalizeStoredMessage(data);
}

async function saveInboundMessage(row) {
  if (!USE_SUPABASE_STORAGE) {
    throw new HttpError(500, 'Supabase storage is required for Cloudflare Email webhook', {
      code: 'SUPABASE_REQUIRED'
    });
  }
  const client = getSupabaseAdmin();
  if (!client) throw new HttpError(500, 'Supabase admin client not configured');

  const { error } = await client
    .from(SUPABASE_TABLE_MESSAGES)
    .upsert(row, { onConflict: 'id', ignoreDuplicates:true });
  if (error) {
    throw supabaseErrorToHttpError('upsert', SUPABASE_TABLE_MESSAGES, error, 'Gagal menyimpan email masuk');
  }
}

async function ensureInboundAliasExists(alias) {
  const now = new Date().toISOString();
  const client = getSupabaseAdmin();
  if (!client) throw new HttpError(500, 'Supabase admin client not configured');

  const { data: existing, error: existingError } = await client
    .from(SUPABASE_TABLE_ALIASES)
    .select('address')
    .eq('address', alias)
    .maybeSingle();
  if (existingError) {
    throw supabaseErrorToHttpError('select', SUPABASE_TABLE_ALIASES, existingError, 'Gagal memeriksa alias inbound');
  }
  if (existing) return;

  const { error } = await client.from(SUPABASE_TABLE_ALIASES).insert({
    address: alias,
    created_at: now,
    last_used_at: null,
    hits: 0,
    active: true,
    pin_hash: null
  });
  if (error && error.code !== '23505') {
    throw supabaseErrorToHttpError('insert', SUPABASE_TABLE_ALIASES, error, 'Gagal membuat alias inbound');
  }
}

async function touchLogs(msgs,alias) {
  const now = new Date().toISOString();
  await saveLogs(msgs.map(m => ({...m,alias,lastSeenAt:now})));
}

async function ingestCloudflareEmail(request) {
  const expectedSecret = process.env.CLOUDFLARE_EMAIL_WEBHOOK_SECRET || '';
  if (!expectedSecret) {
    throw new HttpError(500, 'Cloudflare Email webhook secret is not configured', {
      code: 'WEBHOOK_SECRET_NOT_CONFIGURED'
    });
  }

  const providedSecret = request.headers.get('x-webhook-secret') || '';
  const providedBuffer = Buffer.from(providedSecret);
  const expectedBuffer = Buffer.from(expectedSecret);
  if (providedBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(providedBuffer, expectedBuffer)) {
    throw new HttpError(401, 'Invalid webhook secret', { code: 'INVALID_WEBHOOK_SECRET' });
  }

  const body = await request.json().catch(() => null);
  const raw = body?.rawBase64
    ? Buffer.from(String(body.rawBase64), 'base64').toString('utf8')
    : String(body?.raw || '');
  if (!raw) throw new HttpError(400, 'raw email is required');

  if (Buffer.byteLength(raw)>7500000) throw new HttpError(413,'Email terlalu besar');
  const parsed = await simpleParser(body.rawBase64 ? Buffer.from(body.rawBase64,'base64') : raw);
  const headers = {
    ...normalizeHeaderMap(body?.headers || {}),
    ...normalizeHeaderMap(parsed.headers)
  };
  const toEmail = extractEmailAddress(body?.to);
  const alias = String(body?.to || '').trim().toLowerCase();
  if (!isValidEmail(alias)) throw new HttpError(400, 'Invalid recipient alias');
  return inbound(alias, () => storeMail(alias, parsed, body, raw, headers, toEmail));
}

async function storeMail(alias, parsed, body, raw, headers, toEmail) {
  const domain = alias.split('@')[1];
  if (!(await isAllowedDomain(domain))) throw new HttpError(400, 'Domain not allowed');

  const messageId = String(parsed.messageId || headers['message-id'] || '').trim();
  const hash = crypto.createHash('sha256')
    .update(`${currentSite().id}\n${alias}\n${messageId || raw}`)
    .digest('hex');
  const id = `cf_${hash}`;
  const subject = parsed.subject || headers.subject || '';
  const fromEmail = parsed.from?.text || body?.from || headers.from || '';
  const bodyText = parsed.text || '';
  const bodyHtml = typeof parsed.html === 'string' ? parsed.html : '';
  const receivedAt = parsed.date ? parsed.date.toISOString() : new Date().toISOString();
  const snippet = buildSnippet(subject, bodyText, bodyHtml);

  await ensureInboundAliasExists(alias);

  const row = {
    id,
    alias,
    from_email: fromEmail,
    to_email: toEmail || alias,
    subject,
    date: receivedAt,
    snippet,
    body_text: bodyText,
    body_html: bodyHtml,
    raw:null,
    headers,
    source: 'cloudflare_email_worker',
    created_at: new Date().toISOString()
  };


  const configuredAlias = await readAlias(alias);
  if (!configuredAlias?.active) throw new HttpError(403,'Alias tidak aktif');
  const filterConfig = normalizeAliasFilterConfig(configuredAlias?.filterConfig || {});
  if (hasAliasFilter(filterConfig) && !applyAliasMessageFilter([normalizeStoredMessage(row)], filterConfig).length) {
    log('info', 'Inbound email ignored by alias filter', { alias, id, from: fromEmail, subject });
    return { ok: true, ignored: true, reason: 'alias_filter', id, alias };
  }

  await saveInboundMessage(row);
  await touchLogs([normalizeStoredMessage(row)], alias);
  invalidateMessageCache();
  const db = getSupabaseAdmin();
  const [recipient,binding] = await Promise.all([
    result(db.from(SUPABASE_TABLE_ALIASES).select('pin_hash').eq('address',alias).single()),
    result(db.from(SUPABASE_TABLE_PARTNER_ALIASES).select('alias').eq('alias',alias).maybeSingle())
  ]);
  if (!recipient.pin_hash && !binding) notifyNewMail({ alias, id, source: 'cloudflare_email_worker' });

  return { ok: true, id, alias, subject, from: fromEmail };
}

async function listMessages(alias, options = {}) {
  const { bypassFilter = false, pin = '' } = options || {};
  const trimmedAlias = (alias || '').trim().toLowerCase();
  if (!bypassFilter && !trimmedAlias) return {messages:[]};

  if (trimmedAlias) {
    if (!isValidEmail(trimmedAlias)) throw new HttpError(400, 'Invalid alias address');
    const domain = trimmedAlias.split('@')[1];
    if (!(await isAllowedDomain(domain))) throw new HttpError(400, 'Domain not allowed');
    const now = new Date().toISOString();
    if (USE_SUPABASE_STORAGE) {
      const sbClient = getSupabaseAdmin();
      if (sbClient) {
        // Check if alias is archived + PIN verification
        const { data: aliasRow, error: lookupError } = await sbClient
          .from(SUPABASE_TABLE_ALIASES)
          .select('active, hits, pin_hash')
          .eq('address', trimmedAlias)
          .maybeSingle();
        if (lookupError) throw new HttpError(503,'Gagal memeriksa PIN');
        if (aliasRow && aliasRow.active === false) throw new HttpError(403, 'Alias is archived');
        // PIN check (bypass for admin requests via bypassFilter)
        if (!bypassFilter && !aliasRow) return {messages:[]};
        // The binding is committed atomically with the alias. Check it after the alias exists.
        if (!bypassFilter) {
          const binding = await result(sbClient.from(SUPABASE_TABLE_PARTNER_ALIASES)
            .select('alias').eq('alias',trimmedAlias).maybeSingle());
          if (binding) throw new HttpError(403,'Alias khusus API');
        }
        if (aliasRow && aliasRow.pin_hash && !bypassFilter) {
          if (pin) await limit(`pin:${currentSite().id}:${trimmedAlias}`,30);
          if (!verifyAliasPin(pin, aliasRow.pin_hash)) {
            throw new HttpError(401, 'PIN required');
          }
        }
        if (aliasRow) {
          await sbClient.from(SUPABASE_TABLE_ALIASES)
            .update({ last_used_at: now, hits: (aliasRow.hits || 0) + 1 })
            .eq('address', trimmedAlias);
        }
      }
    } else {
      const aliases = await loadAliases();
      const found = aliases.find((a) => a.address === trimmedAlias);
      if (found) {
        if (found.active === false) throw new HttpError(403, 'Alias is archived');
        // PIN check (bypass for admin)
        if (found.pinHash && !bypassFilter) {
          if (!verifyAliasPin(pin, found.pinHash)) {
            throw new HttpError(401, 'PIN required');
          }
        }
        found.lastUsedAt = now;
        found.hits = (found.hits || 0) + 1;
        await saveAliases(aliases);
      }
    }
  }

  const storedMessages = !trimmedAlias && !bypassFilter
    ? []
    : await listStoredMessages(trimmedAlias || null, MAX_MESSAGES);
  if (storedMessages) {
    let messages = storedMessages;
    let appliedFilter = null;
    if (trimmedAlias) {
      const found = await readAlias(trimmedAlias);
      const filterConfig = normalizeAliasFilterConfig(found?.filterConfig || {});
      if (!bypassFilter && hasAliasFilter(filterConfig)) {
        messages = applyAliasMessageFilter(storedMessages, filterConfig);
        appliedFilter = {
          enabled: true,
          subjectExact: filterConfig.subjectExact,
          subjectIncludes: filterConfig.subjectIncludes,
          subjectExcludes: filterConfig.subjectExcludes,
          senderIncludes: filterConfig.senderIncludes,
          keywordIncludes: filterConfig.keywordIncludes,
          hasRegex: Boolean(filterConfig.customRegex)
        };
      }
    }
    return { messages, filter: appliedFilter, source: 'supabase' };
  }

  throw new HttpError(503, 'Inbox tidak tersedia');
}

async function getMessageDetail(id, access) {
  const message = await getStoredMessageDetail(id);
  if (!message) throw new HttpError(404,'Pesan tidak ditemukan');
  if (access) {
    if (message.alias !== access.alias) throw new HttpError(404,'Pesan tidak ditemukan');
    const inbox = await listMessages(access.alias,{pin:access.pin});
    if (!inbox.messages.some(item => item.id === id)) throw new HttpError(404,'Pesan tidak ditemukan');
  }
  return message;
}

async function registerAlias(address, options = {}) {
  const {
    bumpUsage = true,
    replaceFilter = false,
    filterConfig = null,
    activate = true,
    allowCreate = true,
    pin = undefined // undefined = don't change, null = remove, string = set
  } = options || {};
  const addr = (address || '').trim().toLowerCase();
  if (!isValidEmail(addr)) throw new HttpError(400, 'Invalid address');
  const domain = addr.split('@')[1];
  if (!(await isAllowedDomain(domain))) throw new HttpError(400, 'Domain not allowed');

  const now = new Date().toISOString();

  if (USE_SUPABASE_STORAGE) {
    const client = getSupabaseAdmin();
    if (!client) return { ok: true };

    // Check if alias exists
    const { data: existing, error: existingError } = await client
      .from(SUPABASE_TABLE_ALIASES)
      .select('address, hits, active')
      .eq('address', addr)
      .maybeSingle();
    if (existingError) {
      throw supabaseErrorToHttpError('select', SUPABASE_TABLE_ALIASES, existingError, 'Gagal memeriksa alias');
    }

    if (existing) {
      const updates = {};
      if (bumpUsage) {
        updates.last_used_at = now;
        updates.hits = (existing.hits || 0) + 1;
      }
      if (existing.active === false && pin === undefined) throw new HttpError(403,'Alias dinonaktifkan');
      if (activate && pin !== undefined) updates.active = true;
      if (pin !== undefined) {
        updates.pin_hash = pin ? hashAliasPin(pin) : null;
      }
      if (Object.keys(updates).length) {
        const { error: updateError } = await client.from(SUPABASE_TABLE_ALIASES).update(updates).eq('address', addr);
        if (updateError) {
          throw supabaseErrorToHttpError('update', SUPABASE_TABLE_ALIASES, updateError, 'Gagal memperbarui alias');
        }
      }
    } else {
      if (!allowCreate) throw new HttpError(403, 'Alias is not allowed by admin');
      const { error } = await client.from(SUPABASE_TABLE_ALIASES).insert({
        address: addr,
        created_at: now,
        last_used_at: bumpUsage ? now : null,
        hits: bumpUsage ? 1 : 0,
        active: true,
        pin_hash: pin ? hashAliasPin(pin) : null
      });
      if (error && error.code === '23505') {
        // Row already exists (race condition) — update PIN and other fields instead
        const updates = pin === undefined ? {} : { active: activate !== false };
        if (bumpUsage) { updates.last_used_at = now; updates.hits = 1; }
        if (pin !== undefined) { updates.pin_hash = pin ? hashAliasPin(pin) : null; }
        const { error: raceUpdateError } = await client.from(SUPABASE_TABLE_ALIASES).update(updates).eq('address', addr);
        if (raceUpdateError) {
          throw supabaseErrorToHttpError('update', SUPABASE_TABLE_ALIASES, raceUpdateError, 'Gagal memperbarui alias setelah konflik');
        }
      } else if (error) {
        log('error', 'Supabase alias insert failed', { error: error.message });
        throw supabaseErrorToHttpError('insert', SUPABASE_TABLE_ALIASES, error, 'Gagal membuat alias');
      }
    }

    if (replaceFilter) {
      const normalized = normalizeAliasFilterConfig(filterConfig || {});
      await setAliasFilterConfig(addr, normalized);
    }
    return { ok: true };
  }

  // File-based fallback
  const aliases = await loadAliases();
  const existing = aliases.find((a) => a.address === addr);
  if (existing) {
    if (bumpUsage) {
      existing.lastUsedAt = now;
      existing.hits = (existing.hits || 0) + 1;
    }
    if (activate) existing.active = true;
    if (pin !== undefined) {
      existing.pinHash = pin ? hashAliasPin(pin) : null;
    }
    if (replaceFilter) existing.filterConfig = normalizeAliasFilterConfig(filterConfig || {});
  } else {
    if (!allowCreate) throw new HttpError(403, 'Alias is not allowed by admin');
    aliases.push({
      address: addr,
      createdAt: now,
      lastUsedAt: bumpUsage ? now : null,
      hits: bumpUsage ? 1 : 0,
      active: activate !== false,
      pinHash: pin ? hashAliasPin(pin) : null,
      filterConfig: normalizeAliasFilterConfig(filterConfig || {})
    });
  }
  await saveAliases(aliases);
  return { ok: true };
}

function buildFutureExpiryFromMinutes(rawMinutes) {
  const parsed = parseInt(rawMinutes, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  const safeMinutes = Math.min(Math.max(parsed, 1), 7 * 24 * 60);
  return new Date(Date.now() + safeMinutes * 60 * 1000).toISOString();
}

function parseOptionalExpiry(value) {
  if (value == null || value === '') return null;
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) {
    throw new HttpError(400, 'Invalid expiresAt format');
  }
  if (dt.getTime() <= Date.now()) {
    throw new HttpError(400, 'expiresAt must be in the future');
  }
  return dt.toISOString();
}

function randomAliasLocalPart(length = 10) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function sanitizeLocalPart(raw) {
  const text = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/^[._-]+|[._-]+$/g, '');
  return text.slice(0, 48);
}

async function adminListApiKeys() {
  const keys = await loadApiKeys();
  keys.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  return {
    partnerApiEnabled: PARTNER_API_ENABLED,
    keys: keys.map((item) => sanitizeApiKeyForAdmin(item))
  };
}

async function adminCreateApiKey(input = {}) {
  const name = String(input?.name || '').trim();
  if (!name) throw new HttpError(400, 'name is required');

  const now = new Date().toISOString();
  const rawKey = generatePartnerApiKeyRaw();
  const keyId =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : crypto.randomBytes(16).toString('hex');
  const record = normalizePartnerApiKeyRecord({
    id: keyId,
    name: name.slice(0, 120),
    keyPrefix: rawKey.slice(0, 16),
    keyHash: hashPartnerApiKey(rawKey),
    scopes: normalizePartnerScopes(input?.scopes),
    rateLimitPerMin:
      Math.min(
        Math.max(parseInt(input?.rateLimitPerMin || PARTNER_DEFAULT_RATE_LIMIT, 10) || PARTNER_DEFAULT_RATE_LIMIT, 1),
        2000
      ),
    allowedIps: normalizePartnerIpList(input?.allowedIps),
    allowedDomains: normalizePartnerDomainList(input?.allowedDomains),
    expiresAt: parseOptionalExpiry(input?.expiresAt),
    revokedAt: null,
    createdAt: now,
    updatedAt: now,
    lastUsedAt: null
  });

  await saveApiKeys([record]);

  await auditLog('api_key_created', {
    keyId: record.id,
    name: record.name,
    scopes: record.scopes,
    rateLimitPerMin: record.rateLimitPerMin
  });

  return {
    apiKey: sanitizeApiKeyForAdmin(record),
    secret: rawKey
  };
}

async function adminRevokeApiKey(id) {
  const keyId = String(id || '').trim();
  if (!keyId) throw new HttpError(400, 'Invalid key id');

  const keys = await loadApiKeys();
  const target = keys.find((item) => item.id === keyId);
  if (!target) throw new HttpError(404, 'API key not found');

  if (!target.revokedAt) {
    const now = new Date().toISOString();
    target.revokedAt = now;
    target.updatedAt = now;
    await result(getSupabaseAdmin().from(SUPABASE_TABLE_API_KEYS)
      .update({revoked_at:now,updated_at:now}).eq('id',keyId).is('revoked_at',null));
    await auditLog('api_key_revoked', { keyId: target.id, name: target.name });
  }

  return {
    ok: true,
    apiKey: sanitizeApiKeyForAdmin(target)
  };
}

async function adminRotateApiKey(id) {
  const keyId = String(id || '').trim();
  if (!keyId) throw new HttpError(400, 'Invalid key id');

  const keys = await loadApiKeys();
  const target = keys.find((item) => item.id === keyId);
  if (!target) throw new HttpError(404, 'API key not found');
  if (target.revokedAt) throw new HttpError(400, 'API key already revoked');

  const now = new Date().toISOString();
  target.revokedAt = now;
  target.updatedAt = now;

  const rawKey = generatePartnerApiKeyRaw();
  const newId =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : crypto.randomBytes(16).toString('hex');
  const rotated = normalizePartnerApiKeyRecord({
    ...target,
    id: newId,
    keyPrefix: rawKey.slice(0, 16),
    keyHash: hashPartnerApiKey(rawKey),
    revokedAt: null,
    createdAt: now,
    updatedAt: now,
    lastUsedAt: null
  });

  await result(platform().rpc('rotate_partner_key',{
    p_tenant:currentSite().id,p_old:target.id,p_new:rotated.id,
    p_prefix:rotated.keyPrefix,p_hash:rotated.keyHash
  }));

  await auditLog('api_key_rotated', {
    oldKeyId: target.id,
    newKeyId: rotated.id,
    name: target.name
  });

  return {
    apiKey: sanitizeApiKeyForAdmin(rotated),
    secret: rawKey,
    revokedKeyId: target.id
  };
}

async function partnerCreateAlias(request, input = {}) {
  const { key, ip } = await requirePartnerKey(request, 'alias:create');
  const activeDomainRows = (await publicDomains()).domains || [];
  const activeDomains = activeDomainRows
    .map((row) => String(row?.name || '').trim().toLowerCase())
    .filter(Boolean);
  if (!activeDomains.length) {
    throw new HttpError(400, 'No active domain is available');
  }

  const bindings = await loadPartnerAliases();
  const requestedAddress = String(input?.address || '').trim().toLowerCase();
  const requestedDomain = String(input?.domain || '').trim().toLowerCase();
  const requestedLocalPart = sanitizeLocalPart(input?.localPart);
  const allowedDomains = key.allowedDomains.length
    ? activeDomains.filter((domain) => key.allowedDomains.includes(domain))
    : activeDomains;
  const fallbackDomain = allowedDomains[0] || activeDomains[0];

  let address = '';
  if (requestedAddress) {
    if (!isValidEmail(requestedAddress)) throw new HttpError(400, 'Invalid address');
    const requestedAddressDomain = requestedAddress.split('@')[1];
    if (activeDomains.includes(requestedAddressDomain)) {
      if (key.allowedDomains.length > 0 && !key.allowedDomains.includes(requestedAddressDomain)) {
        throw new HttpError(403, 'API key does not allow this domain');
      }
      address = requestedAddress;
    } else if (key.allowedDomains.length === 0 && fallbackDomain) {
      const localPart = sanitizeLocalPart(requestedAddress.split('@')[0]);
      address = `${localPart || randomAliasLocalPart(10)}@${fallbackDomain}`;
    } else {
      throw new HttpError(400, 'Domain not allowed');
    }
  } else {
    let domain = requestedDomain || fallbackDomain;
    if (!activeDomains.includes(domain)) {
      if (key.allowedDomains.length === 0 && fallbackDomain) {
        domain = fallbackDomain;
      } else {
        throw new HttpError(400, 'Domain not allowed');
      }
    }
    if (key.allowedDomains.length > 0 && !key.allowedDomains.includes(domain)) {
      throw new HttpError(403, 'API key does not allow this domain');
    }

    const isManualLocalPart = Boolean(requestedLocalPart);
    const maxAttempts = isManualLocalPart ? 1 : 10;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const local = isManualLocalPart ? requestedLocalPart : randomAliasLocalPart(10);
      const candidate = `${local}@${domain}`;
      const occupied = bindings.find(
        (row) => row.alias === candidate && row.keyId !== key.id && !isKeyExpired(row.expiresAt)
      );
      if (!occupied) {
        address = candidate;
        break;
      }
    }
  }

  if (!address) {
    throw new HttpError(409, 'Failed to allocate alias, please retry');
  }

  const domain = address.split('@')[1];
  if (key.allowedDomains.length > 0 && !key.allowedDomains.includes(domain)) {
    throw new HttpError(403, 'API key does not allow this domain');
  }

  const now = new Date().toISOString();
  if (!activeDomains.includes(domain)) throw new HttpError(400,'Domain belum aktif');
  const expiresAt = input?.ttlMinutes ? buildFutureExpiryFromMinutes(input.ttlMinutes) : null;
  const reference = String(input?.reference || input?.externalRef || '').trim() || null;
  await result(platform().rpc('reserve_partner_alias',{
    p_tenant:currentSite().id,p_address:address,p_key:key.id,p_ref:reference,p_expires:expiresAt
  }));
  await appendPartnerAccessLog({
    keyId: key.id,
    alias: address,
    route: 'partner.aliases.create',
    status: 200,
    ip,
    meta: { reference }
  });

  return {
    ok: true,
    alias: address,
    keyId: key.id,
    reference,
    createdAt: now,
    expiresAt
  };
}

async function partnerListAliasMessages(request, alias, options = {}) {
  const { key, ip } = await requirePartnerKey(request, 'messages:read');
  const normalizedAlias = String(alias || '').trim().toLowerCase();
  if (!normalizedAlias) throw new HttpError(400, 'alias is required');

  await assertPartnerAliasOwnership(normalizedAlias, key.id);
  const payload = await listMessages(normalizedAlias, { bypassFilter: true });
  const requestedLimit = Math.min(
    Math.max(parseInt(options?.limit || MAX_MESSAGES, 10) || MAX_MESSAGES, 1),
    MAX_MESSAGES
  );
  const messages = (payload.messages || []).slice(0, requestedLimit);

  await touchPartnerAlias(normalizedAlias, key.id);
  await appendPartnerAccessLog({
    keyId: key.id,
    alias: normalizedAlias,
    route: 'partner.messages.list',
    status: 200,
    ip,
    meta: { count: messages.length }
  });

  return {
    alias: normalizedAlias,
    count: messages.length,
    messages
  };
}

async function partnerGetAliasMessageDetail(request, alias, messageId) {
  const { key, ip } = await requirePartnerKey(request, 'messages:read');
  const normalizedAlias = String(alias || '').trim().toLowerCase();
  const normalizedMessageId = String(messageId || '').trim();
  if (!normalizedAlias) throw new HttpError(400, 'alias is required');
  if (!normalizedMessageId) throw new HttpError(400, 'message id is required');

  await assertPartnerAliasOwnership(normalizedAlias, key.id);

  const payload = await listMessages(normalizedAlias, { bypassFilter: true });
  const listed = (payload.messages || []).find((msg) => msg.id === normalizedMessageId);
  if (!listed) throw new HttpError(404, 'Message not found for this alias');

  const message = await getMessageDetail(normalizedMessageId);
  await touchPartnerAlias(normalizedAlias, key.id);
  await appendPartnerAccessLog({
    keyId: key.id,
    alias: normalizedAlias,
    route: 'partner.messages.detail',
    status: 200,
    ip,
    meta: { messageId: normalizedMessageId }
  });

  return {
    alias: normalizedAlias,
    message
  };
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function findLatestOtpForAlias(alias) {
  const payload = await listMessages(alias, { bypassFilter: true });
  const messages = [...(payload.messages || [])];
  messages.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

  for (const msg of messages.slice(0, 8)) {
    const base = [msg.subject || '', msg.snippet || '', msg.from || '', msg.to || ''].join('\n');
    let otp = pickOtpFromText(base);
    if (!otp) {
      const detail = await getMessageDetail(msg.id);
      const deep = [
        detail.subject || '',
        detail.bodyText || '',
        stripHtmlTags(detail.bodyHtml || ''),
        detail.from || ''
      ].join('\n');
      otp = pickOtpFromText(`${base}\n${deep}`);
    }

    if (otp) {
      return {
        found: true,
        otp,
        messageId: msg.id,
        subject: msg.subject || '',
        from: msg.from || '',
        date: msg.date || null
      };
    }
  }

  return { found: false, otp: null };
}

async function partnerGetAliasOtp(request, alias, options = {}) {
  const { key, ip } = await requirePartnerKey(request, 'otp:read');
  const normalizedAlias = String(alias || '').trim().toLowerCase();
  if (!normalizedAlias) throw new HttpError(400, 'alias is required');

  await assertPartnerAliasOwnership(normalizedAlias, key.id);

  const waitSeconds = Math.min(
    Math.max(parseInt(options?.waitSeconds || 0, 10) || 0, 0),
    PARTNER_MAX_WAIT_SECONDS
  );
  const deadline = Date.now() + waitSeconds * 1000;
  let polls = 0;

  while (true) {
    polls += 1;
    const result = await findLatestOtpForAlias(normalizedAlias);
    if (result.found) {
      await touchPartnerAlias(normalizedAlias, key.id);
      await appendPartnerAccessLog({
        keyId: key.id,
        alias: normalizedAlias,
        route: 'partner.otp.get',
        status: 200,
        ip,
        meta: { found: true, polls }
      });
      return {
        alias: normalizedAlias,
        found: true,
        otp: result.otp,
        messageId: result.messageId,
        subject: result.subject,
        from: result.from,
        receivedAt: result.date,
        polls
      };
    }

    if (Date.now() >= deadline || waitSeconds === 0) break;
    await delay(1500);
  }

  await appendPartnerAccessLog({
    keyId: key.id,
    alias: normalizedAlias,
    route: 'partner.otp.get',
    status: 200,
    ip,
    meta: { found: false, polls }
  });

  return {
    alias: normalizedAlias,
    found: false,
    otp: null,
    polls
  };
}

async function partnerHealthStatus(request) {
  const { key, ip } = await requirePartnerKey(request);
  const rateState = partnerRateLimitMap.get(`${currentSite().id}:${key.id}`);
  const remaining = rateState ? Math.max(0, (rateState.limit || 0) - (rateState.count || 0)) : key.rateLimitPerMin;

  await appendPartnerAccessLog({
    keyId: key.id,
    alias: null,
    route: 'partner.health',
    status: 200,
    ip,
    meta: { remaining }
  });

  return {
    ok: true,
    partnerApiEnabled: PARTNER_API_ENABLED,
    key: sanitizeApiKeyForAdmin(key),
    rateLimit: {
      limitPerMin: key.rateLimitPerMin,
      remaining,
      resetAt: rateState ? new Date(rateState.windowEndsAt).toISOString() : null
    },
    maxWaitSeconds: PARTNER_MAX_WAIT_SECONDS,
    serverTime: new Date().toISOString()
  };
}

async function adminCreateAlias(input = {}) {
  const address = String(input?.address || '').trim().toLowerCase();
  if (!address) throw new HttpError(400, 'Address is required');
  const filterConfig = normalizeAliasFilterConfig(input?.filterConfig || {});
  const pin = input?.pin ? String(input.pin).trim() : null;

  await registerAlias(address, {
    bumpUsage: false,
    replaceFilter: true,
    filterConfig,
    activate: true,
    pin
  });

  await setAliasFilterConfig(address, filterConfig, { clearIfEmpty: true });
  await auditLog('alias_upserted', {
    address,
    hasFilter: hasAliasFilter(filterConfig),
    hasPin: Boolean(pin)
  });
  return { ok: true, address, filterConfig, hasPin: Boolean(pin) };
}

async function updateAlias(address, input = {}) {
  const addressParam = decodeURIComponent(address || '').toLowerCase();
  const aliases = await loadAliases();
  const target = aliases.find((a) => a.address === addressParam);
  if (!target) throw new HttpError(404, 'Alias not found');

  if (typeof input?.active === 'boolean') target.active = input.active;
  if (Object.prototype.hasOwnProperty.call(input || {}, 'filterConfig')) {
    target.filterConfig = normalizeAliasFilterConfig(input?.filterConfig || {});
    await setAliasFilterConfig(addressParam, target.filterConfig, { clearIfEmpty: true });
  }

  const {error} = await getSupabaseAdmin().from(SUPABASE_TABLE_ALIASES).update({active:target.active,filter_config:target.filterConfig}).eq('address',addressParam);
  if (error) throw new HttpError(503,'Gagal mengubah alias');
  await auditLog('alias_updated', {
    address: addressParam,
    active: target.active,
    hasFilter: hasAliasFilter(target.filterConfig || {})
  });
  const {pinHash,...alias} = target;
  return {ok:true,alias};
}

async function adminStats() {
  const aliases = await loadAliases();
  const domains = await loadDomains();
  const total = aliases.length;
  const totalHits = aliases.reduce((sum, a) => sum + (a.hits || 0), 0);
  return {
    totalAliases: total,
    totalHits,
    lastAliasCreatedAt: aliases[total - 1]?.createdAt || null,
    totalDomains: domains.length,
    storage: {
      mode: USE_SUPABASE_STORAGE ? 'supabase' : 'json',
      supabaseUrlHost: SUPABASE_URL ? new URL(SUPABASE_URL).host : null,
      instanceId: MODULE_INSTANCE_ID,
      tables: {
        kv: SUPABASE_KV_TABLE,
        aliases: SUPABASE_TABLE_ALIASES,
        domains: SUPABASE_TABLE_DOMAINS,
        logs: SUPABASE_TABLE_LOGS,
        messages: SUPABASE_TABLE_MESSAGES,
        audit: SUPABASE_TABLE_AUDIT,
        apiKeys: SUPABASE_TABLE_API_KEYS,
        partnerAliases: SUPABASE_TABLE_PARTNER_ALIASES,
        partnerAccessLogs: SUPABASE_TABLE_PARTNER_ACCESS_LOGS
      }
    }
  };
}

async function adminAliases() {
  const aliases = await loadAliases();
  return {
    aliases: aliases.map(({pinHash,...item})=>({...item,hasPin:Boolean(pinHash)})),
    stats: {
      total: aliases.length,
      withFilter: aliases.filter((a) => hasAliasFilter(a.filterConfig || {})).length,
      active: aliases.filter((a) => a.active !== false).length
    },
    storage: {
      mode: USE_SUPABASE_STORAGE ? 'supabase' : 'json',
      supabaseUrlHost: SUPABASE_URL ? new URL(SUPABASE_URL).host : null,
      instanceId: MODULE_INSTANCE_ID,
      tables: {
        aliases: SUPABASE_TABLE_ALIASES
      }
    }
  };
}

async function deleteAlias(address) {
  const addrParam = decodeURIComponent(address || '').toLowerCase();
  if (USE_SUPABASE_STORAGE) {
    const client = getSupabaseAdmin();
    if (client) {
      const now = new Date().toISOString();
      const { error } = await client
        .from(SUPABASE_TABLE_ALIASES)
        .update({ active: false, last_used_at: now })
        .eq('address', addrParam);
      if (error) log('error', 'Supabase alias deactivate failed', { error: error.message });
    }
  } else {
    const aliases = await loadAliases();
    const updated = aliases.map((a) => {
      if (a.address !== addrParam) return a;
      if (a.active === false) return a;
      return { ...a, active: false, lastUsedAt: new Date().toISOString() };
    });
    await saveAliases(updated);
  }
  await auditLog('alias_deleted', { address: addrParam });
  return { removed: 1 };
}

async function publicDomains() {
  const domains = (await loadDomains()).filter((d) => d.active !== false);
  return { domains };
}

async function checkAliasRequiresPin(address) {
  const addr = (address || '').trim().toLowerCase();
  if (!addr || !isValidEmail(addr)) return { requiresPin: false };

  if (USE_SUPABASE_STORAGE) {
    const client = getSupabaseAdmin();
    if (!client) return { requiresPin: false };
    const { data } = await client
      .from(SUPABASE_TABLE_ALIASES)
      .select('pin_hash')
      .eq('address', addr)
      .maybeSingle();
    return { requiresPin: Boolean(data?.pin_hash) };
  }

  const aliases = await loadAliases();
  const found = aliases.find((a) => a.address === addr);
  return { requiresPin: Boolean(found?.pinHash) };
}

async function adminLogs(limit, aliasFilter) {
  const normalizedLimit = Math.min(parseInt(limit || '2000', 10) || 2000, MAX_LOGS);
  const filter = (aliasFilter || '').toLowerCase().trim();
  let logs = await loadLogs();
  if (filter) logs = logs.filter((l) => (l.alias || '').toLowerCase() === filter);
  logs.sort((a, b) => new Date(b.lastSeenAt || 0) - new Date(a.lastSeenAt || 0));
  logs = logs.slice(0, normalizedLimit);
  return {
    logs,
    storage: {
      mode: USE_SUPABASE_STORAGE ? 'supabase' : 'json',
      supabaseUrlHost: SUPABASE_URL ? new URL(SUPABASE_URL).host : null,
      instanceId: MODULE_INSTANCE_ID,
      tables: {
        logs: SUPABASE_TABLE_LOGS
      }
    }
  };
}

async function clearLogs() {
  await auditLog('logs_cleared');
  if (USE_SUPABASE_STORAGE) {
    const client = getSupabaseAdmin();
    if (client) {
      await client.from(SUPABASE_TABLE_LOGS).delete().neq('id', '');
    }
  } else {
    await saveLogs([]);
  }
  return { cleared: true };
}

const UI_CONFIG_PATH = path.join(DATA_DIR, 'ui-config.json');
const VALID_THEMES = new Set(['blue', 'dark', 'green', 'rose', 'amber']);

async function getUiTheme() {
  try {
    const config = await loadJson(UI_CONFIG_PATH, {});
    const theme = config?.theme;
    return typeof theme === 'string' && VALID_THEMES.has(theme) ? theme : 'blue';
  } catch {
    return 'blue';
  }
}

async function setUiTheme(themeId) {
  const safe = typeof themeId === 'string' && VALID_THEMES.has(themeId) ? themeId : 'blue';
  const config = await loadJson(UI_CONFIG_PATH, {});
  config.theme = safe;
  await saveJson(UI_CONFIG_PATH, config);
  return { ok: true, theme: safe };
}

export {
  HttpError,
  env,
  listMessages,
  getMessageDetail,
  registerAlias,
  adminCreateAlias,
  adminListApiKeys,
  adminCreateApiKey,
  adminRevokeApiKey,
  adminRotateApiKey,
  adminStats,
  adminAliases,
  updateAlias,
  deleteAlias,
  adminDomains,
  publicDomains,
  addDomain,
  updateDomain,
  deleteDomain,
  adminLogs,
  clearLogs,
  requireAdmin,
  requirePartnerKey,
  partnerCreateAlias,
  partnerListAliasMessages,
  partnerGetAliasMessageDetail,
  partnerGetAliasOtp,
  partnerHealthStatus,
  getUiTheme,
  setUiTheme,
  subscribeNewMail,
  unsubscribeNewMail,
  notifyNewMail,
  ingestCloudflareEmail,
  checkAliasRequiresPin
};
