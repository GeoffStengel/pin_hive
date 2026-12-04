import assert from "node:assert/strict";
import { test } from "node:test";
import { activityHistoryPaths, appendBandwidthSample } from "../js/node-activity.js";

function traffic(sampledAt, total = 0, rate = 0) {
  return { sampledAt, totalIn: String(total), totalOut: String(total), rateIn: rate, rateOut: rate };
}

test("bandwidth history distinguishes measured zero, bad samples and old responses", () => {
  const empty = [];
  assert.equal(activityHistoryPaths(empty, 100_000).count, 0);
  for (const input of [null, { ...traffic(100_000), rateIn: -1 }, { ...traffic(100_000), totalOut: "NaN" }]) {
    assert.equal(appendBandwidthSample(empty, input), empty);
  }
  const measured = appendBandwidthSample(empty, traffic(100_000));
  assert.equal(measured.length, 1);
  assert.equal(measured[0].rateIn, 0);
  assert.equal(appendBandwidthSample(measured, traffic(100_000, 100, 2500)), measured);
  assert.equal(appendBandwidthSample(measured, traffic(99_000)), measured);
  assert.equal(activityHistoryPaths(measured, 100_000).incoming, "M995.00 169.00 L995.00 169.00");
});

test("bandwidth graph separates resets, pauses and missing time without interpolating through them", () => {
  let history = [];
  for (const [at, total, gap] of [
    [100_000, 10, false], [114_000, 25, false], [129_000, 1, false], [144_000, 20, true], [200_000, 31, false]
  ]) history = appendBandwidthSample(history, traffic(at, total, at / 10), gap);
  assert.deepEqual(history.map(({ breakBefore }) => breakBefore), [true, false, true, true, true]);
  const plot = activityHistoryPaths(history, 200_000);
  assert.equal(plot.incoming.match(/M/g).length, 4);
  assert.equal(plot.outgoing.match(/M/g).length, 4);
  assert.equal(plot.ceiling, 20_000);
  assert.deepEqual(activityHistoryPaths(history, 900_000), { incoming: "", outgoing: "", ceiling: 1000, count: 0 });
});

test("bandwidth sampling keeps at most forty points and removes samples outside ten minutes", () => {
  let history = [];
  for (let index = 1; index <= 50; index++) history = appendBandwidthSample(history, traffic(index * 15_000, index, index));
  assert.equal(history.length, 40);
  assert.equal(history[0].sampledAt, 165_000);
  history = appendBandwidthSample(history, traffic(2_000_000, 51, 15));
  assert.equal(history.length, 1);
  assert.equal(history[0].breakBefore, true);
});
