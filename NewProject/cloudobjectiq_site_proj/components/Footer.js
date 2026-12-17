import Link from "next/link";

export default function Footer() {
  return (
    <footer className="border-t border-slate-800/80 bg-[#0b0f19] py-10 mt-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-slate-400">
        <div className="flex items-center gap-2 font-semibold text-slate-200">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded bg-indigo-500 text-xs font-black text-white">
            Q
          </span>
          <span>CloudObjectIQ</span>
          <span className="text-slate-500 font-normal ml-2">
            &copy; {new Date().getFullYear()} CloudObjectIQ. All rights reserved.
          </span>
        </div>
        <div className="flex items-center gap-6">
          <Link href="/security" className="hover:text-white transition">Security</Link>
          <Link href="/demo" className="hover:text-white transition">Demo</Link>
          <Link href="/pricing" className="hover:text-white transition">Pricing</Link>
          <Link href="/contact" className="hover:text-white transition">Contact</Link>
        </div>
      </div>
    </footer>
  );
}
