import { describe, expect, it } from "vitest";
import {
  STORAGE_KEY,
  MAX_RECORDS,
  addRecord,
  loadRecords,
  recordsToCsv,
  totalUsdc,
} from "./earningsLedger.js";

function memoryStorage(initial = null) {
  const data = new Map();
  if (initial !== null) data.set(STORAGE_KEY, initial);
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
  };
}

const base = { date: "2026-01-02", type: "answer", amount: "1.5" };

describe("earningsLedger", () => {
  it("returns [] for missing, malformed or non-array storage", () => {
    expect(loadRecords(memoryStorage())).toEqual([]);
    expect(loadRecords(memoryStorage("{not json"))).toEqual([]);
    expect(loadRecords(memoryStorage('{"a":1}'))).toEqual([]);
  });

  it("rejects non-positive or non-numeric amounts without writing", () => {
    const storage = memoryStorage();
    expect(addRecord(storage, { ...base, amount: "0" })).toBeNull();
    expect(addRecord(storage, { ...base, amount: "-1" })).toBeNull();
    expect(addRecord(storage, { ...base, amount: "abc" })).toBeNull();
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("stores amounts with 7 decimals and defaults the date", () => {
    const storage = memoryStorage();
    addRecord(storage, { type: "answer", amount: "2" });
    const [record] = loadRecords(storage);
    expect(record.amount).toBe("2.0000000");
    expect(record.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(record.question).toBe("");
    expect(record.transaction).toBe("");
  });

  it("prunes to the newest MAX_RECORDS entries", () => {
    const storage = memoryStorage();
    for (let i = 0; i < MAX_RECORDS + 2; i++) {
      addRecord(storage, { ...base, transaction: `tx-${i}` });
    }
    const records = loadRecords(storage);
    expect(records).toHaveLength(MAX_RECORDS);
    expect(records[0].transaction).toBe("tx-2");
    expect(records[records.length - 1].transaction).toBe(`tx-${MAX_RECORDS + 1}`);
  });

  it("neutralizes formula-like reference fields in CSV", () => {
    const csv = recordsToCsv([
      { ...base, question: '=HYPERLINK("https://evil.example","x")', transaction: "+1+1" },
    ]);
    const [, row] = csv.split("\r\n");
    expect(row).toContain('"\'=HYPERLINK(""https://evil.example"",""x"")"');
    expect(row).toContain("'+1+1");
    expect(row).not.toMatch(/(^|,)=/);
  });

  it("exports the header row with CRLF line endings", () => {
    const csv = recordsToCsv([base]);
    expect(csv.split("\r\n")[0]).toBe("Date,Type,Amount (USDC),Question reference,Transaction reference");
    expect(csv.split("\r\n")).toHaveLength(2);
  });

  it("totals 7-decimal strings without float drift", () => {
    expect(totalUsdc([{ amount: "0.1000000" }, { amount: "0.2000000" }])).toBe(0.3);
    expect(totalUsdc([{ amount: "1.2345678" }, { amount: "0.0000002" }])).toBeCloseTo(1.234568, 7);
    expect(totalUsdc([])).toBe(0);
  });
});
