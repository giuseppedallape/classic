/**
 * Chiave di ordinamento per un numero di catalogo (`work_catalogue_numbers.number_sort`).
 * Le sequenze di cifre vengono riempite a 6 cifre, così l'ordine testuale è quello naturale
 * ("9" < "27" < "100"); maiuscole, punteggiatura e spazi vengono normalizzati.
 *
 *   "27 No. 2"  → "000027 no 000002"
 *   "XVI:52"    → "xvi 000052"
 *   "1007"      → "001007"
 */
export function catalogueSortKey(number: string): string {
  return number
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\d+/g, (d) => d.replace(/^0+(?=\d)/, '').padStart(6, '0'))
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
