/** Painted sheet has a dielectric coating, including the printed wood finishes. */
export function getSheetAppearance(isWood: boolean, finishType = '') {
  const finish = finishType.toLocaleLowerCase('pl-PL');
  return {
    // Lakierowana blacha lekko odbija niebo – ściany różnią się odcieniem
    // zależnie od kąta, jak w rzeczywistości.
    roughness: isWood ? 0.42 : finish.includes('mat') ? 0.68 : finish.includes('połysk') ? 0.4 : 0.5,
    metalness: isWood ? 0.08 : finish.includes('mat') ? 0.18 : 0.3,
    envMapIntensity: isWood ? 1.1 : 1.05,
  };
}
