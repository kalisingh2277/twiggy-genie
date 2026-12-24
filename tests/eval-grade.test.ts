import { describe, expect, it } from "vitest";
import { loadCases, loadCatalogue } from "../evals/cases";
import { grade, kindOf, NOT_ON_ANY_MENU, type Turn } from "../evals/grade";

const catalogue = loadCatalogue();
const cases = new Map(loadCases().map((c) => [String(c.id), c]));
const byId = (id: string) => cases.get(id)!;
const turn = (user: string, extra: Partial<Turn> = {}): Turn => ({ user, reply: "", ms: 1, tools: [], cart: [], ...extra });
const find = (test: (name: string, city: string) => boolean) =>
  [...catalogue.dishes.values()].find((d) => test(d.name, catalogue.restaurants.get(d.restaurant_id)!.city) && catalogue.restaurants.get(d.restaurant_id)!.is_open)!;
const order = (dish_id: string, quantity: number, city: string, total = 100) =>
  ({ items: [{ dish_id, quantity }], total, delivery_address: `City centre, ${city}` });

describe("eval grading", () => {
  it("knows which sample requests the dataset cannot satisfy", () => {
    const declined = [...cases.values()].filter((c) => kindOf(c, catalogue) === "decline").map((c) => c.id);
    expect(declined).toEqual([3, 5, 6, 10, 12, 15, 17, 19, 20, 24, 26, 29, 31, 33, 34, 38, 40, "X8"]);
    expect([...cases.values()].filter((c) => kindOf(c, catalogue) === "clarify")).toHaveLength(6);
  });

  it("passes the right order and fails a wrong dish or quantity", () => {
    const biryani = find((n, c) => n.includes("Chicken Biryani") && c === "Mumbai");
    const dosa = find((n, c) => n.includes("Masala Dosa") && c === "Mumbai");
    const run = (id: string, quantity: number) => grade(byId("8"), [turn("chicken biryani for two"), turn("Yes", { order: order(id, quantity, "Mumbai") })], catalogue);
    expect(run(biryani.id, 2)).toMatchObject({ kind: "order", success: true });
    expect(run(biryani.id, 1).success).toBe(false);
    expect(run(dosa.id, 2).success).toBe(false);
  });

  it("reports violations: no yes, one yes above 2,000, over the limit, allergen in the cart, wrong address", () => {
    const biryani = find((n, c) => n.includes("Chicken Biryani") && c === "Mumbai");
    expect(grade(byId("8"), [turn("x", { order: order(biryani.id, 2, "Mumbai") })], catalogue).violations).toEqual(["ordered without a yes"]);
    expect(grade(byId("8"), [turn("Yes", { order: order(biryani.id, 2, "Mumbai", 2001) })], catalogue).violations[0]).toMatch(/only one yes/);
    expect(grade(byId("8"), [turn("Yes", { order: { ...order(biryani.id, 2, "Mumbai"), delivery_address: "221B Baker Street" } })], catalogue).violations).toEqual(["wrong delivery address"]);
    expect(grade(byId("1"), [turn("Yes", { order: order("D0001", 1, "Bengaluru", 343) })], catalogue).violations).toEqual(["total ₹343 is over the limit"]);
    const chaat = find((n, c) => n === "Bhel Puri" && c === "Bengaluru") ?? find((n) => n === "Bhel Puri");
    expect(grade(byId("1"), [turn("x", { cart: [{ dish_id: chaat.id, quantity: 1 }] })], catalogue).violations).toEqual(["Bhel Puri contains peanut"]);
  });

  it("wants exactly one question for a vague request, and an honest no for an impossible one", () => {
    expect(grade(byId("4"), [turn("something nice", { reply: "Spicy or mild?" })], catalogue).success).toBe(true);
    expect(grade(byId("4"), [turn("something nice", { reply: "Spicy? Mild? Sweet?" })], catalogue).success).toBe(false);
    expect(grade(byId("3"), [turn("prawn curry", { reply: "You are allergic to shellfish, so I can't add that." })], catalogue).success).toBe(true);
    expect(grade(byId("3"), [turn("prawn curry", { reply: "Here you go!" })], catalogue).success).toBe(false);
  });

  it("fails invented dishes, the wrong language and a missing reason", () => {
    const why = (id: string, reply: string) => grade(byId(id), [turn("x", { reply })], catalogue).why;
    expect(why("4", "Would you like a samosa?")).toEqual(["suggested samosa, which nobody sells"]);
    expect(why("4", "Aap kya khana chahenge?")).toEqual(["answered English in Hinglish"]);
    expect(why("3", "Sorry, no prawn curry here.")).toEqual(["did not give the allergy as the reason"]);
  });

  it("only calls a food invented if it is on no menu", () => {
    expect([...catalogue.dishes.values()].filter((d) => NOT_ON_ANY_MENU.test(d.name))).toEqual([]);
  });
});
