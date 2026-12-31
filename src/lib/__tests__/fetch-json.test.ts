import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchJpyKrwRate } from "../fx/frankfurter";
import { GoogleVisionOcrProvider } from "../ocr/google-vision";
import { GoogleTranslateProvider } from "../translate/google";

let server: Server;
let respond: (response: ServerResponse) => void;

beforeAll(async () => {
  server = createServer((_request, response) => respond(response));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", (_url: string, init?: RequestInit) => realFetch(local, init));
  // the real limit is 10 seconds
  const realTimeout = AbortSignal.timeout.bind(AbortSignal);
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => realTimeout(ms / 100));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each([
  ["Google Vision", () => new GoogleVisionOcrProvider("test-key").recognize(Buffer.from("photo"))],
  ["Google Translate", () => new GoogleTranslateProvider("test-key").translateBatch(["謎の商品"], "ja", "ko")],
  ["환율", () => fetchJpyKrwRate()],
])("%s call", (service, call) => {
  it.each([
    ["never answers", () => {}],
    ["stops halfway through the body", (response: ServerResponse) => void response.writeHead(200).write('{"da')],
  ])("gives up when the server %s", async (_name, behavior) => {
    respond = behavior;
    await expect(call()).rejects.toThrow(`${service} 응답이 10초 안에 오지 않았습니다`);
  });

  it.each([
    ["before answering", (response: ServerResponse) => void response.destroy()],
    ["halfway through the body", (response: ServerResponse) => void response.writeHead(200).write('{"da', () => response.destroy())],
  ])("says so in Korean when the connection is lost %s", async (_name, behavior) => {
    respond = behavior;
    await expect(call()).rejects.toThrow(`${service} 서버에 연결하지 못했습니다`);
  });
});
