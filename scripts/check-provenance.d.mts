export interface ProvenanceRow {
  file: string;
  sha256: string;
}
export function parseProvenance(text: string): { rows: ProvenanceRow[]; tables: number };
export function checkProvenance(files?: string[]): Promise<{ failures: string[]; checked: number }>;
