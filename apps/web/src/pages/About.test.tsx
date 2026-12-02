// SPDX-License-Identifier: GPL-3.0-or-later
// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('vite-react-ssg', () => ({
  Head: () => null,
}));

import { FinHelpLayout } from '../layouts/FinHelpLayout';
import About from './About';

afterEach(cleanup);

describe('About page', () => {
  it('renders copy, acknowledgements, external links, hero image and Instagram link', () => {
    render(
      <MemoryRouter initialEntries={['/about']}>
        <Routes>
          <Route element={<FinHelpLayout />}>
            <Route path="/about" element={<About />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'About OpenFinShaper' })).toBeTruthy();
    expect(
      screen.getByText(/fin-specific fork of the excellent surfboard CAD tool/i),
    ).toBeTruthy();

    const openshaperLinks = screen.getAllByRole('link', { name: 'OpenShaper' });
    expect(openshaperLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of openshaperLinks) {
      expect(link.getAttribute('href')).toBe('https://openshaper.com');
    }

    expect(screen.getByRole('link', { name: 'Sanded.com.au' }).getAttribute('href')).toBe(
      'https://sanded.com.au',
    );
    expect(screen.getByRole('link', { name: 'Hanalei Fins' }).getAttribute('href')).toBe(
      'https://hanalei-fins.com',
    );
    expect(screen.getByRole('link', { name: 'GBOX' }).getAttribute('href')).toBe(
      'https://gbox-surf.com',
    );
    expect(screen.getByRole('link', { name: 'Marc in het Panhuis' }).getAttribute('href')).toBe(
      'https://www.linkedin.com/in/marcinhetpanhuis/',
    );
    expect(
      screen.getByRole('link', { name: 'Forsyth et al., Scientific Reports (2024)' }).getAttribute(
        'href',
      ),
    ).toBe('https://www.nature.com/articles/s41598-024-58387-y');
    const instagramLinks = screen.getAllByRole('link', { name: /openfinshaper on instagram/i });
    expect(instagramLinks).toHaveLength(2);
    for (const link of instagramLinks) {
      expect(link.getAttribute('href')).toBe('https://www.instagram.com/openfinshaper/');
    }
    expect(screen.getByRole('link', { name: /Buy me a coffee/i }).getAttribute('href')).toBe(
      'https://buymeacoffee.com/stephenfranklin',
    );

    const img = screen.getByRole('img', { name: /3D render of a surfboard fin/i });
    expect(img.getAttribute('src')).toBe('/images/about-fin.jpg');
  });
});
