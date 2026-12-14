// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Board file loading for OpenFinShaper's "Fit Fins" overlay.
 *
 * Accepts OpenShaper `.board` (including 3D print version), Shape3D `.s3dx`/`.s3d`,
 * and AkuShaper / BoardCAD `.brd` (plaintext or encrypted), plus a built-in default
 * 5'10" shortboard blank so users can preview fin fit immediately before opening a file.
 */
import {
  decodeXmlBytes,
  decryptBrd,
  isEncryptedBrd,
  parseBrdFile,
  parseS3d,
  parseS3dx,
  readBoardJson,
  type ImportWarning,
} from '@openshaper/io';
import type { BezierBoard } from '@openshaper/kernel';
import type { BoardSourceFormat, BoardSourceMeta } from '@openshaper/store';
import rollerskateRaw from './rollerskate.board?raw';

export const BOARD_FILE_ACCEPT = '.board,.json,.s3dx,.s3d,.brd';

export interface LoadedBoardFile {
  readonly board: BezierBoard;
  readonly source: BoardSourceMeta;
  readonly warnings: readonly ImportWarning[];
}

/**
 * Default board loaded when Fit Fins opens: `rollerskate.board` (swallow tail + channels +
 * fin placements), so users immediately see how fins sit against real tail geometry.
 */
export const createDefaultFitBoard = (): LoadedBoardFile => {
  const parsed = readBoardJson(rollerskateRaw);
  return {
    board: parsed.board,
    source: {
      fileName: 'rollerskate.board',
      format: 'board',
      isDefault: true,
      rawText: rollerskateRaw,
      model: typeof parsed.metadata?.model === 'string' ? parsed.metadata.model : 'Rollerskate',
      designer:
        typeof parsed.metadata?.designer === 'string' ? parsed.metadata.designer : undefined,
    },
    warnings: [],
  };
};

const formatFromName = (fileName: string): BoardSourceFormat | null => {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.board') || lower.endsWith('.board.json') || lower.endsWith('.json')) {
    return 'board';
  }
  if (lower.endsWith('.s3dx')) return 's3dx';
  if (lower.endsWith('.s3d')) return 's3d';
  if (lower.endsWith('.brd')) return 'brd';
  return null;
};

/** Parse raw bytes from a user-selected board file into a `BezierBoard` + source metadata. */
export const parseBoardUpload = (fileName: string, bytes: Uint8Array): LoadedBoardFile => {
  const fmt = formatFromName(fileName);
  if (!fmt) {
    throw new Error(
      `Unsupported file "${fileName}". Open a .board (OpenShaper), .s3dx/.s3d (Shape3D), or .brd (AkuShaper / BoardCAD) file.`,
    );
  }

  if (fmt === 'board') {
    const text = new TextDecoder().decode(bytes);
    const parsed = readBoardJson(text);
    return {
      board: parsed.board,
      source: {
        fileName,
        format: 'board',
        rawText: text,
        model: typeof parsed.metadata?.model === 'string' ? parsed.metadata.model : undefined,
        designer:
          typeof parsed.metadata?.designer === 'string' ? parsed.metadata.designer : undefined,
      },
      warnings: [],
    };
  }

  if (fmt === 's3dx' || fmt === 's3d') {
    const xml = decodeXmlBytes(bytes);
    const parsed = fmt === 's3dx' ? parseS3dx(xml) : parseS3d(xml);
    return {
      board: parsed.board,
      source: {
        fileName,
        format: fmt,
        rawText: xml,
        model: typeof parsed.metadata?.model === 'string' ? parsed.metadata.model : undefined,
        designer:
          typeof parsed.metadata?.designer === 'string' ? parsed.metadata.designer : undefined,
      },
      warnings: parsed.warnings,
    };
  }

  // .brd (plaintext or encrypted)
  const rawText = isEncryptedBrd(bytes)
    ? decryptBrd(bytes)
    : new TextDecoder('latin1').decode(bytes);
  const parsed = parseBrdFile(bytes);
  return {
    board: parsed.board,
    source: {
      fileName,
      format: 'brd',
      rawText,
      model: typeof parsed.metadata.name === 'string' ? parsed.metadata.name : undefined,
      designer: typeof parsed.metadata.author === 'string' ? parsed.metadata.author : undefined,
    },
    warnings: parsed.warnings,
  };
};
