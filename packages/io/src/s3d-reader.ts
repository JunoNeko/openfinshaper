/**
 * Reader for the Shape3d `.s3d` XML board format.
 *
 * Ported from `board.readers.S3dReader` (Java):
 *   - `loadFile(BezierBoard, String)`          lines 33–219
 *   - `readBezierAndGuidePoints(...)` lines 221–353
 *
 * The format is an XML document rooted at `<Shape3d_design>` containing a
 * `<Board>` child. The board geometry is stored as 3-D Bezier splines with
 * separate Control_points / Tangents_1 / Tangents_2 Polygone3d lists. Each
 * Point3d has `<x>`, `<y>`, `<z>` children. Index 0 in each list is a
 * "symmetry point" that the Java reader discards; real knots start at index 1.
 *
 * Plane projections (S3dReader.java lines 258–286):
 *   Outline  XY:  end=(cx,cy),  prev=(t1x,t1y),  next=(t2x,t2y)
 *   Bottom   XZ:  end=(cx,cz),  prev=(t1x,t1z),  next=(t2x,t2z)
 *   Deck     XZ:  same
 *   Sections YZ:  end=(cy,cz),  prev=(t1y,t1z),  next=(t2y,t2z)
 *
 * Cross-section position: `Control_points/Polygone3d/Point3d[1].x`
 * (S3dReader.java line 145–148 — Point3d at list-index 1, the first real
 * data point's x coordinate).
 *
 * After all sections are parsed (S3dReader.java lines 166–181):
 *   1. First section position → 0.2
 *   2. Last section position  → length − 0.2
 *   3. Dummy tail section (single zero-knot) prepended at position 0.0
 *   4. Dummy nose section (single zero-knot) appended at position = length
 *
 * Internal units are centimetres. Shape3d files store centimetres directly
 * (the Java reader applies no unit conversion).
 *
 * No DOM dependency: uses a minimal regex-based tolerant XML extractor so
 * this module remains pure (runs in Node tests without a browser).
 */

import {
  bestFit,
  board,
  crossSection,
  DEFAULT_SWALLOW_WALL,
  defaultFinConfig,
  getWidthAtPos,
  knot,
  noFins,
  splineFromKnots,
  valueAt,
  type BezierBoard,
  type BottomChannel,
  type CrossSection,
  type FinConfig,
  type FinSetup,
  type FinSystem,
  type Knot,
  type SwallowWall,
  type Vec2,
} from '@openshaper/kernel';
import { vec2 } from '@openshaper/kernel';
import type { ImportWarning } from './import-warning';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface ParsedS3d {
  readonly board: BezierBoard;
  /** Selected scalar fields from the Board element. */
  readonly metadata?: {
    model?: string;
    designer?: string;
    comments?: string;
  };
  /** Non-fatal issues (e.g. missing Deck — synthetic curve generated). */
  readonly warnings: ImportWarning[];
}

/** `.s3dx` shares the parsed shape of `.s3d`. */
export type ParsedS3dx = ParsedS3d;

// ---------------------------------------------------------------------------
// Error
// ---------------------------------------------------------------------------

class S3dParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'S3dParseError';
  }
}

// ---------------------------------------------------------------------------
// Minimal tolerant XML parser
//
// We need to extract named child elements and their text content without a
// DOM. The strategy:
//   - Strip XML comments first.
//   - `getChildText(xml, tag)` — returns the trimmed text of the first
//     occurrence of <tag>…</tag>, or null.
//   - `getChildElement(xml, tag)` — returns the raw inner content of the
//     first <tag>…</tag> element.
//   - `getAllChildElements(xml, tag)` — returns all inner contents of every
//     <tag>…</tag> element in document order (handles nested elements).
// ---------------------------------------------------------------------------

const stripComments = (xml: string): string => xml.replace(/<!--[\s\S]*?-->/g, '');

/**
 * `<tag …>inner</tag>` with the inner content captured, non-greedy. Tag names are
 * escaped defensively (Shape3d tags are plain alphanumerics + underscore). A fresh
 * RegExp per call: the `g` variant is stateful (`lastIndex`), so it is not cached.
 */
const tagRe = (tag: string, flags: string): RegExp => {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`<${escaped}[^>]*>([\\s\\S]*?)<\\/${escaped}>`, flags);
};

/**
 * Returns the trimmed inner text content of the FIRST occurrence of `<tag>`
 * in `xml`. Returns null if the tag is absent.
 *
 * The regex matches non-greedy content that does NOT itself contain the same
 * opening tag, so it handles sibling elements but not deeply nested same-name
 * elements. For the Shape3d format's simple structure this is sufficient.
 */
const getChildText = (xml: string, tag: string): string | null => {
  const inner = getChildElement(xml, tag);
  return inner === null ? null : xmlText(inner).trim();
};

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/**
 * Element text as the XML means it: CDATA sections unwrapped verbatim, and the
 * five named entities plus numeric references decoded everywhere else. Without
 * this a designer called "Smith & Sons" came through as "Smith &amp; Sons".
 */
export const xmlText = (raw: string): string =>
  raw
    .split(/(<!\[CDATA\[[\s\S]*?\]\]>)/)
    .map((part) =>
      part.startsWith('<![CDATA[')
        ? part.slice(9, -3)
        : part.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, ref: string) => {
            if (ref[0] === '#') {
              const code =
                ref[1] === 'x' || ref[1] === 'X'
                  ? parseInt(ref.slice(2), 16)
                  : Number(ref.slice(1));
              return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : m;
            }
            return ENTITIES[ref.toLowerCase()] ?? m;
          }),
    )
    .join('');

/**
 * Bytes of an XML document as text, in the encoding its declaration names
 * (`<?xml version="1.0" encoding="ISO-8859-1"?>`), UTF-8 when there is none or the
 * label is unknown. Shape3d files from Windows tools are often latin1.
 */
export const decodeXmlBytes = (bytes: Uint8Array): string => {
  let head = '';
  for (let i = 0; i < Math.min(bytes.length, 200); i++) head += String.fromCharCode(bytes[i]!);
  const label = /^\s*<\?xml[^>]*\bencoding\s*=\s*["']([^"']+)["']/i.exec(head)?.[1];
  if (label) {
    try {
      return new TextDecoder(label).decode(bytes);
    } catch {
      // Unknown label: fall through to UTF-8.
    }
  }
  return new TextDecoder('utf-8').decode(bytes);
};

/**
 * Returns the raw inner content (between open and close tags) of the FIRST
 * `<tag>` element found in `xml`, or null if absent. This is used when the
 * content is itself XML that we want to parse further.
 */
const getChildElement = (xml: string, tag: string): string | null => {
  const m = xml.match(tagRe(tag, 'i'));
  return m ? m[1]! : null;
};

/**
 * Returns inner contents of ALL occurrences of `<tag>` in `xml`, in
 * document order. Non-greedy — suitable for flat lists like Point3d children.
 */
const getAllChildElements = (xml: string, tag: string): string[] => {
  const re = tagRe(tag, 'gi');
  const results: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    results.push(m[1]!);
  }
  return results;
};

// ---------------------------------------------------------------------------
// Point3d extraction
// ---------------------------------------------------------------------------

interface Point3d {
  x: number;
  y: number;
  z: number;
}

const parsePoint3d = (inner: string): Point3d => {
  const xStr = getChildText(inner, 'x');
  const yStr = getChildText(inner, 'y');
  const zStr = getChildText(inner, 'z');
  const x = xStr !== null ? Number(xStr) : NaN;
  const y = yStr !== null ? Number(yStr) : NaN;
  const z = zStr !== null ? Number(zStr) : NaN;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    throw new S3dParseError(`Point3d has non-finite coordinates: x=${xStr} y=${yStr} z=${zStr}`);
  }
  return { x, y, z };
};

/**
 * Extract an ordered list of Point3d objects from a Polygone3d inner XML.
 * Returns them in document order (index 0 = symmetry dummy, 1..N = real data).
 */
const parsePolygone3d = (polygoneXml: string): Point3d[] => {
  const ptInners = getAllChildElements(polygoneXml, 'Point3d');
  return ptInners.map(parsePoint3d);
};

// ---------------------------------------------------------------------------
// Plane-projection constants (S3dReader.java lines 27–29)
// ---------------------------------------------------------------------------

const PLANE_XY = 0; // Outline
const PLANE_XZ = 1; // Bottom / Deck
const PLANE_YZ = 2; // Cross-sections

// ---------------------------------------------------------------------------
// readBezierAndGuidePoints (S3dReader.java lines 221–353)
// ---------------------------------------------------------------------------

/**
 * Parse a `<Bezier3d>` element, projecting 3-D points onto the chosen plane
 * and building kernel Knots. Guide points are parsed but discarded (not part
 * of the kernel board model). Returns knots in document order (symmetry dummy
 * at index 0 excluded — the Java loop runs `for (int i=1; i < nrOfPoints+1)`.
 */
const readBezierKnots = (bezierXml: string, plane: number): Knot[] => {
  const ctrlXml = getChildElement(bezierXml, 'Control_points');
  const tan1Xml = getChildElement(bezierXml, 'Tangents_1');
  const tan2Xml = getChildElement(bezierXml, 'Tangents_2');

  if (!ctrlXml || !tan1Xml || !tan2Xml) {
    throw new S3dParseError('Bezier3d is missing Control_points, Tangents_1, or Tangents_2');
  }

  const ctrlPoly = getChildElement(ctrlXml, 'Polygone3d');
  const tan1Poly = getChildElement(tan1Xml, 'Polygone3d');
  const tan2Poly = getChildElement(tan2Xml, 'Polygone3d');

  if (!ctrlPoly || !tan1Poly || !tan2Poly) {
    throw new S3dParseError('Bezier3d Polygone3d element missing');
  }

  const nbStr = getChildText(ctrlPoly, 'Nb_of_points');
  if (nbStr === null) {
    throw new S3dParseError('Nb_of_points missing from Polygone3d');
  }
  const nrOfPoints = parseInt(nbStr, 10);
  if (!Number.isFinite(nrOfPoints) || nrOfPoints < 0) {
    throw new S3dParseError(`Invalid Nb_of_points: ${nbStr}`);
  }

  const ctrlPts = parsePolygone3d(ctrlPoly);
  const tan1Pts = parsePolygone3d(tan1Poly);
  const tan2Pts = parsePolygone3d(tan2Poly);

  // Java: "Disregard first as it's the symmetry point" → loop starts at i=1.
  // Java: for (int i = 1; i < nrOfPoints + 1; i++)
  const knots: Knot[] = [];
  for (let i = 1; i <= nrOfPoints; i++) {
    const cp = ctrlPts[i];
    const t1 = tan1Pts[i];
    const t2 = tan2Pts[i];

    if (!cp || !t1 || !t2) {
      throw new S3dParseError(
        `Point3d index ${i} missing from Control_points/Tangents_1/Tangents_2`,
      );
    }

    // Plane projection (S3dReader.java lines 258–286)
    let p1x: number, p1y: number; // end
    let p2x: number, p2y: number; // tangentToPrev (Tangents_1)
    let p3x: number, p3y: number; // tangentToNext (Tangents_2)

    switch (plane) {
      case PLANE_XY:
        p1x = cp.x;
        p1y = cp.y;
        p2x = t1.x;
        p2y = t1.y;
        p3x = t2.x;
        p3y = t2.y;
        break;
      case PLANE_XZ:
        p1x = cp.x;
        p1y = cp.z;
        p2x = t1.x;
        p2y = t1.z;
        p3x = t2.x;
        p3y = t2.z;
        break;
      case PLANE_YZ:
      default:
        p1x = cp.y;
        p1y = cp.z;
        p2x = t1.y;
        p2y = t1.z;
        p3x = t2.y;
        p3y = t2.z;
        break;
    }

    // Tangent type: 0 → discontinuous, else → continuous
    // (S3dReader.java lines 293–303)
    const typeTag = `Tangent_type_point_${i - 1}`;
    const typeStr = getChildText(bezierXml, typeTag);
    const typeVal = typeStr !== null ? parseInt(typeStr.trim(), 10) : 1;
    const continuous = typeVal !== 0;

    knots.push(knot(vec2(p1x, p1y), vec2(p2x, p2y), vec2(p3x, p3y), continuous, false));
  }

  return knots;
};

// ---------------------------------------------------------------------------
// Outline post-processing (S3dReader.java lines 56–76)
//
// If the first or last outline control point's half-width (y) > 1.0, the Java
// inserts a sharpened end-cap knot to close the nose/tail to y=0. We replicate
// this so tails/noses with blunt outlines snap cleanly.
// ---------------------------------------------------------------------------

const postProcessOutlineKnots = (knots: Knot[]): Knot[] => {
  let result = [...knots];

  // First knot: if end.y > 1.0, set tangent and prepend a zero-y knot.
  // Java lines 56–63:
  //   controlPoint(0).setContinous(false)
  //   controlPoint(0).getPoints()[1].y = controlPoint(0).getPoints()[0].y * 2/3   (tangentToPrev)
  //   prepend a new BezierKnot with points[2].y = controlPoint(0).getPoints()[0].y / 3
  if (result.length > 0 && result[0]!.end.y > 1.0) {
    const first = result[0]!;
    // Java sets getPoints()[1].y = end.y * 2/3 — getPoints()[1] is tangentToPrev
    const newFirst = knot(
      first.end,
      vec2(first.tangentToPrev.x, first.end.y * (2 / 3)), // tangentToPrev.y = end.y * 2/3
      first.tangentToNext,
      false,
      first.other,
    );
    const prepended = knot(vec2(0, 0), vec2(0, 0), vec2(0, first.end.y / 3), true, false);
    result = [prepended, newFirst, ...result.slice(1)];
  }

  // Last knot: if end.y > 1.0, set tangent and append a zero-y knot.
  // Java lines 65–76:
  //   last.setContinous(false)
  //   last.getPoints()[2].x = last.getPoints()[0].x                         (tangentToNext.x)
  //   last.getPoints()[2].y = last.getPoints()[0].y * 2/3                   (tangentToNext.y)
  //   append new BezierKnot with points[0].x = last.end.x,
  //     points[1].x = same x, points[1].y = last.end.y / 3, points[2].x = same x
  const lastIdx = result.length - 1;
  if (lastIdx >= 0 && result[lastIdx]!.end.y > 1.0) {
    const last = result[lastIdx]!;
    const newLast = knot(
      last.end,
      last.tangentToPrev,
      vec2(last.end.x, last.end.y * (2 / 3)),
      false,
      last.other,
    );
    const appended = knot(
      vec2(last.end.x, 0),
      vec2(last.end.x, last.end.y / 3),
      vec2(last.end.x, 0),
      true,
      false,
    );
    result = [...result.slice(0, lastIdx), newLast, appended];
  }

  return result;
};

// ---------------------------------------------------------------------------
// Deck fallback (S3dReader.java lines 79–125)
//
// When the `<Deck>` element is absent, the Java builds a synthetic 3-knot deck
// from the bottom endpoints and a computed maximum thickness. We replicate the
// same formula (S3dReader.java lines 89–126) so import succeeds with a warning.
// ---------------------------------------------------------------------------

const INCH_CM = 2.54; // UnitUtils.INCH

const buildSyntheticDeck = (bottomKnots: Knot[], length: number): Knot[] => {
  // Java lines 89–125 (simplified):
  // clone bottom[0], shift y up 1.5, set tangentToNext.x=20, tangentToNext.y -= 0.5
  // middle knot at length/2 with y = thickness formula
  // clone bottom[last], shift y up 1.5, adjust tangents
  // Then at lines 117–125 prepend/append bottom endpoints to the deck too.

  const b0 = bottomKnots[0]!;
  const bLast = bottomKnots[bottomKnots.length - 1]!;

  // Synthetic thickness: ((length/(12*INCH_CM) - 5) / 4 * 1) + 2.125*INCH_CM
  const thickness = ((length / (12 * INCH_CM) - 5) / 4) * 1 + 2.125 * INCH_CM;

  const kFirst = knot(
    vec2(b0.end.x, b0.end.y + 1.5),
    vec2(b0.tangentToPrev.x, b0.tangentToPrev.y),
    vec2(20, b0.end.y + 1.5 - 0.5),
    false,
    false,
  );
  const kMid = knot(
    vec2(length / 2, thickness),
    vec2(length / 2 - 50, thickness),
    vec2(length / 2 + 50, thickness),
    true,
    false,
  );
  // Java: clone bottom[last], then:
  //   getPoints()[0].y += 1.5                                     (end.y)
  //   getPoints()[1].y += getPoints()[0].y / 2                    (tangentToPrev.y += newEnd.y / 2)
  //   getPoints()[2].x = getPoints()[0].x                         (tangentToNext.x = end.x)
  //   getPoints()[2].y += 0.8                                     (tangentToNext.y += 0.8)
  const kLast = knot(
    vec2(bLast.end.x, bLast.end.y + 1.5),
    vec2(bLast.tangentToPrev.x, bLast.tangentToPrev.y + (bLast.end.y + 1.5) / 2),
    vec2(bLast.end.x, bLast.tangentToNext.y + 0.8),
    false,
    false,
  );

  // Add bottom endpoints (lines 117–125)
  const deckFirst = knot(
    vec2(b0.end.x, b0.end.y),
    vec2(b0.end.x, b0.end.y),
    vec2(0, (kFirst.end.y - b0.end.y) / 2 + b0.end.y),
    b0.continuous,
    b0.other,
  );
  const deckLast = knot(
    vec2(bLast.end.x, bLast.end.y),
    vec2(bLast.end.x, (kLast.end.y - bLast.end.y) / 2 + bLast.end.y),
    vec2(bLast.end.x, bLast.end.y),
    bLast.continuous,
    bLast.other,
  );

  return [deckFirst, kFirst, kMid, kLast, deckLast];
};

// ---------------------------------------------------------------------------
// Deck endpoint injection (S3dReader.java lines 117–125)
//
// After reading the real deck (or building the synthetic one), the Java prepends
// and appends bottom endpoint clones with adjusted tangentToNext/tangentToPrev:
//   prepend: clone of bottom[0] with tangentToNext.x=0,
//            tangentToNext.y = (deck[0].end.y - bottom[0].end.y)/2 + bottom[0].end.y
//   append:  clone of bottom[last] with tangentToPrev.x = bottom[last].end.x,
//            tangentToPrev.y = (deck[last].end.y - bottom[last].end.y)/2 + bottom[last].end.y
// ---------------------------------------------------------------------------

const injectDeckEndpoints = (deckKnots: Knot[], bottomKnots: Knot[]): Knot[] => {
  const b0 = bottomKnots[0]!;
  const bLast = bottomKnots[bottomKnots.length - 1]!;
  const d0 = deckKnots[0]!;
  const dLast = deckKnots[deckKnots.length - 1]!;

  const prepended = knot(
    b0.end,
    b0.tangentToPrev,
    vec2(b0.end.x, (d0.end.y - b0.end.y) / 2 + b0.end.y),
    false,
    b0.other,
  );
  const appended = knot(
    bLast.end,
    vec2(bLast.end.x, (dLast.end.y - bLast.end.y) / 2 + bLast.end.y),
    bLast.tangentToNext,
    false,
    bLast.other,
  );

  // Point the outer cap handles cleanly toward the injected bottom endpoints so a
  // reflected deck tangent never overshoots upward above the nose or tail tip.
  const firstMidY = (d0.end.y + b0.end.y) / 2;
  const lastMidY = (dLast.end.y + bLast.end.y) / 2;
  if (deckKnots.length === 1) {
    const only = knot(
      d0.end,
      vec2(d0.end.x, firstMidY),
      vec2(d0.end.x, lastMidY),
      false,
      d0.other,
    );
    return [prepended, only, appended];
  }
  const fixedFirst = knot(
    d0.end,
    vec2(d0.end.x, firstMidY),
    d0.tangentToNext,
    false,
    d0.other,
  );
  const fixedLast = knot(
    dLast.end,
    dLast.tangentToPrev,
    vec2(dLast.end.x, lastMidY),
    false,
    dLast.other,
  );

  return [prepended, fixedFirst, ...deckKnots.slice(1, -1), fixedLast, appended];
};

// ---------------------------------------------------------------------------
// Cross-section normalisation (S3dReader.java lines 155–163 + asymmetric guard)
//
// Shifts the section vertically so the bottom centerline is at z=0, and laterally
// so the inner centerline knot sits at y=0 (asymmetric Shape3d files store a
// laterally shifted stringer with negative y that would otherwise blow up
// OpenShaper's symmetric half-section lofting).
// ---------------------------------------------------------------------------

const normaliseSection = (knots: Knot[]): Knot[] => {
  if (knots.length === 0) return knots;
  const dy0 = knots[0]!.end.x;
  const dz0 = knots[0]!.end.y;
  if (dy0 === 0 && dz0 === 0) return knots;
  return knots.map((k) =>
    knot(
      vec2(Math.max(0, k.end.x - dy0), k.end.y - dz0),
      vec2(Math.max(0, k.tangentToPrev.x - dy0), k.tangentToPrev.y - dz0),
      vec2(Math.max(0, k.tangentToNext.x - dy0), k.tangentToNext.y - dz0),
      k.continuous,
      k.other,
    ),
  );
};

/** Lateral span (half-width, cm) of a normalised cross-section. */
const sectionHalfWidth = (knots: readonly Knot[]): number => {
  let max = 0;
  for (const k of knots) {
    if (k.end.x > max) max = k.end.x;
  }
  return max;
};

// ---------------------------------------------------------------------------
// Zero dummy knot (used for tail/nose dummies matching legacy BezierKnot())
// ---------------------------------------------------------------------------

const zeroDummyKnot = (): Knot => knot(vec2(0, 0), vec2(0, 0), vec2(0, 0), true, false);

// ---------------------------------------------------------------------------
// Single-valued-in-x clamp for the primary curves (outline / bottom / deck)
//
// These curves are functions of x and must have non-decreasing knot x. Some
// real-world Shape3d exports let the deck run a centimetre past the board nose
// while the bottom ends short; injecting the bottom's endpoint (S3dReader.java
// 117–125) then yields a knot whose x steps BACKWARD, a fold the spline renders
// inverted (manifests as a "flipped" rocker profile). Clamp each knot's end.x
// into [0, length] and force it non-decreasing. Tangent handles are left to the
// store's junction layer (clampMonotonicX) on load. No-op for well-formed files.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Deck coordinate representation: absolute z vs thickness-above-bottom
//
// Shape3d stores the deck curve (curveDefSide4) in one of two representations,
// and which one it used depends on the WRITER VERSION, not on any flag in the
// file:
//
//   9.1.1.0  + <StringerMeasurement>1  -> curve holds THICKNESS above the bottom
//   9.1.1.2 and later                  -> curve always holds ABSOLUTE deck z
//
// <StringerMeasurement> looks like the discriminator but is not: it is the
// dimension-measurement setting, and 9.1.1.2+ files ship it set while still
// writing an absolute deck. Keying off it mis-reads one group or the other
// (verified across eight producer files; see docs/specs/divergences.md).
//
// So detect the representation GEOMETRICALLY instead, which is self-validating
// and needs no version table to maintain as Shape3d keeps shipping: read the
// curve as absolute and measure deck(x) - bottom(x). A board whose deck passes
// BELOW its own bottom is not a board — the only reading under which such a
// file is a solid is thickness-above-bottom, so that is what it must hold.
//
// The two groups separate by a wide margin, so the threshold is not delicate:
// genuinely-absolute files bottom out at +0.41 cm (thinnest measured tip) while
// thickness-holding files read as absolute reach -8.74 cm. Anything in between
// classifies both groups correctly.
// ---------------------------------------------------------------------------

/**
 * How far (cm) the deck may dip below the bottom before the curve is taken to
 * hold thickness rather than absolute z. Small and negative: a legitimately
 * absolute deck meets the bottom at a knife-thin tip and may cross zero by a
 * hair through end-cap interpolation, which must NOT trigger the conversion.
 */
const DECK_ABSOLUTE_MIN_THICKNESS = -0.2;

/** Stations sampled along the board when classifying the deck representation. */
const DECK_PROBE_SAMPLES = 64;

/**
 * True when `deckKnots` holds thickness-above-bottom rather than absolute deck
 * z — i.e. reading it as absolute would put the deck under the bottom.
 */
const deckHoldsThickness = (
  deckKnots: Knot[],
  bottom: ReturnType<typeof splineFromKnots>,
  length: number,
): boolean => {
  if (deckKnots.length < 2 || length <= 0) return false;

  const deck = splineFromKnots(deckKnots);
  const deckMinX = deckKnots[0]!.end.x;
  const deckMaxX = deckKnots[deckKnots.length - 1]!.end.x;
  const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi);

  for (let i = 0; i <= DECK_PROBE_SAMPLES; i++) {
    const x = (length * i) / DECK_PROBE_SAMPLES;
    const deckZ = valueAt(deck, clamp(x, deckMinX, deckMaxX));
    const bottomZ = valueAt(bottom, clamp(x, 0, length));
    if (deckZ - bottomZ < DECK_ABSOLUTE_MIN_THICKNESS) return true;
  }
  return false;
};

// ---------------------------------------------------------------------------
// Thickness -> absolute deck conversion
//
// The absolute deck is the function  deck(x) = bottom(x) + thickness(x). Adding
// the bottom-rocker VALUE to each Bézier tangent handle independently (the naive
// transform) is wrong: a handle is a control point, not a point on the curve, so
// inflating its y by the rocker height swings the handle and makes the deck
// bulge between knots (a visible double-hump in the rocker profile). Instead we
// sample the true deck(x) within each source segment and re-fit a cubic with the
// kernel's least-squares `bestFit`, keeping the file's knot stations but deriving
// handles from the real curve. The two outer handles are reflected to give a
// smooth tip cap.
// ---------------------------------------------------------------------------

/** Samples per source deck segment when re-fitting the absolute deck curve. */
const DECK_REFIT_SAMPLES = 16;

const reflectHandle = (end: Vec2, opposite: Vec2): Vec2 =>
  vec2(2 * end.x - opposite.x, 2 * end.y - opposite.y);

const thicknessToAbsoluteDeck = (
  deckKnots: Knot[],
  bottom: ReturnType<typeof splineFromKnots>,
  length: number,
): Knot[] => {
  const clampBottom = (x: number) => Math.min(Math.max(x, 0), length);
  const rockerAt = (x: number) => valueAt(bottom, clampBottom(x));

  // Degenerate (<2 knots): no segment to fit — shift the lone endpoint only.
  if (deckKnots.length < 2) {
    return deckKnots.map((k) => {
      const dy = rockerAt(k.end.x);
      return knot(
        vec2(k.end.x, k.end.y + dy),
        vec2(k.tangentToPrev.x, k.tangentToPrev.y + dy),
        vec2(k.tangentToNext.x, k.tangentToNext.y + dy),
        k.continuous,
        k.other,
      );
    });
  }

  const thickness = splineFromKnots(deckKnots);
  const thickMinX = deckKnots[0]!.end.x;
  const thickMaxX = deckKnots[deckKnots.length - 1]!.end.x;
  const clampThick = (s: number) => Math.min(Math.max(s, thickMinX), thickMaxX);

  // Shape3d with <StringerMeasurement>1 stores the thickness curve against cumulative
  // arc length along the bottom rocker (so thickMaxX > length, e.g. 182.87 cm on a
  // 181.38 cm board). Map each stringer-arc station cleanly back to horizontal x ∈ [0, length]
  // so clamping the nose doesn't fold the last segment into an upward nose bump.
  const arcParameterized = thickMaxX > length + 0.05 && length > 0;
  let arcAtX = (x: number) => clampThick(x);
  let xAtArc = (s: number) => clampBottom(s);
  if (arcParameterized) {
    const N = 256;
    const xs: number[] = [0];
    const ss: number[] = [0];
    let prevZ = rockerAt(0);
    for (let i = 1; i <= N; i++) {
      const x = (length * i) / N;
      const z = rockerAt(x);
      const dx = length / N;
      xs.push(x);
      ss.push(ss[i - 1]! + Math.hypot(dx, z - prevZ));
      prevZ = z;
    }
    const totalArc = ss[N]! || length;
    const scale = (thickMaxX - thickMinX) / totalArc;
    const sAtIdx = (i: number) => thickMinX + ss[i]! * scale;

    arcAtX = (x: number) => {
      const u = (clampBottom(x) / length) * N;
      const i = Math.min(N - 1, Math.max(0, Math.floor(u)));
      const f = u - i;
      return clampThick(sAtIdx(i) + (sAtIdx(i + 1) - sAtIdx(i)) * f);
    };
    xAtArc = (s: number) => {
      const target = clampThick(s);
      if (target <= thickMinX) return 0;
      if (target >= thickMaxX) return length;
      let lo = 0;
      let hi = N;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (sAtIdx(mid) <= target) lo = mid;
        else hi = mid;
      }
      const s0 = sAtIdx(lo);
      const s1 = sAtIdx(hi);
      const t = s1 > s0 ? (target - s0) / (s1 - s0) : 0;
      return xs[lo]! + (xs[hi]! - xs[lo]!) * t;
    };
  }

  const deckAbsAt = (x: number) => valueAt(thickness, arcAtX(x)) + rockerAt(x);
  const knotXs = deckKnots.map((k, i) => {
    if (!arcParameterized) return clampBottom(k.end.x);
    if (i === 0) return 0;
    if (i === deckKnots.length - 1) return length;
    return xAtArc(k.end.x);
  });

  // Per-segment cubic fit → handles that follow the true bottom+thickness curve.
  const startHandle: Vec2[] = []; // outgoing handle of knot i (segment i)
  const endHandle: Vec2[] = []; //   incoming handle of knot i+1 (segment i)
  for (let i = 0; i < deckKnots.length - 1; i++) {
    const x0 = knotXs[i]!;
    const x1 = knotXs[i + 1]!;
    if (Math.abs(x1 - x0) < 1e-6) {
      // Coincident-x knots (e.g. a tip cap): no width to fit — collapse handles
      // onto the endpoints so the near-vertical segment is preserved.
      startHandle[i] = vec2(x0, deckAbsAt(x0));
      endHandle[i] = vec2(x1, deckAbsAt(x1));
      continue;
    }
    const pts: Vec2[] = [];
    for (let s = 0; s <= DECK_REFIT_SAMPLES; s++) {
      const x = x0 + ((x1 - x0) * s) / DECK_REFIT_SAMPLES;
      pts.push(vec2(x, deckAbsAt(x)));
    }
    const [, c1, c2] = bestFit(pts);
    startHandle[i] = c1;
    endHandle[i] = c2;
  }

  return deckKnots.map((k, i) => {
    const x = knotXs[i]!;
    const end = vec2(x, deckAbsAt(x));
    const tn = i === deckKnots.length - 1 ? null : startHandle[i]!;
    const tp = i === 0 ? null : endHandle[i - 1]!;
    return knot(
      end,
      tp ?? reflectHandle(end, tn!),
      tn ?? reflectHandle(end, tp!),
      k.continuous,
      k.other,
    );
  });
};

const clampCurveMonotonicX = (knots: Knot[], length: number): Knot[] => {
  const clampX = (v: number) => Math.min(Math.max(v, 0), length);
  let prevX = 0;
  return knots.map((k) => {
    const x = Math.min(Math.max(k.end.x, prevX), length);
    prevX = x;
    const prevHx = clampX(k.tangentToPrev.x);
    const nextHx = clampX(k.tangentToNext.x);
    if (x === k.end.x && prevHx === k.tangentToPrev.x && nextHx === k.tangentToNext.x) return k;
    return knot(
      vec2(x, k.end.y),
      vec2(prevHx, k.tangentToPrev.y),
      vec2(nextHx, k.tangentToNext.y),
      k.continuous,
      k.other,
    );
  });
};

// ---------------------------------------------------------------------------
// Main parser (shared core)
//
// The `.s3d` and `.s3dx` formats are structurally identical (same Bezier3d /
// Couples_N geometry). They differ only in which element names hold the three
// main curves, plus the `.s3dx`-only `<Protection>` flag and a `"Ref. point"`
// text fix-up. The core below is parameterized over those differences so both
// readers share the golden-tested geometry code.
// ---------------------------------------------------------------------------

interface Shape3dOptions {
  /** Human-readable format name for error messages, e.g. ".s3d" / ".s3dx". */
  readonly formatName: string;
  /** Element name holding the outline curve (XY). */
  readonly outlineTag: string;
  /**
   * Optional fallback outline element used when `outlineTag` is absent. Some
   * Shape3d `.s3dx` exports omit the apex outline (`curveDefTop2`) and only
   * carry the narrower top curve (`curveDefTop1`); falling back lets those
   * files load (with a warning) where the legacy reader would have failed.
   */
  readonly outlineFallbackTag?: string;
  /** Element name holding the bottom curve (XZ). */
  readonly bottomTag: string;
  /** Element name holding the deck curve (XZ); may be absent in the file. */
  readonly deckTag: string;
  /** When true, apply the `"Ref. point"` → `"Ref.point"` text fix-up (`.s3dx`). */
  readonly refPointFix?: boolean;
  /** When true, honour a `<Protection>` flag and reject protected boards (`.s3dx`). */
  readonly checkProtection?: boolean;
}

// ---------------------------------------------------------------------------
// Shape3d swallow tail, bottom channels (<Calque3D>), and fin boxes (<Box_N>)
// ---------------------------------------------------------------------------

/**
 * Shape3d encodes a swallow tail directly in `<Otl>`: knot 0 sits on the
 * stringer at the notch apex (x > 0, y ≈ 0), then folds backwards to the
 * swallow tip at x ≈ 0, y > 1 before running forward to the nose.
 */
const extractS3dSwallowOutline = (
  boardXml: string,
): { knots: Knot[]; swallow: SwallowWall; tipIdx: number } | null => {
  const otlXml = getChildElement(boardXml, 'Otl');
  if (!otlXml) return null;
  const bezXml = getChildElement(otlXml, 'Bezier3d');
  if (!bezXml) return null;
  const raw = readBezierKnots(bezXml, PLANE_XY);
  if (raw.length < 4) return null;
  const k0 = raw[0]!;
  if (!(k0.end.x > 0.5 && Math.abs(k0.end.y) <= 0.25)) return null;
  let tipIdx = -1;
  for (let i = 1; i < raw.length - 1; i++) {
    const k = raw[i]!;
    if (k.end.x <= 0.25 && k.end.y > 1) {
      tipIdx = i;
      break;
    }
  }
  if (tipIdx < 1) return null;
  const knots = raw.map((k, i) => {
    if (i === 0 || i === raw.length - 1) {
      return knot(vec2(k.end.x, 0), k.tangentToPrev, k.tangentToNext, k.continuous, k.other);
    }
    return k;
  });
  return { knots, swallow: DEFAULT_SWALLOW_WALL, tipIdx };
};

/** Clamp outline knots monotonically in x, preserving any swallow notch fold `0..tipIdx`. */
const clampOutlineKnots = (knots: Knot[], length: number, swallowTipIdx: number): Knot[] => {
  if (swallowTipIdx < 0) return clampCurveMonotonicX(knots, length);
  const notch = knots.slice(0, swallowTipIdx);
  const body = clampCurveMonotonicX(knots.slice(swallowTipIdx), length);
  return [...notch, ...body];
};

/**
 * Extract active bottom channel layers (`<Calque_N><Calque3D>`) from Shape3d XML.
 * Shape3d sets `<DeckBot>256</DeckBot>` for bottom layers and `512` for deck layers.
 */
const extractS3dChannels = (boardXml: string): BottomChannel[] => {
  const channels: BottomChannel[] = [];
  for (let i = 0; ; i++) {
    const calqueXml = getChildElement(boardXml, `Calque_${i}`);
    if (!calqueXml) break;
    const c3d = getChildElement(calqueXml, 'Calque3D');
    if (!c3d) continue;
    const deckBot = Number(getChildText(c3d, 'DeckBot') ?? NaN);
    const actif = Number(getChildText(c3d, 'Actif') ?? 1);
    if (deckBot !== 256 || actif === 0) continue;

    const xMin = Number(getChildText(c3d, 'XMin') ?? NaN);
    const xMax = Number(getChildText(c3d, 'XMax') ?? NaN);
    const depth = Number(getChildText(c3d, 'Depth') ?? NaN);
    if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || !(xMax > xMin + 0.5)) continue;
    if (!Number.isFinite(depth) || !(depth > 0.02)) continue;

    const extXml = getChildElement(c3d, 'OtlExt');
    const extBez = extXml ? getChildElement(extXml, 'Bezier3d') : null;
    if (!extBez) continue;
    const extKnots = readBezierKnots(extBez, PLANE_XY);
    if (extKnots.length < 2) continue;

    const intXml = getChildElement(c3d, 'OtlInt');
    const intBez = intXml ? getChildElement(intXml, 'Bezier3d') : null;
    const intKnots = intBez ? readBezierKnots(intBez, PLANE_XY) : [];
    const hasInner = intKnots.length >= 2 && intKnots.some((k) => Math.abs(k.end.y) > 0.15);

    const fadeStart = xMin + (xMax - xMin) * 0.65;
    const depthKnots = [
      knot(vec2(xMin, depth), vec2(xMin, depth), vec2(xMin + (fadeStart - xMin) * 0.4, depth)),
      knot(
        vec2(fadeStart, depth),
        vec2(fadeStart - (fadeStart - xMin) * 0.3, depth),
        vec2(fadeStart + (xMax - fadeStart) * 0.45, depth),
      ),
      knot(vec2(xMax, 0), vec2(xMax - (xMax - fadeStart) * 0.35, 0), vec2(xMax, 0)),
    ];

    channels.push({
      inner: hasInner ? splineFromKnots(intKnots) : null,
      outer: splineFromKnots(extKnots),
      depth: splineFromKnots(depthKnots),
      wall: { shape: 'step', radius: 0.3, lip: 0.1 },
    });
  }
  return channels;
};

interface S3dBox {
  name: string;
  finName: string;
  style: number;
  style2: number;
  even: boolean;
  length: number;
  refX: number;
  /** Signed lateral reference coordinate (cm; positive = port, negative = starboard). */
  signedRefY: number;
  refY: number;
  distRail: number | null;
  angleOzRad: number;
}

/** Extract bottom fin boxes (`<Box_N><Box>` with `<Face>1</Face>`) into a `FinConfig`. */
const extractS3dFinConfig = (boardXml: string, builtBoard: BezierBoard): FinConfig => {
  const boxes: S3dBox[] = [];
  for (let i = 0; ; i++) {
    const wrap = getChildElement(boardXml, `Box_${i}`);
    if (!wrap) break;
    const box = getChildElement(wrap, 'Box') ?? wrap;
    const face = Number(getChildText(box, 'Face') ?? NaN);
    if (face !== 1) continue; // Face=0 is deck (e.g. leash plug).
    const name = getChildText(box, 'Name') ?? '';
    if (/leash/i.test(name)) continue;

    const ptRef = getChildElement(box, 'PointRef');
    const ptRef3d = ptRef ? getChildElement(ptRef, 'Point3d') : null;
    if (!ptRef3d) continue;
    const refX = Number(getChildText(ptRef3d, 'x') ?? NaN);
    const refY = Number(getChildText(ptRef3d, 'y') ?? NaN);
    if (!Number.isFinite(refX) || !Number.isFinite(refY)) continue;

    const distRailStr = getChildText(box, 'DistRail');
    const distRail =
      distRailStr !== null && Number.isFinite(Number(distRailStr)) && Number(distRailStr) > 0
        ? Number(distRailStr)
        : null;

    boxes.push({
      name,
      finName: getChildText(box, 'NomFin') ?? '',
      style: Number(getChildText(box, 'Style') ?? 0),
      style2: Number(getChildText(box, 'Style2') ?? 0),
      even: Number(getChildText(box, 'Even') ?? 0) === 1,
      length: Number(getChildText(box, 'Length') ?? 11),
      refX,
      signedRefY: refY,
      refY: Math.abs(refY),
      distRail,
      angleOzRad: Number(getChildText(box, 'AngleOz') ?? 0),
    });
  }
  if (boxes.length === 0) return noFins();

  const pairs = boxes.filter((b) => b.even).sort((a, b) => b.refX - a.refX); // fore-most first
  // Individual (Even=0) off-center boxes belong to asymmetric boards (e.g. Fin Left / Fin Right).
  const singleSides = boxes.filter((b) => !b.even && b.refY > 1.5);
  const centres = boxes.filter((b) => !b.even && b.refY <= 1.5).sort((a, b) => a.refX - b.refX);

  const isCanardLike = (b: S3dBox) =>
    /twinzer|canard/i.test(b.name) || /twinzer|canard/i.test(b.finName) || b.length < 7;

  let setup: FinSetup = 'none';
  if (pairs.length === 0 && singleSides.length >= 2 && centres.length === 0) {
    setup = singleSides.length >= 4 ? 'quad' : 'twin';
  } else if (pairs.length === 0 && singleSides.length >= 2 && centres.length >= 1) {
    setup = singleSides.length >= 4 ? '5-fin' : 'thruster';
  } else if (pairs.length === 0 && centres.length >= 1) {
    setup = 'single';
  } else if (pairs.length === 1 && centres.length === 0) {
    setup = 'twin';
  } else if (pairs.length === 1 && centres.length >= 1) {
    setup = centres[0]!.length > 18 ? '2+1' : 'thruster';
  } else if (pairs.length >= 2 && centres.length === 0) {
    setup = pairs.some(isCanardLike) ? 'twinzer' : 'quad';
  } else if (pairs.length >= 2 && centres.length >= 1) {
    setup = '5-fin';
  }
  if (setup === 'none') return noFins();

  const allText = boxes.map((b) => `${b.name} ${b.finName}`).join(' ');
  const system: FinSystem = /fcs\s*(?:2|ii)/i.test(allText)
    ? 'fcs-ii'
    : /fcs/i.test(allText)
      ? 'fcs-x2'
      : 'futures';

  const cfg = defaultFinConfig(setup, system);
  const insetFor = (b: S3dBox): number => {
    if (b.distRail !== null) return b.distRail;
    const outer = getWidthAtPos(builtBoard, b.refX) / 2;
    return Math.max(0.5, Number.isFinite(outer) ? outer - b.refY : 3.2);
  };
  const toeFor = (b: S3dBox): number =>
    Number(Math.max(-10, Math.min(15, (Math.abs(b.angleOzRad) * 180) / Math.PI)).toFixed(2));

  // Detect Futures Twinzer / Canard box (Shape3D Style2=42, ~10.1 cm long × 2.28 cm wide)
  const canardPair = setup === 'twinzer' ? pairs[0] : undefined;
  const usesFuturesCanard =
    canardPair !== undefined &&
    (canardPair.style2 === 42 || (canardPair.length >= 7.5 && canardPair.length <= 12.5));

  const firstPair = pairs[0];
  const secondPair = pairs[1];
  const centreBox = centres[0];

  // Asymmetric individual side boxes (Even=0): pair +Y (port) and -Y (starboard) independently
  if (pairs.length === 0 && singleSides.length >= 2) {
    const portBoxes = singleSides.filter((b) => b.signedRefY >= 0).sort((a, b) => b.refX - a.refX);
    const stbdBoxes = singleSides.filter((b) => b.signedRefY < 0).sort((a, b) => b.refX - a.refX);
    let portIdx = 0;
    let stbdIdx = 0;
    return {
      ...cfg,
      symmetrical: false,
      fins: cfg.fins.map((f) => {
        if (f.side === 0 && centreBox) {
          return { ...f, trailingFromTail: Math.max(0, centreBox.refX) };
        }
        if (f.side === 1) {
          const box = portBoxes[portIdx++];
          if (box) {
            return {
              ...f,
              trailingFromTail: Math.max(0, box.refX),
              insetFromRail: insetFor(box),
              toe: toeFor(box),
            };
          }
        }
        if (f.side === -1) {
          const box = stbdBoxes[stbdIdx++];
          if (box) {
            return {
              ...f,
              trailingFromTail: Math.max(0, box.refX),
              insetFromRail: insetFor(box),
              toe: toeFor(box),
            };
          }
        }
        return f;
      }),
    };
  }

  return {
    ...cfg,
    ...(usesFuturesCanard ? { canardBox: 'futures-canard' as const } : {}),
    fins: cfg.fins.map((f, idx) => {
      if (f.side === 0 && centreBox) {
        return { ...f, trailingFromTail: Math.max(0, centreBox.refX) };
      }
      if (f.side !== 0) {
        const box = idx < 2 ? firstPair : secondPair;
        if (box) {
          const isFuturesCanard = usesFuturesCanard && idx < 2;
          return {
            ...f,
            trailingFromTail: Math.max(0, box.refX),
            insetFromRail: insetFor(box),
            toe: toeFor(box),
            ...(isFuturesCanard ? { cant: Math.max(5, f.cant) } : {}),
          };
        }
      }
      return f;
    }),
  };
};

const parseShape3d = (text: string, opts: Shape3dOptions): ParsedS3d => {
  if (typeof text !== 'string' || text.trim().length === 0) {
    throw new S3dParseError(`parse${opts.formatName} expects a non-empty string`);
  }

  // S3dxReader.java line 44: normalise the "Ref. point" tag spelling.
  const fixed = opts.refPointFix ? text.replace(/Ref\. point/g, 'Ref.point') : text;
  const xml = stripComments(fixed);

  // --- Root element: <Shape3d_design> ---
  const shape3dXml = getChildElement(xml, 'Shape3d_design');
  if (!shape3dXml) {
    throw new S3dParseError(
      `No <Shape3d_design> root element found — not a valid ${opts.formatName} file`,
    );
  }

  // --- <Board> child ---
  const boardXml = getChildElement(shape3dXml, 'Board');
  if (!boardXml) {
    throw new S3dParseError('No <Board> element found inside <Shape3d_design>');
  }

  // --- Protection flag (S3dxReader.java lines 50–54) ---
  if (opts.checkProtection) {
    const protStr = getChildText(boardXml, 'Protection');
    if (protStr !== null && Number(protStr) > 0) {
      throw new S3dParseError(
        'This board is password-protected in Shape3d and cannot be imported.',
      );
    }
  }

  const warnings: ImportWarning[] = [];

  const clampOutlineNonNegativeY = (knots: Knot[]): Knot[] =>
    knots.map((k) => {
      if (k.end.y >= 0 && k.tangentToPrev.y >= 0 && k.tangentToNext.y >= 0) return k;
      return knot(
        vec2(k.end.x, Math.max(0, k.end.y)),
        vec2(k.tangentToPrev.x, Math.max(0, k.tangentToPrev.y)),
        vec2(k.tangentToNext.x, Math.max(0, k.tangentToNext.y)),
        k.continuous,
        k.other,
      );
    });

  // --- Outline (XY plane) ---
  // If <Otl> carries a Shape3d swallow tail (backwards-folding notch at the tail),
  // prefer it over <curveDefTop2> (which only traces the outer apex curve and would
  // square off the swallow notch).
  const swallowOtl = extractS3dSwallowOutline(boardXml);
  let outlineKnots: Knot[];
  let swallowWall: SwallowWall | undefined;
  let swallowTipIdx = -1;
  if (swallowOtl) {
    outlineKnots = swallowOtl.knots;
    swallowWall = swallowOtl.swallow;
    swallowTipIdx = swallowOtl.tipIdx;
  } else {
    let outlineTagUsed = opts.outlineTag;
    let outlineXml = getChildElement(boardXml, opts.outlineTag);
    if (!outlineXml && opts.outlineFallbackTag) {
      outlineXml = getChildElement(boardXml, opts.outlineFallbackTag);
      if (outlineXml) {
        outlineTagUsed = opts.outlineFallbackTag;
        warnings.push({
          severity: 'info',
          message:
            `No <${opts.outlineTag}> (apex outline) element — falling back to ` +
            `<${opts.outlineFallbackTag}>; outline width may be slightly narrower than nominal`,
        });
      }
    }
    if (!outlineXml) {
      throw new S3dParseError(`Missing <${opts.outlineTag}> (outline) element in <Board>`);
    }
    const outlineBezierXml = getChildElement(outlineXml, 'Bezier3d');
    if (!outlineBezierXml) {
      throw new S3dParseError(`<${outlineTagUsed}> (outline) has no <Bezier3d> child`);
    }
    outlineKnots = readBezierKnots(outlineBezierXml, PLANE_XY);
    if (outlineKnots.length < 2) {
      throw new S3dParseError(
        `Outline Bezier3d has ${outlineKnots.length} knot(s); at least 2 required`,
      );
    }

    // Asymmetric Shape3d boards carry <OtlRight> alongside <Otl> and may let the left
    // rail cross y < 0 at the tail. OpenShaper's board kernel is symmetric (y >= 0), so
    // prefer the clean non-negative half (<OtlRight>) when present and warn clearly.
    const otlRightXml = getChildElement(boardXml, 'OtlRight');
    const hasNegY = outlineKnots.some((k) => k.end.y < -0.1);
    if (otlRightXml) {
      const rightBez = getChildElement(otlRightXml, 'Bezier3d');
      if (rightBez) {
        const rightKnots = readBezierKnots(rightBez, PLANE_XY);
        const rightNonNeg = rightKnots.length >= 2 && !rightKnots.some((k) => k.end.y < -0.1);
        if (hasNegY && rightNonNeg) {
          outlineKnots = rightKnots;
        }
      }
      warnings.push({
        severity: 'info',
        message:
          'This Shape3d board is asymmetric (<OtlRight> present). OpenFinShaper currently mirrors one half symmetrically.',
      });
    }
    outlineKnots = clampOutlineNonNegativeY(outlineKnots);

    // Post-process end-cap zeroing (S3dReader.java lines 56–76)
    outlineKnots = postProcessOutlineKnots(outlineKnots);
  }

  // --- Bottom (XZ plane) ---
  const bottomXml = getChildElement(boardXml, opts.bottomTag);
  if (!bottomXml) {
    throw new S3dParseError(`Missing <${opts.bottomTag}> (bottom) element in <Board>`);
  }
  const bottomBezierXml = getChildElement(bottomXml, 'Bezier3d');
  if (!bottomBezierXml) {
    throw new S3dParseError(`<${opts.bottomTag}> (bottom) has no <Bezier3d> child`);
  }
  const bottomKnots = readBezierKnots(bottomBezierXml, PLANE_XZ);
  if (bottomKnots.length < 2) {
    throw new S3dParseError(
      `Bottom Bezier3d has ${bottomKnots.length} knot(s); at least 2 required`,
    );
  }

  // --- Board length: max end.x from outline knots ---
  let length = 0;
  for (const k of outlineKnots) {
    if (k.end.x > length) length = k.end.x;
  }

  // --- Deck (XZ plane, S3dReader.java lines 79–125) ---
  let deckKnots: Knot[];
  const deckXml = getChildElement(boardXml, opts.deckTag);
  if (deckXml) {
    const deckBezierXml = getChildElement(deckXml, 'Bezier3d');
    if (!deckBezierXml) {
      throw new S3dParseError(`<${opts.deckTag}> (deck) has no <Bezier3d> child`);
    }
    let rawDeckKnots = readBezierKnots(deckBezierXml, PLANE_XZ);
    if (rawDeckKnots.length < 1) {
      throw new S3dParseError('Deck Bezier3d has no knots');
    }
    // Older writers store thickness-above-bottom here; detect and convert.
    const bottomSpline = splineFromKnots(bottomKnots);
    if (deckHoldsThickness(rawDeckKnots, bottomSpline, length)) {
      rawDeckKnots = thicknessToAbsoluteDeck(rawDeckKnots, bottomSpline, length);
      warnings.push({
        severity: 'info',
        message:
          'The deck curve holds thickness above the bottom, not absolute height ' +
          '(older Shape3d writer) — converted to an absolute deck so the board is ' +
          'not self-intersecting at the nose and tail',
      });
    }
    // Inject bottom endpoints (S3dReader.java lines 117–125)
    deckKnots = injectDeckEndpoints(rawDeckKnots, bottomKnots);
  } else {
    // No deck element → generate synthetic deck (S3dReader.java lines 86–113)
    warnings.push({
      severity: 'info',
      message:
        `No <${opts.deckTag}> (deck) element found — generating a synthetic deck curve from ` +
        'thickness formula (S3dReader.java lines 86–113); deck shape may not be accurate',
    });
    deckKnots = buildSyntheticDeck(bottomKnots, length);
  }

  // --- Cross-sections (S3dReader.java lines 128–163) ---
  // Strip <Calque_N> layer blocks first: each Shape3d layer (channels, deck bevels)
  // embeds its own <Couples_0..N> child elements before the board's real cross-sections.
  const boardXmlNoCalques = boardXml.replace(/<Calque_\d+>[\s\S]*?<\/Calque_\d+>/g, '');
  const rawSections: { position: number; knots: Knot[] }[] = [];
  for (let i = 0; ; i++) {
    const tag = `Couples_${i}`;
    const sliceXml = getChildElement(boardXmlNoCalques, tag);
    if (!sliceXml) break;

    // Position: Control_points/Polygone3d/Point3d[1].x
    // (S3dReader.java lines 140–148: item(1) is index 1 in the NodeList)
    const sectionBezierXml = getChildElement(sliceXml, 'Bezier3d');
    if (!sectionBezierXml) {
      warnings.push({ severity: 'info', message: `<${tag}> has no <Bezier3d> — skipped` });
      continue;
    }
    const sectionCtrlXml = getChildElement(sectionBezierXml, 'Control_points');
    const sectionPolyXml = sectionCtrlXml ? getChildElement(sectionCtrlXml, 'Polygone3d') : null;
    if (!sectionPolyXml) {
      warnings.push({
        severity: 'info',
        message: `<${tag}> Bezier3d missing Control_points/Polygone3d — skipped`,
      });
      continue;
    }
    const allPts = getAllChildElements(sectionPolyXml, 'Point3d');
    // index 1 = first real data point (after symmetry dummy at index 0)
    if (allPts.length < 2) {
      warnings.push({
        severity: 'info',
        message: `<${tag}> has fewer than 2 Point3d entries in Control_points — skipped`,
      });
      continue;
    }
    const posXStr = getChildText(allPts[1]!, 'x');
    const pos = posXStr !== null ? Number(posXStr) : NaN;
    if (!Number.isFinite(pos)) {
      warnings.push({
        severity: 'info',
        message: `<${tag}> position x is non-finite (${posXStr}) — skipped`,
      });
      continue;
    }

    let sectionKnots = readBezierKnots(sectionBezierXml, PLANE_YZ);
    // A real cross-section needs ≥3 control points to describe a curved
    // deck→rail→bottom half-profile. Some exports carry a degenerate 1–2 point
    // "couple" (e.g. a flat z≈0 guide line) mid-board; lofting through it pinches
    // the 3D mesh to a sliver and makes the thickness-slaving pass non-idempotent
    // (it blows the section up on a later edit). Drop these with a warning.
    if (sectionKnots.length < 3) {
      warnings.push({
        severity: 'dropped',
        message:
          `Cross-section at ${pos.toFixed(1)} cm has only ${sectionKnots.length} control point(s) — ` +
          'too few to form a valid profile, so it was removed.',
      });
      continue;
    }

    // Normalise height and lateral centerline
    sectionKnots = normaliseSection(sectionKnots);

    rawSections.push({ position: pos, knots: sectionKnots });
  }

  // Drop degenerate zero/sliver-width tip slices (e.g. Shape3d Couples_0 at x=0 or
  // Couples_last at x=length on rounded/pin tails & noses): moving a 0-width tip
  // slice to 0.2 cm / length-0.2 cm pinches the lofted ends inward.
  const wideSections = rawSections.filter((s) => sectionHalfWidth(s.knots) >= 0.5);
  const usableSections = wideSections.length >= 2 ? wideSections : rawSections;

  // --- Post-process sections (S3dReader.java lines 166–181) ---
  // Only clamp end-section positions to 0.2 / length-0.2 when they already sat right at
  // the tip (within 0.5 cm); real interior stations keep their true longitudinal x.
  if (usableSections.length >= 1) {
    if (usableSections[0]!.position < 0.5) usableSections[0]!.position = 0.2;
    const lastSec = usableSections[usableSections.length - 1]!;
    if (lastSec.position > length - 0.5) lastSec.position = length - 0.2;
  }

  // Build kernel CrossSection objects sorted by position
  const interiorSections: CrossSection[] = usableSections
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((s) => crossSection(s.position, splineFromKnots(s.knots)));

  // Prepend dummy tail (position 0.0) and append dummy nose (position = length)
  // matching legacy `new BezierKnot(0,0,0,0,0,0)` (S3dReader.java lines 171–181)
  const tailDummy = crossSection(0, splineFromKnots([zeroDummyKnot()]));
  const noseDummy = crossSection(length, splineFromKnots([zeroDummyKnot()]));
  const allSections: CrossSection[] = [tailDummy, ...interiorSections, noseDummy];

  // --- Scalar metadata (S3dReader.java lines 183–187) ---
  const model = getChildText(boardXml, 'Name') ?? undefined;
  const designer = getChildText(boardXml, 'Author') ?? undefined;
  const comments = getChildText(boardXml, 'Comment') ?? undefined;

  // --- Build board ---
  // Keep the primary curves single-valued in x (guards against folded deck/
  // bottom noses in real-world exports — see clampCurveMonotonicX), while
  // preserving an intentional swallow tail notch fold in the outline.
  const baseBoard = board(
    splineFromKnots(clampOutlineKnots(outlineKnots, length, swallowTipIdx)),
    splineFromKnots(clampCurveMonotonicX(bottomKnots, length)),
    splineFromKnots(clampCurveMonotonicX(deckKnots, length)),
    allSections,
    'controlPoint',
    noFins(),
  );
  const extractedChannels = extractS3dChannels(boardXml);
  const boardWithExtras: BezierBoard = {
    ...baseBoard,
    ...(swallowWall ? { swallow: swallowWall } : {}),
    ...(extractedChannels.length > 0
      ? { channels: { from: 'drawn' as const, channels: extractedChannels } }
      : {}),
  };
  const builtBoard: BezierBoard = {
    ...boardWithExtras,
    fins: extractS3dFinConfig(boardXml, boardWithExtras),
  };

  return {
    board: builtBoard,
    metadata: { model, designer, comments },
    warnings,
  };
};

// ---------------------------------------------------------------------------
// Public readers
// ---------------------------------------------------------------------------

/**
 * Parse a Shape3d `.s3d` XML string into a kernel `BezierBoard`.
 *
 * TypeScript port of `S3dReader.loadFile(BezierBoard, String)`. Accepts the
 * full text content of a `.s3d` file and returns the parsed board plus any
 * non-fatal warnings.
 *
 * @throws {S3dParseError} on malformed or structurally invalid input.
 */
export const parseS3d = (text: string): ParsedS3d =>
  parseShape3d(text, {
    formatName: '.s3d',
    outlineTag: 'Outline',
    bottomTag: 'Bottom',
    deckTag: 'Deck',
  });

/**
 * Parse a Shape3d `.s3dx` XML string into a kernel `BezierBoard`.
 *
 * TypeScript port of `S3dxReader.loadFile(BezierBoard, String)`. The `.s3dx`
 * format is identical to `.s3d` except the three main curves live in
 * `<curveDefTop2>` (outline), `<curveDefSide0>` (bottom) and `<curveDefSide4>`
 * (deck); it applies a `"Ref. point"` text fix-up; and a `<Protection>` flag
 * `> 0` marks a password-protected board, which we reject with a clear error.
 *
 * @throws {S3dParseError} on malformed input or a password-protected board.
 */
export const parseS3dx = (text: string): ParsedS3dx =>
  parseShape3d(text, {
    formatName: '.s3dx',
    outlineTag: 'curveDefTop2',
    outlineFallbackTag: 'curveDefTop1',
    bottomTag: 'curveDefSide0',
    deckTag: 'curveDefSide4',
    refPointFix: true,
    checkProtection: true,
  });
