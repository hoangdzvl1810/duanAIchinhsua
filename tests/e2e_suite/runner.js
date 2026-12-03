'use strict';
/**
 * Opaque-box E2E CLI runner for logistics-ops.
 * Usage:
 *   node --experimental-sqlite tests/e2e_suite/runner.js [--tier=1|2|3|4] [--filter=substr] [--self-check] [--bail]
 */

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const harness = require('./harness');
const fixtures = require('./fixtures');

function parseArgs(argv) {
  const opts = {
    tiers: null,
    filter: null,
    selfCheck: false,
    bail: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--self-check') {
      opts.selfCheck = true;
    } else if (arg === '--bail') {
      opts.bail = true;
    } else if (arg.startsWith('--tier=')) {
      opts.tiers = parseTierValue(arg.slice(7));
    } else if (arg === '--tier') {
      const next = argv[i + 1];
      if (!next) throw new Error('--tier requires a value (1, 2, 3, or 4)');
      i += 1;
      opts.tiers = parseTierValue(next);
    } else if (arg.startsWith('--filter=')) {
      opts.filter = arg.slice(9).toLowerCase();
    } else if (arg === '--filter') {
      const next = argv[i + 1];
      if (!next) throw new Error('--filter requires a substring');
      i += 1;
      opts.filter = next.toLowerCase();
    } else if (arg === '--help' || arg === '-h') {
      printUsage();
      process.exit(0);
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  return opts;
}

function parseTierValue(raw) {
  const parts = String(raw).split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) throw new Error(`Invalid --tier value: "${raw}"`);
  const set = new Set();
  for (const p of parts) {
    if (!['1', '2', '3', '4'].includes(p)) {
      throw new Error(`Invalid --tier value: "${p}". Expected 1, 2, 3, or 4.`);
    }
    set.add(Number(p));
  }
  return set;
}

function printUsage() {
  console.log('Usage: node --experimental-sqlite tests/e2e_suite/runner.js [--tier=1|2|3|4] [--filter=substr] [--self-check] [--bail]');
}

function createAssert() {
  const fn = (value, msg) => assert.ok(value, msg);
  Object.assign(fn, assert);
  fn.status = harness.assertStatus;
  fn.redirect = harness.assertRedirect;
  fn.includes = (haystack, needle, msg = '') => {
    const text = String(haystack ?? '');
    if (!text.includes(needle)) {
      const snippet = text.length > 240 ? `${text.slice(0, 240)}...` : text;
      throw new assert.AssertionError({
        message: `${msg ? `${msg}: ` : ''}Expected text to include ${JSON.stringify(needle)}`,
        actual: snippet,
        expected: `contains ${JSON.stringify(needle)}`,
        operator: 'includes',
      });
    }
  };
  fn.notIncludes = (haystack, needle, msg = '') => {
    const text = String(haystack ?? '');
    if (text.includes(needle)) {
      throw new assert.AssertionError({
        message: `${msg ? `${msg}: ` : ''}Expected text NOT to include ${JSON.stringify(needle)}`,
        actual: `contains ${JSON.stringify(needle)}`,
        expected: `does not contain ${JSON.stringify(needle)}`,
        operator: 'notIncludes',
      });
    }
  };
  return fn;
}

function createScopedHarness(activeServers) {
  function trackServer(srv) {
    activeServers.add(srv);
    const origStop = srv.stop;
    srv.stop = async (keepFiles = false) => {
      try {
        return await origStop(keepFiles);
      } finally {
        if (!keepFiles) {
          activeServers.delete(srv);
        }
      }
    };
    const origRestart = srv.restart;
    srv.restart = async (newOpts = {}) => {
      activeServers.delete(srv);
      const restarted = await origRestart(newOpts);
      return trackServer(restarted);
    };
    return srv;
  }

  return {
    ...harness,
    async startIsolatedServer(options) {
      const srv = await harness.startIsolatedServer(options);
      return trackServer(srv);
    },
  };
}

function discoverTests(opts) {
  const entries = fs.readdirSync(__dirname)
    .filter((f) => /^tier([1-4])_.*\.test\.js$/i.test(f))
    .sort();

  const discovered = [];
  const loadErrors = [];

  for (const filename of entries) {
    const fileTier = Number(filename.match(/^tier([1-4])_/i)[1]);
    if (opts.tiers && !opts.tiers.has(fileTier)) continue;

    const fullPath = path.join(__dirname, filename);
    let mod;
    try {
      mod = require(fullPath);
    } catch (err) {
      loadErrors.push({
        id: `LOAD-${filename}`,
        tier: fileTier,
        feature: 'LOAD',
        name: `Load ${filename}`,
        file: filename,
        error: err,
      });
      continue;
    }

    const collected = [];
    const suite = {
      test(idOrDesc, feature, name, fn) {
        if (typeof idOrDesc === 'object' && idOrDesc !== null) {
          collected.push(idOrDesc);
        } else {
          collected.push({ id: idOrDesc, tier: fileTier, feature, name, run: fn });
        }
      },
    };

    try {
      if (Array.isArray(mod)) {
        collected.push(...mod);
      } else if (mod && Array.isArray(mod.tests)) {
        collected.push(...mod.tests);
      } else if (mod && typeof mod.register === 'function') {
        mod.register(suite);
      } else if (typeof mod === 'function') {
        mod(suite);
      } else {
        throw new Error(`Test file ${filename} must export { tests }, an Array, or register(suite)`);
      }
    } catch (err) {
      loadErrors.push({
        id: `REGISTER-${filename}`,
        tier: fileTier,
        feature: 'LOAD',
        name: `Register ${filename}`,
        file: filename,
        error: err,
      });
      continue;
    }

    for (const raw of collected) {
      const tier = Number(raw.tier || fileTier);
      const id = String(raw.id || `${filename}-${discovered.length + 1}`);
      const feature = String(raw.feature || 'GENERAL');
      const name = String(raw.name || id);
      if (opts.tiers && !opts.tiers.has(tier)) continue;
      if (opts.filter) {
        const hay = `${id} ${feature} ${name} ${filename}`.toLowerCase();
        if (!hay.includes(opts.filter)) continue;
      }
      discovered.push({
        id,
        tier,
        feature,
        name,
        file: filename,
        run: raw.run,
      });
    }
  }

  return { discovered, loadErrors };
}

function formatErrorValue(val) {
  if (val === undefined) return 'undefined';
  if (typeof val === 'string') return val.length > 200 ? `${val.slice(0, 200)}...` : val;
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

async function runSingleTest(testDef, assertCtx) {
  const activeServers = new Set();
  const scopedHarness = createScopedHarness(activeServers);
  const start = Date.now();
  try {
    if (typeof testDef.run !== 'function') {
      throw new Error(`Test ${testDef.id} has no runnable function`);
    }
    await testDef.run({ harness: scopedHarness, fixtures, assert: assertCtx });
    return {
      ...testDef,
      status: 'PASS',
      durationMs: Date.now() - start,
      error: null,
    };
  } catch (err) {
    return {
      ...testDef,
      status: 'FAIL',
      durationMs: Date.now() - start,
      error: err,
    };
  } finally {
    for (const srv of Array.from(activeServers)) {
      try {
        await srv.stop(false);
      } catch (stopErr) {
        console.error(`[cleanup-warn] Failed stopping server for ${testDef.id}: ${stopErr.message}`);
      }
    }
  }
}

function printSummary(results) {
  const total = results.length;
  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL');

  const byTier = new Map();
  const byFeature = new Map();

  for (const r of results) {
    if (!byTier.has(r.tier)) byTier.set(r.tier, { pass: 0, total: 0 });
    const tStat = byTier.get(r.tier);
    tStat.total += 1;
    if (r.status === 'PASS') tStat.pass += 1;

    if (!byFeature.has(r.feature)) byFeature.set(r.feature, { pass: 0, total: 0 });
    const fStat = byFeature.get(r.feature);
    fStat.total += 1;
    if (r.status === 'PASS') fStat.pass += 1;
  }

  console.log('\n=== Summary by Tier ===');
  for (const tier of Array.from(byTier.keys()).sort((a, b) => a - b)) {
    const s = byTier.get(tier);
    console.log(`  Tier ${tier}: ${s.pass}/${s.total} passed`);
  }

  console.log('\n=== Summary by Feature ===');
  for (const feat of Array.from(byFeature.keys()).sort()) {
    const s = byFeature.get(feat);
    console.log(`  ${feat}: ${s.pass}/${s.total} passed`);
  }

  if (failed.length) {
    console.log('\n=== Failures ===');
    for (const f of failed) {
      const err = f.error;
      console.log(`- [${f.id}] (Tier ${f.tier} / ${f.feature}) ${f.name}: ${err && err.message ? err.message : String(err)}`);
      if (err && (err.expected !== undefined || err.actual !== undefined)) {
        console.log(`    expected: ${formatErrorValue(err.expected)}`);
        console.log(`    actual:   ${formatErrorValue(err.actual)}`);
      }
    }
  }

  console.log(`\nTotal: ${passed}/${total} passed, ${failed.length} failed.`);
  return failed.length;
}

async function runSelfCheck() {
  const assertCtx = createAssert();
  const activeServers = new Set();
  const scopedHarness = createScopedHarness(activeServers);
  let trackedTmpDir = null;

  try {
    console.log('[SELF-CHECK] 1/5 Starting isolated server (seedOps=true)...');
    let server = await scopedHarness.startIsolatedServer({ seedOps: true });
    trackedTmpDir = server.tmpDir;

    console.log(`[SELF-CHECK] 2/5 Verifying GET / at ${server.baseUrl} & SAL login -> GET /app...`);
    const anon = server.client();
    const homeRes = await anon.get('/');
    assertCtx.status(homeRes, 200, 'GET /');

    const sal = await fixtures.loginAs(server, 'SAL');
    const appRes = await sal.get('/app');
    assertCtx.status(appRes, 200, 'GET /app after SAL login');

    console.log('[SELF-CHECK] 3/5 Submitting public TRANSPORT request & verifying /tra-cuu...');
    const pub = server.client();
    const created = await fixtures.submitPublicRequest(pub, 'TRANSPORT');
    assertCtx.match(created.code, /^YC-\d{6}-\d{4}$/);
    assertCtx.ok(created.token && created.token.length >= 16, 'lookup token present');

    const lookupGet = await pub.get('/tra-cuu');
    assertCtx.status(lookupGet, 200, 'GET /tra-cuu');
    const lookupCsrf = pub.extractCsrf(lookupGet.text);
    const lookupPost = await pub.postForm('/tra-cuu', {
      _csrf: lookupCsrf || '',
      code: created.code,
      token: created.token,
    });
    assertCtx.status(lookupPost, 200, 'POST /tra-cuu');
    assertCtx.includes(lookupPost.text, 'Kết quả', 'lookup result heading');
    assertCtx.includes(lookupPost.text, created.code, 'lookup result code');

    console.log('[SELF-CHECK] 4/5 Restarting isolated server & verifying SQLite persistence via /tra-cuu...');
    server = await server.restart();
    const afterRestartHome = await server.client().get('/');
    assertCtx.status(afterRestartHome, 200, 'GET / after restart');

    const pub2 = server.client();
    const lookupGet2 = await pub2.get('/tra-cuu');
    assertCtx.status(lookupGet2, 200, 'GET /tra-cuu after restart');
    const lookupPost2 = await pub2.postForm('/tra-cuu', {
      _csrf: pub2.extractCsrf(lookupGet2.text) || '',
      code: created.code,
      token: created.token,
    });
    assertCtx.status(lookupPost2, 200, 'POST /tra-cuu after restart');
    assertCtx.includes(lookupPost2.text, created.code, 'persisted request code after restart');

    console.log('[SELF-CHECK] 5/5 Stopping server & verifying temp dir cleanup...');
    await server.stop(false);
    assertCtx.equal(
      fs.existsSync(trackedTmpDir),
      false,
      `Expected temp dir ${trackedTmpDir} to be removed after stop()`
    );

    console.log('[SELF-CHECK] PASS');
    return 0;
  } catch (err) {
    console.error(`[SELF-CHECK] FAIL: ${err && err.message ? err.message : String(err)}`);
    if (err && (err.expected !== undefined || err.actual !== undefined)) {
      console.error(`  expected: ${formatErrorValue(err.expected)}`);
      console.error(`  actual:   ${formatErrorValue(err.actual)}`);
    }
    for (const srv of Array.from(activeServers)) {
      try { await srv.stop(false); } catch { /* ignore */ }
    }
    return 1;
  }
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Argument error: ${err.message}`);
    printUsage();
    process.exit(1);
  }

  if (opts.selfCheck) {
    const code = await runSelfCheck();
    process.exit(code);
  }

  const { discovered, loadErrors } = discoverTests(opts);

  if (discovered.length === 0 && loadErrors.length === 0) {
    console.log('0 tests executed.');
    process.exit(0);
  }

  const assertCtx = createAssert();
  const results = [];

  for (const le of loadErrors) {
    console.log(`[FAIL] [T${le.tier}][${le.feature}][${le.id}] ${le.name}: ${le.error.message}`);
    results.push({ ...le, status: 'FAIL', durationMs: 0 });
    if (opts.bail) break;
  }

  if (!opts.bail || results.length === 0) {
    for (const t of discovered) {
      const r = await runSingleTest(t, assertCtx);
      results.push(r);
      const tag = r.status === 'PASS' ? '[PASS]' : '[FAIL]';
      console.log(`${tag} [T${r.tier}][${r.feature}][${r.id}] ${r.name} (${r.durationMs}ms)`);
      if (r.status === 'FAIL' && opts.bail) {
        break;
      }
    }
  }

  const failedCount = printSummary(results);
  process.exit(failedCount === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('Runner fatal error:', err);
  process.exit(1);
});
