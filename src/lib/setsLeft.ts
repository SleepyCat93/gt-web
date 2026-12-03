/** What is left of one exercise: «3 series» when none is done yet; «Falta 1 de 2 series» once some are. */
export function setsLeftText(left: number, total: number): string {
  const sets = (n: number) => `${n} ${n === 1 ? 'serie' : 'series'}`;
  if (left === total) return sets(total);
  return `${left === 1 ? 'Falta' : 'Faltan'} ${left} de ${sets(total)}`;
}
