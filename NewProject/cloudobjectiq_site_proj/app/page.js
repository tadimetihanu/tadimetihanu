import Link from "next/link";
import Hero from "../components/Hero";

export const metadata = {
  title: "CloudObjectIQ – Query Cost Prediction for Cloud Data Lakes",
  description:
    "Run SQL directly over Parquet, CSV, and ORC in S3, Azure ADLS/Blob, and MinIO with pre-execution scan and cost predictions.",
};

export default function Home() {
  return (
    <div className="bg-[#0b0f19] text-slate-50">
      <Hero />

      {/* Core Product Focus */}
      <section id="product" className="py-20 border-t border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-12">
            <h2 className="text-3xl font-bold tracking-tight text-slate-50">
              Built to stop surprise cloud scan bills
            </h2>
            <p className="mt-3 text-slate-400">
              One focused workflow: inspect object storage files, estimate scan cost before running SQL, and prune wasted bytes automatically.
            </p>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            <div className="p-6 rounded-2xl bg-[#111827] border border-slate-800">
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400 mb-2">
                01 · Pre-Execution Cost
              </p>
              <h3 className="text-lg font-semibold text-slate-50 mb-2">
                Predict scan volume &amp; USD burn
              </h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                See estimated bytes scanned, execution latency, confidence bounds, and projected on-demand cost before submitting a query.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-[#111827] border border-slate-800">
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400 mb-2">
                02 · Zero-ETL SQL
              </p>
              <h3 className="text-lg font-semibold text-slate-50 mb-2">
                Query S3, Azure &amp; MinIO directly
              </h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Join and filter Parquet, CSV, and ORC files right where they sit—without ingesting data into a separate proprietary warehouse.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-[#111827] border border-slate-800">
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400 mb-2">
                03 · Scan Optimization
              </p>
              <h3 className="text-lg font-semibold text-slate-50 mb-2">
                Fix expensive queries early
              </h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Flag full-table <code className="text-slate-200">SELECT *</code> scans, missing partition filters, and uncompressed CSV tables before they hit production budgets.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Optimization Impact Example */}
      <section id="benchmarks" className="py-20 border-t border-slate-800/80 bg-slate-950/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-12">
            <h2 className="text-3xl font-bold tracking-tight text-slate-50">
              Cut wasted lake scans before execution
            </h2>
            <p className="mt-3 text-slate-400">
              Based on CloudObjectIQ&apos;s optimizer rules, replacing wildcard reads and unfiltered scans with columnar projection and partition predicates reduces scanned bytes by up to <strong className="text-slate-200">85%</strong> (projection pruning) and <strong className="text-slate-200">50–95%</strong> (partition filtering).
            </p>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <div className="p-6 rounded-2xl bg-[#111827] border border-slate-800">
              <div className="flex items-center justify-between mb-4">
                <span className="text-xs font-semibold uppercase tracking-wider text-rose-400">
                  Unoptimized Query
                </span>
                <span className="text-xs px-2.5 py-1 rounded bg-rose-500/10 text-rose-300 border border-rose-500/20">
                  Full Table Scan Warning
                </span>
              </div>
              <pre className="p-4 rounded-xl bg-[#0b0f19] border border-slate-800 text-xs sm:text-sm text-slate-300 overflow-x-auto font-mono">
{`SELECT *
FROM 's3://datalake/orders/*.parquet';`}
              </pre>
              <p className="mt-4 text-sm text-slate-400">
                Reads every column and every partition file—triggering pre-execution warnings for wildcard projection and missing <code className="text-slate-200">WHERE</code> filters.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-[#111827] border border-indigo-500/40">
              <div className="flex items-center justify-between mb-4">
                <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                  Pruned &amp; Filtered Query
                </span>
                <span className="text-xs px-2.5 py-1 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                  Up to 85% Less Data Scanned
                </span>
              </div>
              <pre className="p-4 rounded-xl bg-[#0b0f19] border border-slate-800 text-xs sm:text-sm text-slate-200 overflow-x-auto font-mono">
{`SELECT region, SUM(amount)
FROM 's3://datalake/orders/*.parquet'
WHERE order_date >= '2026-01-01'
GROUP BY region;`}
              </pre>
              <p className="mt-4 text-sm text-slate-400">
                Columnar projection + Parquet row-group skipping read only the needed columns and date partitions, slashing scan bytes and query cost.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Enterprise Security Summary */}
      <section id="security" className="py-20 border-t border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8 p-8 sm:p-10 rounded-2xl bg-[#111827] border border-slate-800">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400 mb-2">
              Enterprise Security &amp; Deployment
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-50">
              Your credentials stay encrypted. Your data stays in your cloud.
            </h2>
            <p className="mt-3 text-sm sm:text-base text-slate-400 leading-relaxed">
              Storage keys and OAuth tokens are encrypted at rest, queries execute via direct object-store reads without copying data into external warehouses, and you can self-host inside your own VPC or Kubernetes cluster.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 shrink-0">
            <Link
              href="/security"
              className="px-5 py-3 text-sm font-semibold text-white bg-indigo-500 hover:bg-indigo-400 rounded-lg transition text-center"
            >
              Read Security Architecture
            </Link>
            <Link
              href="/contact"
              className="px-5 py-3 text-sm font-medium text-slate-200 border border-slate-700 hover:bg-slate-800 rounded-lg transition text-center"
            >
              Book demo
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
