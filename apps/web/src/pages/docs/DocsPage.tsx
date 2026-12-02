// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Shared shell for the `/docs` pages: hero, sibling navigation, and the prose
 * styling the guide pages already use.
 *
 * Reference documentation, not marketing — these pages answer "what does this do"
 * for someone already in the editor, so they are deliberately terse and have no
 * calls to action. They are prerendered like every other route and precached by
 * the service worker, so they stay readable with no connection (see
 * docs/design/offline.md).
 */
import type { ReactNode } from 'react';
import { ArticleHero, Container, Toc } from '../../components/content';
import { Seo } from '../../seo/Seo';

export type DocsRoute = '/docs/fin-designer';

export interface DocsPageProps {
  route: DocsRoute;
  title: string;
  lede: string;
  /** In-page anchors. Ids must match the `<Section>` ids used below. */
  toc?: { id: string; label: string }[];
  /** Kept for compatibility; standalone fin help has no sibling docs list. */
  siblings?: boolean;
  /** Shown above the first section: a notice for readers. */
  notice?: ReactNode;
  children: ReactNode;
}

/** A titled documentation section with a stable anchor. */
export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="mt-14 scroll-mt-24 first:mt-0">
      <h2 className="font-display text-2xl">{title}</h2>
      <div className="mt-4 space-y-4 leading-relaxed text-muted-foreground [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4">
        {children}
      </div>
    </section>
  );
}

/** Definition row — the workhorse for "this control does this". */
export function Term({ name, children }: { name: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-1 border-t border-border py-3 sm:grid-cols-[minmax(0,14rem)_1fr] sm:gap-4">
      <dt className="font-medium text-foreground">{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function Terms({ children }: { children: ReactNode }) {
  return <dl className="mt-2">{children}</dl>;
}

/** Framed screenshot or illustration with an optional plain-English caption. */
export function HelpFigure({
  src,
  alt,
  caption,
}: {
  src: string;
  alt: string;
  caption?: string;
}) {
  return (
    <figure className="my-6 overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <img src={src} alt={alt} loading="lazy" className="block h-auto w-full" />
      {caption && (
        <figcaption className="border-t border-border px-4 py-2.5 text-xs leading-relaxed text-muted-foreground">
          {caption}
        </figcaption>
      )}
    </figure>
  );
}

export function DocsPage({ route, title, lede, toc, notice, children }: DocsPageProps) {
  return (
    <>
      <Seo title={title} description={lede} path={route} />
      <ArticleHero eyebrow="Documentation" title={title} lede={lede} />
      <Container className="grid gap-12 py-12 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <aside className="lg:sticky lg:top-24 lg:self-start">
          {toc && toc.length > 0 && <Toc items={toc} />}
        </aside>
        <article className="min-w-0 max-w-3xl">
          {notice}
          {children}
        </article>
      </Container>
    </>
  );
}
