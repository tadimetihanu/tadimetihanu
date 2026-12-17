import Link from "next/link";

export const metadata = {
  title: "Security – CloudObjectIQ",
  description:
    "How CloudObjectIQ protects cloud storage credentials, keeps data in your account, and supports self-hosted VPC deployment.",
};

export default function SecurityPage() {
  return (
    <div className="bg-[#0b0f19] text-slate-50 py-16 sm:py-24">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400 mb-3">
          Security &amp; Data Governance
        </p>
        <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-slate-50">
          Built for teams that cannot afford credential or data exposure
        </h1>
        <p className="mt-4 text-lg text-slate-300 leading-relaxed">
          Two questions come up in every technical review: how cloud credentials are stored, and whether your lake data ever leaves your account.
        </p>

        <div className="mt-12 space-y-6">
          <div className="p-6 sm:p-8 rounded-2xl bg-[#111827] border border-slate-800">
            <h2 className="text-xl font-semibold text-slate-50 mb-3">
              1. How cloud credentials are stored
            </h2>
            <ul className="space-y-2.5 text-sm sm:text-base text-slate-300 list-disc pl-5">
              <li>
                <strong>Encrypted at rest:</strong> Storage access keys, connection strings, and OAuth tokens are encrypted before persistence using your configured <code className="text-indigo-300">TOKEN_ENCRYPTION_KEY</code>.
              </li>
              <li>
                <strong>Scoped least-privilege access:</strong> Connect buckets using read-only IAM policies, scoped SAS tokens, or MinIO service accounts—write access is never required for cost prediction or SQL reads.
              </li>
              <li>
                <strong>Masked &amp; non-logged:</strong> Credentials are masked in UI responses and excluded from query telemetry and audit logs.
              </li>
            </ul>
          </div>

          <div className="p-6 sm:p-8 rounded-2xl bg-[#111827] border border-slate-800">
            <h2 className="text-xl font-semibold text-slate-50 mb-3">
              2. Does data leave your account?
            </h2>
            <ul className="space-y-2.5 text-sm sm:text-base text-slate-300 list-disc pl-5">
              <li>
                <strong>Zero-ETL direct reads:</strong> CloudObjectIQ reads only the Parquet/ORC/CSV byte ranges required by your SQL query—your datasets are never replicated into a third-party warehouse.
              </li>
              <li>
                <strong>No model training on your data:</strong> Query telemetry stores structural plan features (file count, format, filter/join counts) to improve cost estimates—not your underlying customer rows.
              </li>
              <li>
                <strong>Self-hosted VPC &amp; Kubernetes option:</strong> Deploy CloudObjectIQ via Docker, Kubernetes, or Azure Container Apps inside your own private network so neither credentials nor query bytes ever cross your VPC boundary.
              </li>
            </ul>
          </div>

          <div className="p-6 sm:p-8 rounded-2xl bg-[#111827] border border-slate-800">
            <h2 className="text-xl font-semibold text-slate-50 mb-3">
              3. Authentication &amp; Role-Based Access Control
            </h2>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              Every API request is authenticated via signed JWTs or Google/Microsoft SSO, rate-limited on login, and checked against target-level read/write/delete permissions before executing any scan.
            </p>
          </div>
        </div>

        <div className="mt-12 flex flex-col sm:flex-row gap-4">
          <a
            href="https://app.cloudobjectiq.com"
            className="px-6 py-3 text-sm font-semibold text-white bg-indigo-500 hover:bg-indigo-400 rounded-lg text-center transition"
          >
            Try it free
          </a>
          <Link
            href="/contact"
            className="px-6 py-3 text-sm font-medium text-slate-200 border border-slate-700 hover:bg-slate-800 rounded-lg text-center transition"
          >
            Schedule a security walkthrough
          </Link>
        </div>
      </div>
    </div>
  );
}
