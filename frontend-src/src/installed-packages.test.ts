import { describe, expect, it } from "vitest";
import { belongsToUser, originText } from "./installed-packages";

/** What a reader sees: the words of a sentence and the name in it. */
const wordsOf = (text: ReturnType<typeof originText>): string =>
  typeof text === "string"
    ? text
    : String.raw({ raw: text.strings }, ...text.values)
        .replaceAll(/<[^>]*>/g, "")
        .trim();

describe("the origin of a package", () => {
  it.each([
    { origin: "builtin", label: "Built in", isOwn: false },
    { origin: "user", label: "Yours", isOwn: true },
    {
      origin: "acme_solar",
      originName: "Acme Solar",
      label: "From Acme Solar",
      isOwn: false,
    },
    // An integration can have this domain. Its packages are not those of the user.
    { origin: "user", originName: "Users", label: "From Users", isOwn: false },
    // Only a newer backend knows what it is.
    { origin: "community", label: "From community", isOwn: false },
  ])("$origin with $originName is $label", ({ label, isOwn, ...found }) => {
    expect(wordsOf(originText(found))).toBe(label);
    expect(belongsToUser(found)).toBe(isOwn);
  });
});
