import { describe, expect, it } from "vitest";
import { durationLiteral, evalNumber, parseValue, unitFromName } from "./values.js";

describe("evalNumber", () => {
  it("does arithmetic on numbers only", () => {
    expect(evalNumber("7 * 24 * 60 * 60")).toBe(604800);
    expect(evalNumber("1_000")).toBe(1000);
    expect(evalNumber("(15 + 5) * 60")).toBe(1200);
    expect(evalNumber("-1")).toBe(-1);
    expect(evalNumber("ONE_DAY * 7")).toBeNull();
    expect(evalNumber("1 / 0")).toBeNull();
    expect(evalNumber("(1 + 2")).toBeNull();
  });
});

describe("durations", () => {
  it("reads library-style duration strings", () => {
    expect(durationLiteral("7d")).toBe(604800);
    expect(durationLiteral("24h")).toBe(86400);
    expect(durationLiteral("1h 30m")).toBe(5400);
    expect(durationLiteral("15 minutes")).toBe(900);
    expect(durationLiteral("2 weeks")).toBe(1209600);
    expect(durationLiteral("hello")).toBeNull();
    expect(durationLiteral("7 dwarfs")).toBeNull();
  });

  it("takes the unit from a name's last word", () => {
    expect(unitFromName("SESSION_TTL_MS")).toBe("ms");
    expect(unitFromName("timeoutSeconds")).toBe("s");
    expect(unitFromName("lifetime_minutes")).toBe("min");
    expect(unitFromName("MAX_ITEMS")).toBeNull();
    expect(unitFromName("RETENTION_DAYS")).toBe("d");
    expect(unitFromName("days")).toBeNull();
  });
});

describe("parseValue", () => {
  it("reads numbers, strings and booleans", () => {
    expect(parseValue("7 * 24 * 60 * 60;", "SESSION_TTL")).toEqual({
      raw: "7 * 24 * 60 * 60",
      number: 604800,
    });
    expect(parseValue("30,", "TIMEOUT_SECONDS")).toEqual({ raw: "30", number: 30, unit: "s" });
    expect(parseValue("'argon2'")).toEqual({ raw: "'argon2'", text: "argon2" });
    expect(parseValue("true")).toEqual({ raw: "true", text: "true" });
    expect(parseValue("getTimeout()")).toBeNull();
  });

  it("knows milliseconds arithmetic and duration strings", () => {
    expect(parseValue("7 * 24 * 60 * 60 * 1000")).toMatchObject({ number: 604800000, unit: "ms" });
    expect(parseValue('"7d"')).toMatchObject({ number: 604800, unit: "s", text: "7d" });
  });

  it("keeps the default of an environment lookup", () => {
    expect(parseValue("env('SESSION_LIFETIME', 120),", "session.lifetime")).toMatchObject({
      number: 120,
    });
    expect(parseValue('os.getenv("TOKEN_TTL", "3600")')).toMatchObject({ number: 3600 });
    expect(parseValue('Number(process.env.PORT ?? "3000")')).toMatchObject({ number: 3000 });
    expect(parseValue("process.env.TTL || 60")).toMatchObject({ number: 60 });
    expect(parseValue("env('APP_KEY')")).toBeNull();
  });

  it("reads Go, Java, Python and Ruby durations", () => {
    expect(parseValue("24 * time.Hour")).toMatchObject({ number: 86400, unit: "s" });
    expect(parseValue("time.Minute * 15")).toMatchObject({ number: 900, unit: "s" });
    expect(parseValue("Duration.ofDays(7)")).toMatchObject({ number: 604800, unit: "s" });
    expect(parseValue("timedelta(days=7)")).toMatchObject({ number: 604800, unit: "s" });
    expect(parseValue("timedelta(hours=1, minutes=30)")).toMatchObject({ number: 5400 });
    expect(parseValue("30.minutes")).toMatchObject({ number: 1800, unit: "s" });
  });
});
