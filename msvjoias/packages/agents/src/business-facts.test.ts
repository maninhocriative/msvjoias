import { describe, expect, it } from "vitest";
import { answerKnownBusinessQuestion, STORE_LOCATION_ANSWER } from "./business-facts";

describe("answerKnownBusinessQuestion", () => {
  it.each([
    "em que piso do sumauma fica a loja?",
    "onde fica a acium no shopping?",
    "qual piso da loja?",
    "como chegar na acium do sumauma?"
  ])("answers the store location for: %s", (question) => {
    expect(answerKnownBusinessQuestion(question)).toBe(STORE_LOCATION_ANSWER);
  });

  it("does not guess unrelated locations", () => {
    expect(answerKnownBusinessQuestion("onde fica meu pedido?")).toBeNull();
  });
});
