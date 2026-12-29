// Adapt the historical Quasquara charts to the aggregate response contract.
// Marginal distributions are not individual answers and must never be expanded
// into fictional respondent records.
export function projectQuasquaraResults(stats) {
  if (!stats || !Number.isSafeInteger(stats.totalResponses) || stats.totalResponses <= 0) {
    return null;
  }

  const values = (field) => stats.byField?.[field]?.values ?? {};
  const count = (field, option) => {
    const n = Object.hasOwn(values(field), option) ? values(field)[option] : 0;
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;
  };
  const series = (field, options) =>
    options.map((option) => {
      const [key, name] = Array.isArray(option) ? option : [option, option];
      return { name, value: count(field, key) };
    });
  const average = (field) => {
    // HTML inputs historically produce strings; both strings and numeric
    // answers are represented by the same histogram keys.
    let sum = 0;
    let n = 0;
    for (let score = 1; score <= 5; score++) {
      const occurrences = count(field, String(score));
      sum += score * occurrences;
      n += occurrences;
    }
    return n ? sum / n : null;
  };

  return {
    connaissanceData: series("connaissanceQuasquara", ["Oui", "Non"]),
    positionData: series("positionQuasquara", [
      "Maintien", "Retrait", ["Sans", "Sans avis"], ["NoAnswer", "Je préfère ne pas répondre"],
    ]),
    decisionData: series("quiDecide", [
      "Justice", "Élus locaux", ["Référendum des habitants", "Référendum"], "Autre",
    ]),
    horaireConseilData: series("horaireConseil", [
      "Oui", "Non", "Je ne sais pas", "Je préfère ne pas répondre",
    ]),
    satisfactionMoyenne: average("satisfactionDemocratie"),
    declinMoyen: average("declinVille"),
    referendumData: series("favorableReferendum", ["Oui", "Non", ["Selon", "Selon sujets"]]),
    sujetsData: series("sujetsReferendum", [
      "urbanisme", "culture", "budget", "environnement", "patrimoine", "autre",
    ]).filter(({ value }) => value > 0),
    totalResponses: stats.totalResponses,
  };
}
