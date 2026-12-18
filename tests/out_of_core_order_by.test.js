const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('node:child_process');

const {
    analyzeDistinctSelect,
    rewriteFinalOrderBy,
    shouldProactivelyStageOutOfCore,
    executeOutOfCore
} = require('../src/query/out_of_core');

function tryLoadNodeDuckDb() {
    try {
        return require('duckdb');
    } catch (_) {
        return null;
    }
}

function createNodeDuckDbHelpers(duckdb) {
    const db = new duckdb.Database(':memory:');
    const conn = db.connect();

    const runCmd = (sql) => new Promise((resolve, reject) => {
        conn.run(sql, (err) => (err ? reject(err) : resolve()));
    });

    const allCmd = (sql) => new Promise((resolve, reject) => {
        conn.all(sql, (err, rows) => (err ? reject(err) : resolve(rows)));
    });

    const close = () => new Promise((resolve) => {
        db.close(() => resolve());
    });

    return { runCmd, allCmd, close };
}

function createPythonDuckDbHelpers() {
    const pyScript = `
import sys, json, duckdb
con = duckdb.connect(':memory:')
for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    req = json.loads(line)
    rid = req['id']
    try:
        cur = con.execute(req['sql'])
        if req['mode'] == 'all':
            cols = [d[0] for d in cur.description] if cur.description else []
            rows = [dict(zip(cols, row)) for row in cur.fetchall()]
            sys.stdout.write(json.dumps({'id': rid, 'rows': rows}, default=str) + '\\n')
        else:
            sys.stdout.write(json.dumps({'id': rid, 'rows': None}) + '\\n')
    except Exception as exc:
        sys.stdout.write(json.dumps({'id': rid, 'error': str(exc)}) + '\\n')
    sys.stdout.flush()
`;
    const child = spawn('python', ['-u', '-c', pyScript], { stdio: ['pipe', 'pipe', 'pipe'] });
    let nextId = 1;
    let buffer = '';
    const pending = new Map();

    child.stdout.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        let idx;
        while ((idx = buffer.indexOf('\n')) !== -1) {
            const line = buffer.slice(0, idx).trim();
            buffer = buffer.slice(idx + 1);
            if (!line) continue;
            const msg = JSON.parse(line);
            const entry = pending.get(msg.id);
            if (entry) {
                pending.delete(msg.id);
                if (msg.error) entry.reject(new Error(msg.error));
                else entry.resolve(msg.rows);
            }
        }
    });

    child.stderr.on('data', (chunk) => {
        const errText = chunk.toString('utf8');
        for (const entry of pending.values()) {
            entry.reject(new Error(errText));
        }
        pending.clear();
    });

    const exec = (mode, sql) => new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        child.stdin.write(JSON.stringify({ id, mode, sql }) + '\n');
    });

    return {
        runCmd: (sql) => exec('run', sql),
        allCmd: (sql) => exec('all', sql),
        close: () => new Promise((resolve) => {
            child.once('exit', () => resolve());
            child.stdin.end();
        })
    };
}

function createDuckDbRunner() {
    const nodeDuckDb = tryLoadNodeDuckDb();
    if (nodeDuckDb) return createNodeDuckDbHelpers(nodeDuckDb);
    return createPythonDuckDbHelpers();
}

function normalizeRows(rows) {
    return rows.map((row) => {
        const out = {};
        for (const [k, v] of Object.entries(row)) {
            out[k] = typeof v === 'bigint' ? Number(v) : v;
        }
        return out;
    });
}

test('rewrites exact failed qualified ORDER BY reference to its output ordinal', () => {
    const sql = `
        SELECT
            o.city,
            COUNT(DISTINCT o.order_id) AS total_orders,
            COUNT(DISTINCT oi.product_id) AS unique_products
        FROM orders o
        JOIN order_items oi ON o.order_id = oi.order_id
        GROUP BY o.city
        ORDER BY o.city
    `;

    const analysis = analyzeDistinctSelect(sql);
    assert.ok(analysis, 'expected COUNT(DISTINCT) query to be analyzed');
    assert.equal(rewriteFinalOrderBy(analysis.orderBySql, analysis.parsedItems), '1');
});

test('rewrites projected alias with DESC NULLS LAST and preserves second sort key', () => {
    const sql = `
        SELECT
            COUNT(DISTINCT o.order_id) AS total_orders,
            o.city AS order_city,
            COUNT(DISTINCT oi.sku_id) AS unique_skus
        FROM orders o
        JOIN order_items oi ON o.order_id = oi.order_id
        GROUP BY o.city
        ORDER BY o.city DESC NULLS LAST, total_orders DESC
    `;

    const analysis = analyzeDistinctSelect(sql);
    assert.ok(analysis, 'expected COUNT(DISTINCT) query to be analyzed');
    assert.equal(
        rewriteFinalOrderBy(analysis.orderBySql, analysis.parsedItems),
        '2 DESC NULLS LAST, total_orders DESC'
    );
});

test('preserves ASC/NULLS FIRST and case-insensitive match while leaving unprojected, quoted, and compound expressions untouched', () => {
    const sql = `
        SELECT
            o.city AS order_city,
            COUNT(DISTINCT o.order_id) AS total_orders
        FROM orders o
        JOIN order_items oi ON o.order_id = oi.order_id
        GROUP BY o.city
        ORDER BY O.CITY ASC NULLS FIRST, o.state DESC, "o"."city" ASC, LOWER(o.city) DESC, total_orders + 1 DESC
    `;

    const analysis = analyzeDistinctSelect(sql);
    assert.ok(analysis);
    assert.equal(
        rewriteFinalOrderBy(analysis.orderBySql, analysis.parsedItems),
        '1 ASC NULLS FIRST, o.state DESC, "o"."city" ASC, LOWER(o.city) DESC, total_orders + 1 DESC'
    );
});

test('staged SQL generator emits ordinal ORDER BY on _final_aggs wrapper', async (t) => {
    const spillDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ciq-ooc-sqlgen-'));
    t.after(() => fs.rmSync(spillDir, { recursive: true, force: true }));

    const capturedAll = [];
    const runCmd = async () => {};
    const allCmd = async (sql) => {
        capturedAll.push(sql);
        if (/^DESCRIBE\s+SELECT/i.test(sql)) {
            return [
                { column_name: '_ciq_grp_id' },
                { column_name: '_ciq_eg_0' },
                { column_name: 'order_city' },
                { column_name: 'total_orders' },
                { column_name: 'unique_products' }
            ];
        }
        if (/^SELECT\s+COUNT\(\*\)\s+AS\s+c\b/i.test(sql)) {
            return [{ c: 5, approx_0: 5, approx_1: 10 }];
        }
        return [];
    };

    const sql = `
        SELECT
            o.city AS order_city,
            COUNT(DISTINCT o.order_id) AS total_orders,
            COUNT(DISTINCT oi.product_id) AS unique_products
        FROM orders o
        JOIN order_items oi ON o.order_id = oi.order_id
        GROUP BY o.city
        ORDER BY o.city DESC NULLS LAST, total_orders DESC
    `;

    await executeOutOfCore(runCmd, allCmd, sql, spillDir);
    const finalSql = capturedAll[capturedAll.length - 1];
    assert.match(finalSql, /\) _final_aggs\s+ORDER BY 1 DESC NULLS LAST, total_orders DESC$/);
    assert.doesNotMatch(finalSql, /ORDER BY o\.city/);
});

test('executeOutOfCore matches native DuckDB on multi-file CSV JOIN with qualified ORDER BY', async (t) => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ciq-ooc-order-by-'));
    const spillDir = path.join(tmpDir, 'spill');
    fs.mkdirSync(spillDir, { recursive: true });

    const ordersCsv = path.join(tmpDir, 'orders.csv').replace(/\\/g, '/');
    const itemsCsv = path.join(tmpDir, 'order_items.csv').replace(/\\/g, '/');

    fs.writeFileSync(ordersCsv, [
        'order_id,city,customer_id',
        '1,Mumbai,c1',
        '2,Mumbai,c2',
        '3,Delhi,c3',
        '4,Bengaluru,c4',
        '5,Bengaluru,c4',
        '6,Chennai,c5',
        '7,Hyderabad,c6',
        '8,,c7'
    ].join('\n'));

    fs.writeFileSync(itemsCsv, [
        'order_id,product_id,qty',
        '1,p1,2',
        '1,p2,1',
        '2,p1,1',
        '3,p3,4',
        '4,p1,1',
        '4,p4,2',
        '5,p4,1',
        '6,p5,3',
        '7,p6,1',
        '8,p7,1'
    ].join('\n'));

    const engine = createDuckDbRunner();
    t.after(async () => {
        await engine.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    await engine.runCmd(`CREATE TEMP TABLE orders AS SELECT * FROM read_csv_auto('${ordersCsv}')`);
    await engine.runCmd(`CREATE TEMP TABLE order_items AS SELECT * FROM read_csv_auto('${itemsCsv}')`);

    const exactFailedSql = `
        SELECT
            o.city,
            COUNT(DISTINCT o.order_id) AS total_orders,
            COUNT(DISTINCT oi.product_id) AS unique_products
        FROM orders o
        JOIN order_items oi ON o.order_id = oi.order_id
        GROUP BY o.city
        ORDER BY o.city
    `;

    assert.equal(shouldProactivelyStageOutOfCore(exactFailedSql, 1200), true);
    const nativeExact = normalizeRows(await engine.allCmd(exactFailedSql));
    const stagedExact = normalizeRows(await executeOutOfCore(engine.runCmd, engine.allCmd, exactFailedSql, spillDir));
    assert.deepEqual(stagedExact, nativeExact);

    const aliasedDescSql = `
        SELECT
            o.city AS order_city,
            COUNT(DISTINCT o.order_id) AS total_orders,
            COUNT(DISTINCT oi.product_id) AS unique_products
        FROM orders o
        JOIN order_items oi ON o.order_id = oi.order_id
        GROUP BY o.city
        ORDER BY o.city DESC NULLS LAST, total_orders DESC
    `;

    assert.equal(shouldProactivelyStageOutOfCore(aliasedDescSql, 1200), true);
    const nativeAliased = normalizeRows(await engine.allCmd(aliasedDescSql));
    const stagedAliased = normalizeRows(await executeOutOfCore(engine.runCmd, engine.allCmd, aliasedDescSql, spillDir));
    assert.deepEqual(stagedAliased, nativeAliased);
});
