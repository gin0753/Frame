// Explicit, local-only Stage 9.5 recovery/performance exercise; never production.
// Run after api:build: node apps/api/scripts/community-exit.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const { Pool } = require('pg');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('../dist/generated/prisma/client');
const { CommunityService } = require('../dist/community/community.service');
const { ModerationService } = require('../dist/community/moderation.service');
const { localEnvironment, testTarget } = require('./database.cjs');

async function run() {
  localEnvironment();
  const target = testTarget(
    process.env.TEST_DATABASE_URL,
    process.env.TEST_DATABASE_URL,
  );
  const root = path.resolve(__dirname, '../../..');
  const schema = `frame_test_${randomUUID().replaceAll('-', '')}`;
  const clean = `frame_test_${randomUUID().replaceAll('-', '')}`;
  const workspace = path.join(root, 'tmp', `community-exit-${randomUUID()}`);
  const out = path.join(root, 'tmp/9.5f-exit');
  const pool = new Pool({ connectionString: target.href, max: 1 });
  let prisma;
  const evidence = {
    at: new Date().toISOString(),
    dataset: {},
    measurements: [],
    plans: {},
    recovery: {},
    cleaned: false,
  };
  const urlFor = (name) => {
    const u = new URL(target);
    u.searchParams.set('schema', name);
    return u.href;
  };
  function cli(args, name, expected = 0) {
    const result = spawnSync(
      process.execPath,
      [require.resolve('prisma/build/index.js'), ...args],
      {
        cwd: path.resolve(__dirname, '..'),
        env: { ...process.env, DATABASE_URL: urlFor(name) },
        encoding: 'utf8',
        timeout: 60000,
      },
    );
    assert.equal(
      result.status,
      expected,
      `Prisma ${args[0]} ${args[1]} failed: ${result.stderr}`,
    );
    return result.stdout;
  }
  function docker(args, input) {
    const result = spawnSync('docker', args, {
      input,
      timeout: 60000,
      maxBuffer: 100 * 1024 * 1024,
    });
    assert.equal(
      result.status,
      0,
      `PostgreSQL container exercise failed: ${result.stderr}`,
    );
    return result.stdout;
  }
  const sql = (text, params) => pool.query(text, params);
  const fingerprint = async () => {
    const tables = [
      'User',
      'LibraryEntry',
      'Rating',
      'Review',
      'CommunityReview',
      'CommunityReply',
      'CommunityReviewLike',
      'CommunityReport',
      'CommunityModerationAudit',
    ];
    const result = {};
    for (const table of tables) {
      result[table] = (
        await sql(
          `SELECT count(*)::int AS count, md5(coalesce(string_agg(to_jsonb(t)::text, '' ORDER BY to_jsonb(t)::text), '')) AS digest FROM "${schema}"."${table}" t`,
        )
      ).rows[0];
    }
    return result;
  };
  try {
    fs.mkdirSync(workspace, { recursive: true });
    fs.mkdirSync(out, { recursive: true });
    const inspect = JSON.parse(
      docker(['inspect', 'frame-local-database-test-1']).toString(),
    )[0];
    assert.equal(
      inspect.Config.Labels['com.docker.compose.service'],
      'database-test',
    );
    assert.ok(
      inspect.NetworkSettings.Ports['5432/tcp'].some(
        (p) => p.HostIp === '127.0.0.1' && p.HostPort === target.port,
      ),
    );
    assert.deepEqual(
      (await sql('SELECT current_database() AS db, current_user AS role'))
        .rows[0],
      { db: 'frame_test', role: 'frame_test' },
    );
    evidence.database = (
      await sql('SELECT version() AS version')
    ).rows[0].version;
    await sql(`CREATE SCHEMA "${schema}"`);
    await sql(`CREATE SCHEMA "${clean}"`);
    const migrations = path.resolve(__dirname, '../prisma/migrations');
    const oldMigrations = path.join(workspace, 'migrations');
    fs.mkdirSync(oldMigrations);
    for (const entry of fs.readdirSync(migrations)) {
      if (entry.startsWith('20261230')) continue;
      fs.cpSync(path.join(migrations, entry), path.join(oldMigrations, entry), {
        recursive: true,
      });
    }
    const config = path.join(workspace, 'prisma.config.cjs');
    fs.writeFileSync(
      config,
      `const {defineConfig}=require(${JSON.stringify(require.resolve('prisma/config'))});module.exports=defineConfig({schema:${JSON.stringify(path.resolve(__dirname, '../prisma/schema.prisma'))},migrations:{path:${JSON.stringify(oldMigrations)}},datasource:{url:process.env.DATABASE_URL}});`,
    );
    cli(['migrate', 'deploy', '--config', config], schema);
    await sql(`SET search_path TO "${schema}"`);
    // Existing D data covers private records, hidden content and anonymous parents.
    await sql(`INSERT INTO "User" (id,email,"displayName","communityDisplayName","updatedAt") VALUES (md5('legacy')::uuid,'legacy@example.invalid','Private legacy','Public legacy',now());
      INSERT INTO "LibraryEntry" (id,"userId","tmdbMovieId","inWatchlist","updatedAt") VALUES (md5('library')::uuid,md5('legacy')::uuid,1,true,now());
      INSERT INTO "Rating" (id,"userId","tmdbMovieId",score,"updatedAt") VALUES (md5('rating')::uuid,md5('legacy')::uuid,1,3,now());
      INSERT INTO "Review" (id,"userId","tmdbMovieId",body,"updatedAt") VALUES (md5('journal')::uuid,md5('legacy')::uuid,1,'Private legacy journal',now());
      INSERT INTO "CommunityReview" (id,"userId","tmdbMovieId",rating,body,state,"updatedAt") VALUES (md5('legacy-review')::uuid,md5('legacy')::uuid,1,8,'Public legacy review','HIDDEN',now()),(md5('placeholder')::uuid,null,1,null,null,'DELETED',now());
      INSERT INTO "CommunityReply" (id,"reviewId","userId",body,"updatedAt") VALUES (md5('surviving-reply')::uuid,md5('placeholder')::uuid,md5('legacy')::uuid,'Surviving discussion',now());`);
    const legacyBefore = {};
    for (const table of [
      'User',
      'LibraryEntry',
      'Rating',
      'Review',
      'CommunityReview',
      'CommunityReply',
    ])
      legacyBefore[table] = (
        await sql(`SELECT jsonb_agg(t ORDER BY id) AS data FROM "${table}" t`)
      ).rows[0].data;
    cli(['migrate', 'deploy'], schema);
    for (const [table, before] of Object.entries(legacyBefore))
      assert.deepEqual(
        (await sql(`SELECT jsonb_agg(t ORDER BY id) AS data FROM "${table}" t`))
          .rows[0].data,
        before,
      );
    evidence.recovery.upgradeFromD =
      'PASS: existing private, hidden and anonymous-parent records unchanged';
    cli(['migrate', 'deploy'], clean);
    cli(
      [
        'migrate',
        'diff',
        '--from-config-datasource',
        '--to-schema',
        'prisma/schema.prisma',
        '--exit-code',
      ],
      clean,
    );
    cli(
      [
        'migrate',
        'diff',
        '--from-config-datasource',
        '--to-schema',
        'prisma/schema.prisma',
        '--exit-code',
      ],
      schema,
    );
    evidence.recovery.cleanInstallAndDrift = 'PASS';
    // 10,000 authors; blockbuster with 10,000 reviews, ten quieter movies.
    await sql(`INSERT INTO "User" (id,email,"displayName","communityDisplayName","emailVerifiedAt","updatedAt") SELECT md5('u'||g)::uuid,'u'||g||'@example.invalid','Private synthetic','Public '||g,now(),now() FROM generate_series(1,10000) g;
      INSERT INTO "CommunityReview" (id,"userId","tmdbMovieId",rating,body,state,spoiler,"createdAt","updatedAt") SELECT md5('r'||g)::uuid,md5('u'||((g-1)%10000+1))::uuid,CASE WHEN g<=10000 THEN 100 ELSE 101+(g-10001)/1000 END,1+g%10,btrim(repeat('Synthetic review paragraph. ',8)),CASE WHEN g%20=0 THEN 'HIDDEN' ELSE 'PUBLISHED' END::"CommunityContentState",g%3=0,now()-g*interval '1 second',now()-g*interval '1 second' FROM generate_series(1,20000) g;
      INSERT INTO "CommunityReviewLike" ("reviewId","userId") SELECT md5('r'||g)::uuid,md5('u'||((g+n)%10000+1))::uuid FROM generate_series(1,20000) g CROSS JOIN generate_series(1,5) n WHERE g%7<>0 OR n<=2;
      INSERT INTO "CommunityReply" (id,"reviewId","userId",body,state,spoiler,"createdAt","updatedAt") SELECT md5('p'||g||'-'||n)::uuid,md5('r'||g)::uuid,md5('u'||((g+n)%10000+1))::uuid,'Synthetic reply '||n,CASE WHEN g%25=0 THEN 'HIDDEN' ELSE 'PUBLISHED' END::"CommunityContentState",g%3=0,now()-n*interval '1 second',now() FROM generate_series(1,20000) g CROSS JOIN generate_series(1,3) n;
      INSERT INTO "CommunityReply" (id,"reviewId","userId",body,"updatedAt") SELECT md5('extra'||g)::uuid,md5('r1')::uuid,md5('u2')::uuid,'Long discussion reply '||g,now() FROM generate_series(1,500) g;
      INSERT INTO "CommunityReport" (id,"reporterId","reviewId",reason,details,"updatedAt") SELECT md5('report'||g)::uuid,md5('u'||((g+11)%10000+1))::uuid,md5('r'||g)::uuid,'SPAM','Synthetic bounded report',now() FROM generate_series(1,20000) g WHERE g%3=0;
      INSERT INTO "CommunityReport" (id,"reporterId","replyId",reason,"updatedAt") SELECT md5('reply-report'||g)::uuid,md5('u3')::uuid,md5('p'||g||'-1')::uuid,'SPOILERS',now() FROM generate_series(1,1000) g;
      INSERT INTO "CommunityModerationAudit" (id,"targetKind",action,"reviewId") SELECT md5('audit'||g)::uuid,'REVIEW','HIDE',md5('r'||g)::uuid FROM generate_series(20,10000,20) g;
      ANALYZE "CommunityReview"; ANALYZE "CommunityReply"; ANALYZE "CommunityReviewLike"; ANALYZE "CommunityReport"; ANALYZE "CommunityModerationAudit"; ANALYZE "User";`);
    evidence.dataset = Object.fromEntries(
      Object.entries(await fingerprint()).map(([table, value]) => [
        table,
        value.count,
      ]),
    );
    prisma = new PrismaClient({
      adapter: new PrismaPg(
        { connectionString: urlFor(schema), max: 5, statement_timeout: 1000 },
        { schema },
      ),
      log: [{ emit: 'event', level: 'query' }],
    });
    const deps = { client: prisma, schema };
    const community = new CommunityService(deps, {});
    const moderation = new ModerationService(deps);
    const uid = (
      await sql(`SELECT id FROM "User" WHERE email='u2@example.invalid'`)
    ).rows[0].id;
    const rid = (
      await sql(`SELECT id FROM "CommunityReview" WHERE id=md5('r1')::uuid`)
    ).rows[0].id;
    let events = [];
    prisma.$on('query', (event) => events.push(event));
    async function measure(name, work) {
      await work(); // warm connection and plans, not a cold-start claim
      const timings = [];
      let queries;
      for (let i = 0; i < 5; i++) {
        events = [];
        const start = performance.now();
        await work();
        timings.push(performance.now() - start);
        if (!queries)
          queries = events.filter((e) => /^SELECT\b/i.test(e.query));
      }
      timings.sort((a, b) => a - b);
      evidence.measurements.push({
        name,
        medianMs: +timings[2].toFixed(2),
        maxMs: +timings[4].toFixed(2),
        selectCount: queries.length,
      });
      evidence.plans[name] = [];
      for (const event of queries) {
        const plan = await sql(
          'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + event.query,
          JSON.parse(event.params),
        );
        evidence.plans[name].push({
          query: event.query,
          plan: plan.rows[0]['QUERY PLAN'][0],
        });
      }
      console.log(name, evidence.measurements.at(-1));
    }
    await measure('Top first page, 1 review', () =>
      community.list(100, 0, 1, uid, 'top'),
    );
    await measure('Top first page, 10 reviews', () =>
      community.list(100, 0, 10, uid, 'top'),
    );
    await measure('Top offset 5000', () =>
      community.list(100, 5000, 10, uid, 'top'),
    );
    await measure('Latest first page', () =>
      community.list(100, 0, 10, uid, 'latest'),
    );
    await measure('Latest offset 5000', () =>
      community.list(100, 5000, 10, uid, 'latest'),
    );
    await measure('Rating aggregate', () =>
      prisma.communityReview.aggregate({
        where: { tmdbMovieId: 100, state: 'PUBLISHED' },
        _avg: { rating: true },
        _count: { _all: true },
      }),
    );
    await measure('Replies first page, 1 reply', () =>
      community.replies(rid, 0, 1, uid),
    );
    await measure('Replies first page, 10 replies', () =>
      community.replies(rid, 0, 10, uid),
    );
    await measure('Replies offset 400', () =>
      community.replies(rid, 400, 10, uid),
    );
    await measure('Pending moderation reports', () =>
      moderation.reports(0, 10),
    );
    await measure('Hidden reviews', () => moderation.hidden('REVIEW', 0, 10));
    await measure('Hidden replies', () => moderation.hidden('REPLY', 0, 10));
    await measure('Moderation history', () => moderation.history(0, 10));
    assert.ok(
      evidence.measurements[1].selectCount <=
        evidence.measurements[0].selectCount,
      'review N+1 regression (a page may also satisfy the own-review lookup)',
    );
    assert.equal(
      evidence.measurements[6].selectCount,
      evidence.measurements[7].selectCount,
      'reply N+1 regression',
    );
    await prisma.$disconnect();
    prisma = undefined;
    const before = await fingerprint();
    const backup = docker([
      'exec',
      'frame-local-database-test-1',
      'pg_dump',
      '-U',
      'frame_test',
      '-d',
      'frame_test',
      '--format=custom',
      '--no-owner',
      '--no-acl',
      '--schema=' + schema,
    ]);
    assert.ok(backup.length > 1000);
    await sql('SET search_path TO public');
    assert.match(schema, /^frame_test_[a-f0-9]{32}$/);
    await sql(`DROP SCHEMA "${schema}" CASCADE`);
    docker(
      [
        'exec',
        '-i',
        'frame-local-database-test-1',
        'pg_restore',
        '-U',
        'frame_test',
        '-d',
        'frame_test',
        '--no-owner',
        '--no-acl',
        '--exit-on-error',
      ],
      backup,
    );
    await sql(`SET search_path TO "${schema}"`);
    assert.deepEqual(
      await fingerprint(),
      before,
      'restored row contents differ',
    );
    cli(
      [
        'migrate',
        'diff',
        '--from-config-datasource',
        '--to-schema',
        'prisma/schema.prisma',
        '--exit-code',
      ],
      schema,
    );
    await assert.rejects(
      sql(
        `INSERT INTO "${schema}"."CommunityReport" (id,"reporterId","reviewId",reason,"updatedAt") SELECT md5('duplicate')::uuid,"reporterId","reviewId",reason,now() FROM "${schema}"."CommunityReport" WHERE "reviewId" IS NOT NULL LIMIT 1`,
      ),
      { code: '23505' },
    );
    await assert.rejects(
      sql(
        `INSERT INTO "${schema}"."CommunityReport" (id,"reporterId",reason,"updatedAt") VALUES (md5('invalid')::uuid,md5('u1')::uuid,'OTHER',now())`,
      ),
      { code: '23514' },
    );
    evidence.recovery.backupBytes = backup.length;
    evidence.recovery.restore =
      'PASS: all row digests/counts, constraints and schema drift checked after destructive isolated restore';
  } finally {
    try {
      if (prisma) await prisma.$disconnect();
    } finally {
      try {
        for (const name of [schema, clean]) {
          assert.match(name, /^frame_test_[a-f0-9]{32}$/);
          await sql(`DROP SCHEMA IF EXISTS "${name}" CASCADE`);
        }
        evidence.cleaned = true;
      } finally {
        await pool.end();
        assert.equal(path.dirname(workspace), path.join(root, 'tmp'));
        assert.ok(path.basename(workspace).startsWith('community-exit-'));
        fs.rmSync(workspace, { recursive: true, force: true });
        fs.mkdirSync(out, { recursive: true });
        fs.writeFileSync(
          path.join(out, 'database-evidence.json'),
          JSON.stringify(evidence, null, 2),
        );
      }
    }
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
