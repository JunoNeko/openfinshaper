// SPDX-License-Identifier: GPL-3.0-or-later
import { ArticleHero, Container } from '../components/content';
import { InstagramIcon } from '../components/marks';
import { Seo } from '../seo/Seo';
import { INSTAGRAM_URL, OPENSHAPER_URL } from '../seo/site';

const SANDED_URL = 'https://sanded.com.au';
const HANALEI_FINS_URL = 'https://hanalei-fins.com';
const GBOX_URL = 'https://gbox-surf.com';
const MARC_URL = 'https://www.linkedin.com/in/marcinhetpanhuis/';
const FORSYTH_PAPER_URL = 'https://www.nature.com/articles/s41598-024-58387-y';

export default function About() {
  return (
    <>
      <Seo
        title="About"
        path="/about"
        description="About OpenFinShaper — a free, open-source surf fin CAD tool forked from OpenShaper, with acknowledgements and research references."
      />

      <ArticleHero
        eyebrow="About"
        title="About OpenFinShaper"
        lede="Free, open-source surf fin CAD built in the browser."
      />

      <Container className="py-12 pb-20 sm:py-16 sm:pb-24">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(280px,420px)] lg:items-start lg:gap-12">
          <div className="reveal min-w-0">
            <div className="prose-shaper">
              <p className="text-lg leading-relaxed text-foreground">
                OpenFinShaper is a fin CAD tool that started as a fin-specific fork of the excellent
                surfboard CAD tool —{' '}
                <a href={OPENSHAPER_URL} target="_blank" rel="noopener noreferrer">
                  OpenShaper
                </a>
                .
              </p>

              <h2>Acknowledgements</h2>
              <ul>
                <li>
                  <strong>Jared Gibson</strong> — for{' '}
                  <a href={OPENSHAPER_URL} target="_blank" rel="noopener noreferrer">
                    OpenShaper
                  </a>
                  .
                </li>
                <li>
                  <strong>John Dowse</strong> of{' '}
                  <a href={SANDED_URL} target="_blank" rel="noopener noreferrer">
                    Sanded.com.au
                  </a>
                  . John has been pioneering new materials and methods — a genuine innovator.
                </li>
                <li>
                  <strong>Robin Mair</strong> of{' '}
                  <a href={HANALEI_FINS_URL} target="_blank" rel="noopener noreferrer">
                    Hanalei Fins
                  </a>{' '}
                  /{' '}
                  <a href={GBOX_URL} target="_blank" rel="noopener noreferrer">
                    GBOX
                  </a>
                  . His input lifted the quality of this app immeasurably.
                </li>
                <li>
                  <strong>
                    <a href={MARC_URL} target="_blank" rel="noopener noreferrer">
                      Marc in het Panhuis
                    </a>
                  </strong>
                  . His team&apos;s work in flex was used to create the Flex / Stiffness tool,
                  specifically this paper:{' '}
                  <a href={FORSYTH_PAPER_URL} target="_blank" rel="noopener noreferrer">
                    Forsyth et al., Scientific Reports (2024)
                  </a>
                  .
                </li>
              </ul>
            </div>

            <div className="mt-10 flex flex-wrap items-center gap-4 border-t border-border pt-6">
              <a
                href={INSTAGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2.5 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:border-primary/60 hover:bg-muted"
              >
                <InstagramIcon className="h-4 w-4 text-primary" />
                <span>Follow @openfinshaper on Instagram</span>
              </a>
            </div>
          </div>

          <figure className="reveal lg:sticky lg:top-24">
            <div className="crop-frame glow-ocean overflow-hidden rounded-2xl border border-border bg-[#0b1526]">
              <img
                src="/images/about-fin.jpg"
                alt="3D render of a surfboard fin designed in OpenFinShaper"
                width={895}
                height={961}
                className="block h-auto w-full"
              />
            </div>
          </figure>
        </div>
      </Container>
    </>
  );
}
