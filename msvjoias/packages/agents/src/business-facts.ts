export const STORE_LOCATION_ANSWER = "Primeiro piso, em frente à Chilli Beans.";

const LOCATION_TERMS = [
  "onde fica",
  "qual piso",
  "que piso",
  "em que piso",
  "localizacao",
  "endereco",
  "como chegar"
];

export function answerKnownBusinessQuestion(normalizedText: string | null): string | null {
  if (!normalizedText) return null;
  const asksLocation = LOCATION_TERMS.some((term) => normalizedText.includes(term));
  const referencesStore = ["loja", "acium", "sumauma", "shopping"].some((term) => normalizedText.includes(term));
  return asksLocation && referencesStore ? STORE_LOCATION_ANSWER : null;
}
