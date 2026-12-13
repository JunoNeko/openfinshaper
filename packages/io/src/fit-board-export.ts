// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Surgical original-format board re-exporters for OpenFinShaper's "Fit Fins" tool.
 *
 * Updates only fin box / plug placement data inside `.board`, `.s3dx`/`.s3d`, or `.brd`
 * files so all non-fin board geometry, channels, swallow tails, deck layers, and metadata
 * from the user's original file stay completely intact.
 */
import {
  bottomZAt,
  finGroups,
  finLabel,
  mirrorFinIndex,
  resolveFins,
  type BezierBoard,
  type FinGroup,
  type ResolvedFin,
} from '@openshaper/kernel';
import { writeBoardJson } from './board-json';
import { writeBrd } from './brd-writer';

export type FitExportFormat = 'board' | 's3dx' | 's3d' | 'brd';

export interface FitBoardExportResult {
  readonly fileName: string;
  readonly mimeType: string;
  readonly text: string;
  /** Non-fatal notes (e.g. `.brd` legacy format only stores one side pair + one centre fin). */
  readonly notes: readonly string[];
}

const escapeXml = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/** Strip extension and append a new suffix cleanly. */
export const exportFileName = (sourceName: string, targetExt: string): string => {
  const clean = sourceName.trim() || 'board';
  const stem = clean
    .replace(/\.board\.json$/i, '')
    .replace(/\.(?:board|json|s3dx|s3d|brd)$/i, '');
  const ext = targetExt.startsWith('.') ? targetExt : `.${targetExt}`;
  return `${stem}${ext}`;
};

// ---------------------------------------------------------------------------
// 1. OpenShaper `.board` surgical JSON re-export
// ---------------------------------------------------------------------------

/**
 * Replace only the top-level `fins` block inside an existing `.board` JSON document so
 * extra keys, custom metadata, channels, swallow tails, and reference points remain untouched.
 */
export const patchBoardJsonFins = (rawJson: string | undefined, b: BezierBoard): string => {
  const serialized = JSON.parse(writeBoardJson(b)) as Record<string, unknown>;
  if (rawJson) {
    try {
      const orig = JSON.parse(rawJson) as Record<string, unknown>;
      if (orig && typeof orig === 'object' && !Array.isArray(orig)) {
        const next: Record<string, unknown> = { ...orig };
        if ('fins' in serialized) next.fins = serialized.fins;
        else delete next.fins;
        return JSON.stringify(next, null, 2);
      }
    } catch {
      // Fall back to full serialization if original raw text isn't valid JSON.
    }
  }
  return JSON.stringify(serialized, null, 2);
};

// ---------------------------------------------------------------------------
// 2. Shape3D `.s3dx` / `.s3d` surgical XML re-export
// ---------------------------------------------------------------------------

interface S3dBoxDims {
  readonly name: string;
  readonly style: number;
  readonly style2: number;
  readonly length: number;
  readonly width: number;
  readonly height: number;
  readonly cornerRadius: number;
}

const s3dBoxDimsFor = (
  b: BezierBoard,
  fin: ResolvedFin,
  group: FinGroup | undefined,
  even: boolean,
): S3dBoxDims => {
  const sys = b.fins.system;
  if (group === 'canard') {
    if (b.fins.canardBox === 'futures-canard') {
      return {
        name: 'Twinzers',
        style: 0,
        style2: 42,
        length: 10.1,
        width: 2.28,
        height: 1.42,
        cornerRadius: 1.14,
      };
    }
    return {
      name: 'FCS single canard',
      style: 4,
      style2: 4,
      length: 2.6,
      width: 2.6,
      height: 2.0,
      cornerRadius: 1.3,
    };
  }
  if (fin.side === 0 && (b.fins.setup === 'single' || b.fins.setup === '2+1')) {
    return {
      name: 'US Box',
      style: 1,
      style2: 1,
      length: 26.5,
      width: 2.6,
      height: 2.6,
      cornerRadius: 0.3,
    };
  }
  if (sys === 'fcs-ii') {
    return {
      name: fin.side === 0 ? 'FCS II centre' : 'FCS II side',
      style: 24,
      style2: 24,
      length: 11.06,
      width: 3.69,
      height: 1.85,
      cornerRadius: 1.2,
    };
  }
  if (sys === 'fcs-x2') {
    return {
      name: fin.side === 0 ? 'FCS X2 centre' : 'FCS X2 side',
      style: 2,
      style2: 2,
      length: 11.5,
      width: 2.6,
      height: 1.85,
      cornerRadius: 1.3,
    };
  }
  // Futures (default) or glass-on fallback
  const isCentreOrRear = fin.side === 0 || group === 'rear';
  const sideName = even ? 'Fin twin' : fin.side < 0 ? 'Fin Left' : 'Fin Right';
  return {
    name: fin.side === 0 ? 'Futures X' : isCentreOrRear ? 'Futures rear' : sideName,
    style: 18,
    style2: 18,
    length: 15.0,
    width: 3.2,
    height: isCentreOrRear ? 1.42 : 2.05,
    cornerRadius: 1.6,
  };
};

const renderS3dBoxXml = (
  index: number,
  b: BezierBoard,
  fin: ResolvedFin,
  group: FinGroup | undefined,
  even: boolean,
): string => {
  const d = s3dBoxDimsFor(b, fin, group, even);
  const refX = fin.dot.x;
  const refY = even ? Math.abs(fin.dot.y) : fin.dot.y;
  const refZ = bottomZAt(b, refX, Math.abs(refY));
  const cx = fin.boxCenter.x;
  const cy = even ? Math.abs(fin.boxCenter.y) : fin.boxCenter.y;
  const cz = bottomZAt(b, cx, Math.abs(cy));
  const angleRad = (fin.spec.toe * Math.PI) / 180;
  const finName = escapeXml(finLabel(fin.spec));
  const boxName = escapeXml(d.name);
  const central = fin.side === 0 ? 1 : 0;
  const distRail = fin.side === 0 ? 0 : fin.spec.insetFromRail;
  const convPt =
    fin.side !== 0 && Math.abs(angleRad) > 1e-4
      ? refX + Math.abs(refY) / Math.tan(Math.abs(angleRad))
      : 0;

  return [
    `\t\t<Box_${index}>`,
    `\t\t<Box>`,
    `\t\t\t<Name>${boxName}</Name>`,
    `\t\t\t<MinVersion>0</MinVersion>`,
    `\t\t\t<Style2>${d.style2}</Style2>`,
    `\t\t\t<Style>${d.style}</Style>`,
    `\t\t\t<Length>${d.length.toFixed(3)}</Length>`,
    `\t\t\t<Width>${d.width.toFixed(3)}</Width>`,
    `\t\t\t<Height>${d.height.toFixed(3)}</Height>`,
    `\t\t\t<CornerRadius>${d.cornerRadius.toFixed(3)}</CornerRadius>`,
    `\t\t\t<Color>0</Color>`,
    `\t\t\t<Reflexion_coef>-1</Reflexion_coef>`,
    `\t\t\t<Even>${even ? 1 : 0}</Even>`,
    `\t\t\t<Central>${central}</Central>`,
    `\t\t\t<SymNoseTail>0</SymNoseTail>`,
    `\t\t\t<IFixedToBt>-1</IFixedToBt>`,
    `\t\t\t<FixedTail>1</FixedTail>`,
    `\t\t\t<FixedNose>0</FixedNose>`,
    `\t\t\t<FixedCenter>${central}</FixedCenter>`,
    `\t\t\t<FixedRail>${fin.side === 0 ? 0 : 1}</FixedRail>`,
    ...(fin.side !== 0 ? [`\t\t\t<DistRail>${distRail.toFixed(3)}</DistRail>`] : []),
    `\t\t\t<Face>1</Face>`,
    `\t\t\t<RefPointCenter>0</RefPointCenter>`,
    `\t\t\t<PointRef>`,
    `\t\t\t<Point3d>`,
    `\t\t\t\t<x>${refX.toFixed(6)}</x>`,
    `\t\t\t\t<y>${refY.toFixed(6)}</y>`,
    `\t\t\t\t<z>${(Number.isFinite(refZ) ? refZ : fin.surfaceZ).toFixed(6)}</z>`,
    `\t\t\t</Point3d></PointRef>`,
    `\t\t\t<PointCenter>`,
    `\t\t\t<Point3d>`,
    `\t\t\t\t<x>${cx.toFixed(6)}</x>`,
    `\t\t\t\t<y>${cy.toFixed(6)}</y>`,
    `\t\t\t\t<z>${(Number.isFinite(cz) ? cz : fin.surfaceZ).toFixed(6)}</z>`,
    `\t\t\t</Point3d></PointCenter>`,
    `\t\t\t<FinLength>${fin.spec.base.toFixed(3)}</FinLength>`,
    ...(convPt > 0 ? [`\t\t\t<PtConvergence>${convPt.toFixed(6)}</PtConvergence>`] : []),
    `\t\t\t<AngleOz>${angleRad.toFixed(4)}</AngleOz>`,
    `\t\t\t<AutoAjusteSurface>1</AutoAjusteSurface>`,
    `\t\t\t<DisplayD3D>1</DisplayD3D>`,
    `\t\t\t<DisplayFin>1</DisplayFin>`,
    `\t\t\t<NomFin>${finName}</NomFin>`,
    `\t\t\t<CantFin>${((fin.cant * Math.PI) / 180).toFixed(4)}</CantFin>`,
    `\t\t</Box>`,
    `\t\t</Box_${index}>`,
  ].join('\n');
};

/**
 * Surgically replace bottom fin `<Box_N>` entries in a Shape3D `.s3dx`/`.s3d` XML file
 * while keeping non-fin boxes (e.g. deck leash plugs) and every non-fin board element verbatim.
 */
export const patchS3dFins = (rawXml: string, b: BezierBoard): string => {
  // Collect existing non-fin boxes (e.g. deck leash plugs Face=0) to preserve verbatim.
  const boxRe = /<Box_(\d+)>([\s\S]*?)<\/Box_\1>/gi;
  const keptInnerBoxes: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = boxRe.exec(rawXml)) !== null) {
    const inner = match[2]!;
    const faceM = /<Face>\s*([^<\s]+)\s*<\/Face>/i.exec(inner);
    const nameM = /<Name>\s*([^<]*)\s*<\/Name>/i.exec(inner);
    const face = faceM ? Number(faceM[1]) : NaN;
    const isLeash = nameM ? /leash/i.test(nameM[1]!) : false;
    if (face !== 1 || isLeash) {
      keptInnerBoxes.push(inner);
    }
  }

  // Build new fin boxes from the board's current FinConfig.
  const resolved = resolveFins(b);
  const groups = finGroups(b.fins.setup);
  const visited = new Set<number>();
  const finBoxesXml: string[] = [];
  let nextIdx = keptInnerBoxes.length;

  for (let i = 0; i < resolved.length; i++) {
    if (visited.has(i)) continue;
    const fin = resolved[i]!;
    const group = groups[i];
    const partner = b.fins.symmetrical ? mirrorFinIndex(b.fins.fins, i) : null;
    if (partner !== null && !visited.has(partner)) {
      visited.add(i);
      visited.add(partner);
      // Prefer the +Y (positive) fin for symmetrical pairs, matching Shape3d convention.
      const chosen = fin.side >= 0 ? fin : resolved[partner]!;
      finBoxesXml.push(renderS3dBoxXml(nextIdx++, b, chosen, group, true));
    } else {
      visited.add(i);
      finBoxesXml.push(renderS3dBoxXml(nextIdx++, b, fin, group, false));
    }
  }

  const totalBoxes = keptInnerBoxes.length + finBoxesXml.length;
  const rebuiltBlocks = [
    `<Nb_Boxes>${totalBoxes}</Nb_Boxes>`,
    ...keptInnerBoxes.map((inner, i) => `\t\t<Box_${i}>${inner}</Box_${i}>`),
    ...finBoxesXml,
  ].join('\n');

  // Locate existing <Nb_Boxes>...</Nb_Boxes> through the last </Box_N> and replace in-place.
  const nbMatch = /<Nb_Boxes>[\s\S]*?<\/Nb_Boxes>/i.exec(rawXml);
  if (nbMatch) {
    const start = nbMatch.index;
    let end = start + nbMatch[0].length;
    const afterRe = /<Box_(\d+)>[\s\S]*?<\/Box_\1>/gi;
    afterRe.lastIndex = end;
    let bm: RegExpExecArray | null;
    while ((bm = afterRe.exec(rawXml)) !== null) {
      // Only absorb contiguous Box_N elements (skip whitespace between them).
      const between = rawXml.slice(end, bm.index);
      if (between.trim().length > 0) break;
      end = bm.index + bm[0].length;
    }
    return rawXml.slice(0, start) + rebuiltBlocks + rawXml.slice(end);
  }

  // Original file had no <Nb_Boxes>: insert cleanly just before </Board>.
  const boardClose = /<\/Board>/i.exec(rawXml);
  if (boardClose) {
    return (
      rawXml.slice(0, boardClose.index) +
      `\t\t${rebuiltBlocks}\n` +
      rawXml.slice(boardClose.index)
    );
  }
  return rawXml;
};

// ---------------------------------------------------------------------------
// 3. AkuShaper / BoardCAD `.brd` surgical re-export
// ---------------------------------------------------------------------------

/**
 * Surgically update the `p50 : [...]` fin array inside a `.brd` text file while keeping
 * every spline, cross-section, and metadata token untouched.
 */
export const patchBrdFins = (
  rawText: string | undefined,
  b: BezierBoard,
): { text: string; notes: string[] } => {
  const notes: string[] = [];
  const resolved = resolveFins(b);
  const sideFin = resolved.find((f) => f.side > 0) ?? resolved.find((f) => f.side !== 0);
  const centreFin = resolved.find((f) => f.side === 0);

  const sidePairs = resolved.filter((f) => f.side > 0).length;
  if (sidePairs > 1) {
    notes.push(
      'Legacy .brd format stores only one side fin pair plus one centre fin (p50); secondary side pair placements (e.g. quad rears / twinzer canards) cannot be represented in .brd — export as .board to keep all fins.',
    );
  }

  const p50 = [
    sideFin ? sideFin.baseLine.aft.x : 0,
    sideFin ? Math.abs(sideFin.baseLine.aft.y) : 0,
    sideFin ? sideFin.baseLine.fore.x : 0,
    sideFin ? Math.abs(sideFin.baseLine.fore.y) : 0,
    centreFin ? centreFin.baseLine.aft.x : 0,
    centreFin ? centreFin.baseLine.fore.x : 0,
    0,
    0,
    0,
  ];
  const p50Line = `p50 : [${p50.map((v) => Number(v.toFixed(6))).join(',')}]`;

  const baseText = rawText && rawText.trim().length > 0 ? rawText : writeBrd(b);
  const p50Re = /^p50\s*:.*$/m;
  if (p50Re.test(baseText)) {
    return { text: baseText.replace(p50Re, p50Line), notes };
  }

  // Insert p50 cleanly after the last metadata line (before p32 outline spline, or at end).
  const p32Re = /^p32\s*:/m;
  const m = p32Re.exec(baseText);
  if (m) {
    return {
      text: `${baseText.slice(0, m.index)}${p50Line}\n${baseText.slice(m.index)}`,
      notes,
    };
  }
  return { text: `${baseText.trimEnd()}\n${p50Line}\n`, notes };
};

// ---------------------------------------------------------------------------
// Unified entry point
// ---------------------------------------------------------------------------

/** Export `board` with its updated fin placements in `targetFormat`. */
export const exportFitBoard = (
  board: BezierBoard,
  targetFormat: FitExportFormat,
  sourceName: string,
  rawText?: string,
): FitBoardExportResult => {
  if (targetFormat === 'board') {
    return {
      fileName: exportFileName(sourceName, '.board'),
      mimeType: 'application/json',
      text: patchBoardJsonFins(rawText, board),
      notes: [],
    };
  }
  if (targetFormat === 's3dx' || targetFormat === 's3d') {
    if (!rawText) {
      throw new Error(`Original .${targetFormat} source text is required for surgical XML export.`);
    }
    return {
      fileName: exportFileName(sourceName, `.${targetFormat}`),
      mimeType: 'application/xml',
      text: patchS3dFins(rawText, board),
      notes: [],
    };
  }
  const { text, notes } = patchBrdFins(rawText, board);
  return {
    fileName: exportFileName(sourceName, '.brd'),
    mimeType: 'text/plain',
    text,
    notes,
  };
};
