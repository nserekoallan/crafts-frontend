export interface ExportFields {
  internationalShipping: boolean;
  hsCode: string;
  categoryHsCode: string | null | undefined;
  weight: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
}

const isPositive = (value: string): boolean => Number(value) > 0;

/** Mirrors the API's missingExportData (src/fulfilment/dhl/export-readiness.ts). */
export function missingExportData(fields: ExportFields): string[] {
  const missing: string[] = [];
  if (!fields.internationalShipping) missing.push('International shipping is switched off');
  if (!fields.hsCode.trim() && !fields.categoryHsCode?.trim()) missing.push('HS code');
  if (!isPositive(fields.weight)) missing.push('Weight');
  if (!isPositive(fields.lengthCm)) missing.push('Length');
  if (!isPositive(fields.widthCm)) missing.push('Width');
  if (!isPositive(fields.heightCm)) missing.push('Height');
  return missing;
}
