// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * A bare frame for the site's text pages (help, about and privacy): the documentation
 * styles, and a slim bar back to the designer.
 */
import { Link, Outlet } from 'react-router-dom';
import { InstagramIcon } from '../components/marks';
import { BuyMeACoffee } from '../fin/BuyMeACoffee';
import { INSTAGRAM_URL } from '../seo/site';
import '../marketing.css';

export function FinHelpLayout() {
  return (
    <div className="marketing flex min-h-screen flex-col overflow-x-clip">
      <header className="sticky top-0 z-30 border-b border-border bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-5">
          <Link to="/fin" className="text-sm font-semibold text-foreground hover:opacity-90">
            OpenFinShaper
          </Link>
          <nav aria-label="Site navigation" className="flex items-center gap-3 sm:gap-4">
            <BuyMeACoffee />
            <Link
              to="/docs/fin-designer"
              className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Help
            </Link>
            <Link
              to="/about"
              className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              About
            </Link>
            <a
              href={INSTAGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="OpenFinShaper on Instagram (opens in a new tab)"
              className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <InstagramIcon className="h-4 w-4" />
            </a>
            <Link
              to="/fin"
              className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Back to OpenFinShaper
            </Link>
          </nav>
        </div>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
    </div>
  );
}
