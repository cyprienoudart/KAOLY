// CSV cells for accounting imports (Sage / EBP open them in a spreadsheet first).

/** Neutralises formula injection: a cell starting with = + - @ (or tab / CR) gets a leading apostrophe. */
export function neutraliser(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

export function cellule(v: string): string {
  const s = neutraliser(v);
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function versCsv(lignes: string[][]): string {
  return lignes.map((l) => l.map(cellule).join(";")).join("\r\n") + "\r\n";
}
