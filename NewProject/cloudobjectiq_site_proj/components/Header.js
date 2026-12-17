"use client";
import { useState } from "react";
import Link from "next/link";

const MENU_ITEMS = [
  { href: "/#product", label: "Product" },
  { href: "/#benchmarks", label: "Benchmarks" },
  { href: "/security", label: "Security" },
  { href: "/demo", label: "Demo" },
  { href: "/pricing", label: "Pricing" },
];

export default function Header() {
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 bg-[#0b0f19]/85 backdrop-blur-md border-b border-slate-800/80">
      <nav className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between h-16">
        <Link href="/" className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-50">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500 text-sm font-black text-white">
            Q
          </span>
          <span>CloudObjectIQ</span>
        </Link>

        {/* Desktop navigation: 5 focused links */}
        <div className="hidden md:flex items-center gap-7">
          {MENU_ITEMS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="text-sm font-medium text-slate-300 hover:text-white transition-colors"
            >
              {item.label}
            </Link>
          ))}
        </div>

        {/* Desktop CTAs: 1 secondary + 1 primary */}
        <div className="hidden md:flex items-center gap-3">
          <Link
            href="/contact"
            className="px-4 py-2 text-sm font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800/70 transition"
          >
            Book demo
          </Link>
          <a
            href="https://app.cloudobjectiq.com"
            className="px-4 py-2 text-sm font-semibold text-white bg-indigo-500 hover:bg-indigo-400 rounded-lg shadow-sm shadow-indigo-500/25 transition"
          >
            Try it free
          </a>
        </div>

        {/* Mobile menu button */}
        <button
          className="md:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition"
          onClick={() => setOpen(!open)}
          aria-label="Toggle menu"
        >
          <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            {open ? (
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            ) : (
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            )}
          </svg>
        </button>
      </nav>

      {/* Mobile menu */}
      {open && (
        <div className="md:hidden border-t border-slate-800 bg-[#0b0f19] px-4 py-4 space-y-3">
          {MENU_ITEMS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="block py-1.5 text-sm font-medium text-slate-300 hover:text-white"
              onClick={() => setOpen(false)}
            >
              {item.label}
            </Link>
          ))}
          <div className="pt-3 border-t border-slate-800 flex flex-col gap-2">
            <a
              href="https://app.cloudobjectiq.com"
              className="w-full text-center px-4 py-2.5 text-sm font-semibold text-white bg-indigo-500 hover:bg-indigo-400 rounded-lg"
              onClick={() => setOpen(false)}
            >
              Try it free
            </a>
            <Link
              href="/contact"
              className="w-full text-center px-4 py-2.5 text-sm font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800"
              onClick={() => setOpen(false)}
            >
              Book demo
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
