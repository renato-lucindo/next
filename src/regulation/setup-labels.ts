export const seriesFormatLabels = {
  single: "Jogo único",
  two_leg: "Ida e volta",
  best_of_3: "Melhor de 3",
  best_of_5: "Melhor de 5",
  best_of_7: "Melhor de 7",
};

export function extraLabel(position: number) {
  return position === 3
    ? "terceiros"
    : position === 2
      ? "segundos"
      : `${position}º colocados`;
}
