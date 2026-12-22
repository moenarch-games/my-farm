/// <reference types="bun-types/test" />

import { expect, test } from "bun:test";
import { createHttpFarmClient, type FarmClientPlatform, type FarmConnectionStatus } from "./index";

class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  static opened: FakeSocket[] = [];
  readyState = FakeSocket.OPEN;

  constructor() {
    super();
    FakeSocket.opened.push(this);
  }

  send() {}

  // Like a browser, `close()` returns before the close event is delivered.
  close() {
    this.readyState = 3;
  }

  deliverClose() {
    this.readyState = 3;
    this.dispatchEvent(new Event("close"));
  }
}

function connectedClient() {
  FakeSocket.opened = [];
  const timers: Array<() => void> = [];
  const statuses: FarmConnectionStatus[] = [];
  const client = createHttpFarmClient("http://farm", "ws://farm", {
    now: () => 0,
    setTimeout: (callback: () => void) => {
      timers.push(callback);
      return 0;
    },
    clearTimeout: () => {},
    WebSocket: FakeSocket,
  } as unknown as FarmClientPlatform);
  const connect = () =>
    client.connect!({ status: (status) => statuses.push(status), catalog() {}, farm() {}, error() {} });
  return { client, connect, timers, statuses };
}

test("a replaced socket closing late leaves the new connection and its commands alone", async () => {
  const { client, connect, timers, statuses } = connectedClient();
  connect()();
  connect();
  let settled = false;
  client
    .command({ expected_version: 0, command: { type: "collect_oven_job" } })
    .catch(() => {})
    .finally(() => { settled = true; });

  FakeSocket.opened[0]!.deliverClose();
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(settled).toBe(false);
  expect(timers).toHaveLength(0);
  expect(statuses).not.toContain("disconnected");
  expect(FakeSocket.opened).toHaveLength(2);
});

test("the live socket closing still reconnects", () => {
  const { connect, timers, statuses } = connectedClient();
  connect();
  FakeSocket.opened[0]!.deliverClose();

  expect(statuses.at(-1)).toBe("disconnected");
  timers[0]!();
  expect(FakeSocket.opened).toHaveLength(2);
});
