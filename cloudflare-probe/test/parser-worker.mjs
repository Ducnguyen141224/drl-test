import { parseEvents } from "../src/worker.mjs";
import { inspectLogin } from "../src/login.mjs";

export default {
  async fetch(request) {
    const parser = new URL(request.url).pathname === "/login" ? inspectLogin : parseEvents;
    return Response.json(await parser(new Response(await request.text(), {
      headers: { "content-type": "text/html; charset=utf-8" },
    })));
  },
};
