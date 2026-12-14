import React from 'react';

const LINKS = [
  { href: 'https://zenstudios.io/#way', label: 'About' },
  { href: 'https://zenstudios.io/privacy', label: 'Privacy' },
  { href: 'https://zenstudios.io/contact?app=Functional+Family', label: 'Contact' },
  { href: 'https://zenstudios.io/support', label: 'Support Us', strong: true },
];

/** Standard Zen Studios footer, shared by every app. */
export const Footer: React.FC<{ className?: string }> = ({ className = '' }) => (
  <footer className={`border-t border-slate-200 bg-white/80 px-4 pt-4 pb-5 ${className}`}>
    <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
      <span className="font-semibold text-slate-500">© Zen Studios</span>
      <nav aria-label="Zen Studios">
        <ul className="flex items-center gap-5">
          {LINKS.map((l) => (
            <li key={l.label}>
              <a
                href={l.href}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex min-h-[24px] items-center font-semibold underline-offset-4 hover:underline ${
                  l.strong ? 'text-amber-700 hover:text-amber-900' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {l.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  </footer>
);
