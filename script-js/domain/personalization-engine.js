/**
 * Personalization Engine:
 * Learns the user's individual execution pace (actualMin / estimatedMin)
 * per sphere and globally, so planning adapts to real personal speed
 * rather than generic fixed norms.
 */

export function computeUserSpeedProfile(state) {
  const allTasks = Object.values(state.plannerTasks || {}).flat();
  const withActual = allTasks.filter(
    t => t && t.done && Number(t.actualMin) > 0 && Number(t.estimatedMin) > 0
  );

  if (withActual.length === 0) {
    return {
      globalMultiplier: 1.0,
      sphereMultipliers: {},
      sphereSamples: {},
      sampleCount: 0,
      confidence: "немає даних",
      explanation: "Поки що немає завдань із зафіксованим фактичним часом — використовується стандартна оцінка (1.0×)."
    };
  }

  const clampMultiplier = val => Math.max(0.6, Math.min(2.2, Number(val.toFixed(2))));

  const ratios = withActual.map(t => Number(t.actualMin) / Number(t.estimatedMin));
  const avgGlobal = ratios.reduce((a, b) => a + b, 0) / ratios.length;
  const globalMultiplier = clampMultiplier(avgGlobal);

  const bySphere = {};
  for (const t of withActual) {
    const sphere = t.sphere || "Особисте";
    if (!bySphere[sphere]) bySphere[sphere] = [];
    bySphere[sphere].push(Number(t.actualMin) / Number(t.estimatedMin));
  }

  const sphereMultipliers = {};
  const sphereSamples = {};
  for (const [sphere, list] of Object.entries(bySphere)) {
    sphereSamples[sphere] = list.length;
    const avg = list.reduce((a, b) => a + b, 0) / list.length;
    sphereMultipliers[sphere] = clampMultiplier(avg);
  }

  const confidence =
    withActual.length >= 8 ? "висока" : withActual.length >= 3 ? "середня" : "низька";

  const pctDiff = Math.round((globalMultiplier - 1) * 100);
  let paceText = "відповідає плановому часу";
  if (pctDiff >= 10) paceText = `займає в середньому на ${pctDiff}% більше часу, ніж заплановано`;
  else if (pctDiff <= -10) paceText = `виконується на ${Math.abs(pctDiff)}% швидше, ніж заплановано`;

  return {
    globalMultiplier,
    sphereMultipliers,
    sphereSamples,
    sampleCount: withActual.length,
    confidence,
    explanation: `На основі ${withActual.length} завершених завдань твій темп ${paceText} (коефіцієнт ${globalMultiplier}×, надійність: ${confidence}).`
  };
}

export function predictTaskDuration(task, speedProfile) {
  const est = Math.max(5, Number(task.estimatedMin) || 30);
  const sphere = task.sphere || "Особисте";
  const sphereCount = speedProfile?.sphereSamples?.[sphere] || 0;

  let multiplier = 1.0;
  let source = "стандартна оцінка";

  if (sphereCount >= 3 && speedProfile.sphereMultipliers?.[sphere]) {
    multiplier = speedProfile.sphereMultipliers[sphere];
    source = `персональний темп у сфері «${sphere}» (${sphereCount} спост.)`;
  } else if ((speedProfile?.sampleCount || 0) >= 3) {
    multiplier = speedProfile.globalMultiplier;
    source = `загальний персональний темп (${speedProfile.sampleCount} спост.)`;
  }

  const predictedMin = Math.round((est * multiplier) / 5) * 5;
  return {
    estimatedMin: est,
    predictedMin: Math.max(5, predictedMin),
    multiplier,
    source,
    adapted: Math.abs(multiplier - 1) >= 0.1
  };
}
