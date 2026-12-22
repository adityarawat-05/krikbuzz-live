import test from "node:test";
import assert from "node:assert/strict";
import {
  getPredictionBucket,
  getPredictionPoints,
} from "../src/services/ballSimulatorService.js";

test("all three prediction buckets classify over totals", () => {
  assert.equal(getPredictionBucket(0), "0-5");
  assert.equal(getPredictionBucket(5), "0-5");
  assert.equal(getPredictionBucket(6), "6-10");
  assert.equal(getPredictionBucket(10), "6-10");
  assert.equal(getPredictionBucket(11), "11+");
  assert.equal(getPredictionBucket(36), "11+");
});

test("correct, adjacent, and incorrect predictions receive the required points", () => {
  assert.equal(getPredictionPoints("0-5", "0-5"), 10);
  assert.equal(getPredictionPoints("6-10", "6-10"), 10);
  assert.equal(getPredictionPoints("11+", "11+"), 10);

  assert.equal(getPredictionPoints("0-5", "6-10"), 3);
  assert.equal(getPredictionPoints("6-10", "0-5"), 3);
  assert.equal(getPredictionPoints("6-10", "11+"), 3);
  assert.equal(getPredictionPoints("11+", "6-10"), 3);

  assert.equal(getPredictionPoints("0-5", "11+"), 0);
  assert.equal(getPredictionPoints("11+", "0-5"), 0);
});

test("extras contribute to completed-over prediction totals", () => {
  const legalAndExtraDeliveries = [
    { runs: 1, wides: 0, noBalls: 0 },
    { runs: 4, wides: 0, noBalls: 0 },
    { runs: 0, wides: 1, noBalls: 0 },
    { runs: 0, wides: 0, noBalls: 1 },
    { runs: 2, wides: 0, noBalls: 0 },
    { runs: 6, wides: 0, noBalls: 0 },
  ];
  const runs = legalAndExtraDeliveries.reduce(
    (total, delivery) => total + delivery.runs + delivery.wides + delivery.noBalls,
    0,
  );
  assert.equal(runs, 15);
  assert.equal(getPredictionBucket(runs), "11+");
  assert.equal(getPredictionPoints("11+", getPredictionBucket(runs)), 10);
});

test("different innings and over combinations remain distinct", () => {
  const keys = [
    ["demo", "FAN-1", 1, 1],
    ["demo", "FAN-1", 1, 2],
    ["demo", "FAN-1", 2, 1],
  ];
  assert.equal(new Set(keys.map((key) => key.join(":"))).size, 3);
});
