// SPDX-License-Identifier: GPL-3.0-or-later
/** @openshaper/io — fin and board file readers and writers. */
export type { ImportWarning, ImportWarningSeverity } from './import-warning';
export { parseBrd, parseBrdFile } from './brd-reader';
export type { ParsedBrd, BrdMetadataValue } from './brd-reader';
export { brdHasUnwritableChannels, brdUnwritableRefPoints, writeBrd } from './brd-writer';
export type { BrdWriteMetadata } from './brd-writer';
export { decodeXmlBytes, parseS3d, parseS3dx } from './s3d-reader';
export type { ParsedS3d, ParsedS3dx } from './s3d-reader';
export { decryptBrd, isEncryptedBrd, latin1Encode } from './legacy-crypto';
export {
  writeBoardJson,
  readBoardJson,
  BoardJsonError,
  BOARD_JSON_VERSION,
  type BoardJson,
  type ReadBoardJsonResult,
} from './board-json';
export {
  writeFinJson,
  readFinJson,
  FinJsonError,
  FIN_JSON_VERSION,
  FIN_JSON_FORMAT,
  type FinJson,
} from './fin-json';
export {
  exportFitBoard,
  exportFileName,
  patchBoardJsonFins,
  patchBrdFins,
  patchS3dFins,
  type FitBoardExportResult,
  type FitExportFormat,
} from './fit-board-export';
export {
  writeFinPanelJson,
  readFinPanelJson,
  FinPanelJsonError,
  FIN_PANEL_JSON_FORMAT,
  FIN_PANEL_JSON_VERSION,
  type FinPanelDocument,
  type FinPanelJson,
} from './fin-panel-json';
