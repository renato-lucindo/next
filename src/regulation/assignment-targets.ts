import type { RegulationDefinition } from "./persistence-contract";

/** Where a game can be placed. Groups of several phases say which phase. */
export function assignmentTargets(definition: RegulationDefinition) {
  const several = definition.groupPhases.length > 1;
  return [
    ...definition.groupPhases.flatMap((p) =>
      p.groups.map((g) => ({
        value: `g:${g.id}`,
        label: several && g.name !== p.name ? `${p.name} · ${g.name}` : g.name,
      })),
    ),
    ...definition.series.map((s) => ({ value: `s:${s.id}`, label: s.name })),
  ];
}
