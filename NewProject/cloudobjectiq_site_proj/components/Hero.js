"use client";
import Image from "next/image";
import Link from "next/link";

export default function Hero() {
  return (
    <section className="relative overflow-hidden bg-[#0b0f19] pt-16 pb-20 sm:pt-24 sm:pb-28">
      {/* Subtle radial glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[900px] h-[420px] rounded-full bg-indigo-500/10 blur-3xl"
      />

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-slate-900 border border-slate-800 text-xs font-medium text-indigo-300 mb-6">
            <span>Pre-Execution Query Cost Prediction for Data Lakes</span>
          </div>

          <h1 className="text-4xl sm:text-6xl font-bold tracking-tight text-slate-50 leading-[1.1]">
            Know what every data-lake query will cost before it runs.
          </h1>

          <p className="mt-6 text-lg sm:text-xl text-slate-300 leading-relaxed max-w-2xl mx-auto">
            Run SQL directly over Parquet, CSV, and ORC in Amazon S3, Azure ADLS/Blob, and MinIO—with predicted bytes scanned, latency, and USD cost before execution.
          </p>

          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-4">
            <a
              href="https://app.cloudobjectiq.com"
              className="w-full sm:w-auto px-7 py-3.5 text-sm font-semibold text-white bg-indigo-500 hover:bg-indigo-400 rounded-lg shadow-lg shadow-indigo-500/25 transition"
            >
              Try it free
            </a>
            <Link
              href="/contact"
              className="w-full sm:w-auto px-7 py-3.5 text-sm font-semibold text-slate-200 bg-slate-900 border border-slate-700 hover:bg-slate-800 rounded-lg transition"
            >
              Book demo
            </Link>
          </div>
          <p className="mt-3 text-xs text-slate-400">
            Upload a Parquet or CSV file to test cost prediction immediately—no cluster setup required.
          </p>
        </div>

        {/* Real dashboard screenshot + cost prediction strip */}
        <div className="mt-14 max-w-5xl mx-auto rounded-2xl border border-slate-800 bg-[#111827] shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 bg-slate-900/90 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-slate-600" />
              <span className="h-2.5 w-2.5 rounded-full bg-slate-600" />
              <span className="h-2.5 w-2.5 rounded-full bg-slate-600" />
              <span className="ml-2 text-xs text-slate-400 font-mono">app.cloudobjectiq.com</span>
            </div>
            <div className="hidden sm:flex items-center gap-4 text-xs">
              <span className="text-slate-400">
                Predicted Scan: <strong className="text-slate-100">142 MB</strong>
              </span>
              <span className="text-slate-400">
                Est. Cost: <strong className="text-emerald-400">$0.0007</strong>
              </span>
              <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                Columnar Pruning Active
              </span>
            </div>
          </div>
          <div className="relative w-full aspect-[16/9] bg-slate-950">
            <Image
              src="/demo_dark.png"
              alt="CloudObjectIQ query editor and pre-execution cost dashboard"
              fill
              className="object-cover object-top"
              priority
            />
          </div>
        </div>
      </div>
    </section>
  );
}
