import Link from 'next/link';
import { Logo } from './navbar';

export function Footer() {
  return (
    <footer className="mt-24 border-t border-line">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <Logo />
          <p className="mt-3 max-w-xs text-sm text-muted">
            Download media from authorized sources in the formats they genuinely offer. No accounts, no tracking, no DRM circumvention.
          </p>
        </div>
        <FooterCol title="Product" links={[['/', 'Analyze a link'], ['/downloads', 'Download Center'], ['/settings', 'Settings']]} />
        <FooterCol title="Learn" links={[['/about#platforms', 'Supported platforms'], ['/about#faq', 'FAQ'], ['/about#limitations', 'Limitations']]} />
        <FooterCol title="Trust" links={[['/about#privacy', 'Privacy'], ['/about#authorized-use', 'Authorized use']]} />
      </div>
      <div className="border-t border-line">
        <p className="mx-auto max-w-6xl px-4 py-5 text-xs text-muted sm:px-6">
          MediaFlow only processes media that platforms permit third parties to access. Respect creators&apos; rights and each source&apos;s license.
        </p>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: Array<[string, string]> }) {
  return (
    <div>
      <h4 className="mb-3 text-xs font-medium tracking-wide text-muted uppercase">{title}</h4>
      <ul className="space-y-2">
        {links.map(([href, label]) => (
          <li key={href}>
            <Link href={href} className="text-sm text-muted transition hover:text-fg">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
