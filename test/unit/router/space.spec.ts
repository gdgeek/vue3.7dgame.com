import { createMongoAbility } from "@casl/ability";
import { describe, expect, it } from "vitest";
import { useRouter } from "@/router";
import { AbilityRouter, UpdateAbility } from "@/utils/ability";

describe("space authoring navigation", () => {
  it("registers Space as a private workspace route", () => {
    const route = useRouter().resolve("/space");
    expect(route.name).toBe("Space");
    expect(route.meta.private).toBe(true);
  });

  it.each(["user", "manager", "admin", "root"])(
    "allows the %s role to open Space",
    (role) => {
      const ability = createMongoAbility();
      UpdateAbility(ability, [role], 7);
      const space = new AbilityRouter("/space");
      expect(ability.can("open", space)).toBe(true);
      expect(ability.can("goto", space)).toBe(true);
    }
  );

  it("does not expose Space to a guest", () => {
    const ability = createMongoAbility();
    UpdateAbility(ability, [], 0);
    expect(ability.can("goto", new AbilityRouter("/space"))).toBe(false);
  });
});
