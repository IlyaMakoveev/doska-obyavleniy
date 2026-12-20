import { describe, it, expect } from "vitest";
import {
  transition,
  form,
  fileName,
  effective,
  blank,
  rows,
  templates,
  type Theme,
  isStaff,
} from "../../src/model";
const a = blank("20060000-0000-4000-8000-000000000001");
describe("Объявления", () => {
  it("схема", () => expect(form.safeParse(a).success).toBe(true));
  it("не принимает CSS и подмену шаблона", () => {
    expect(
      form.safeParse({
        ...a,
        design_config: { ...a.design_config, css: "abc" },
      }).success,
    ).toBe(false);
    expect(form.safeParse({ ...a, template: "html" }).success).toBe(false);
  });
  it("ограничивает цену и кадр", () => {
    expect(form.safeParse({ ...a, price: "-1" }).success).toBe(false);
    expect(
      form.safeParse({
        ...a,
        images: [{ id: "a", sticker: false, crop: { x: 0, y: 0, zoom: 9 } }],
      }).success,
    ).toBe(false);
  });
  it("переходы", () => {
    expect(transition("draft", "publish")).toBe("pending_review");
    expect(transition("pending_review", "approve")).toBeUndefined();
    expect(transition("published", "draft")).toBeUndefined();
    expect(transition("draft", "publish", false)).toBe("published");
    expect(transition("pending_review", "approve", true, true)).toBe(
      "published",
    );
    expect(transition("removed", "renew")).toBeUndefined();
    expect(isStaff()).toBe(false);
  });
  it("срок", () =>
    expect(effective("published", "2000-01-01")).toBe("expired"));
  it("имя", () => {
    expect(fileName("Куплю 2!")).toBe("КУПЛЮ_2.EXE");
    expect(fileName("")).toBe("NEW_OFFER.EXE");
  });
  it("порядок и раскладка", () => {
    const items = (Object.keys(templates) as Theme[]).map((template) => ({
      ...a,
      template,
    }));
    expect(rows(items.slice(0, 11)).map((g) => g.length)).toEqual([
      2, 3, 3, 2, 1,
    ]);
    expect(rows(items).flat()).toEqual(items);
  });
});
