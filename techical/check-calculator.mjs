import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const technical = resolve("techical");
await mkdir(technical, { recursive: true });
const browser = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", [
  "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
  "--remote-debugging-port=0", `--user-data-dir=${resolve(technical, "browser-profile")}`,
  "about:blank",
], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });

let socket;
try {
  const endpoint = await new Promise((accept, reject) => {
    const timeout = setTimeout(() => reject(new Error("Browser startup timed out")), 15000);
    let output = "";
    browser.stderr.on("data", (chunk) => {
      output += chunk;
      const match = output.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) { clearTimeout(timeout); accept(match[1]); }
    });
    browser.once("error", reject);
    browser.once("exit", (code) => {
      clearTimeout(timeout);
      reject(new Error(`Browser exited: ${code}`));
    });
  });

  socket = new WebSocket(endpoint);
  await new Promise((accept, reject) => {
    socket.addEventListener("open", accept, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  const runtimeErrors = [];
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.method === "Runtime.exceptionThrown") runtimeErrors.push(message.params);
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    clearTimeout(entry.timeout);
    if (message.error) entry.reject(new Error(JSON.stringify(message.error)));
    else entry.accept(message.result);
  });
  function send(method, params = {}, sessionId) {
    return new Promise((accept, reject) => {
      const id = ++nextId;
      const timeout = setTimeout(() => reject(new Error(`Timeout: ${method}`)), 15000);
      pending.set(id, { accept, reject, timeout });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const command = (method, params = {}) => send(method, params, sessionId);
  const evaluate = async (expression) => {
    const response = await command("Runtime.evaluate", {
      expression, returnByValue: true, awaitPromise: true,
    });
    assert.equal(response.exceptionDetails, undefined, JSON.stringify(response.exceptionDetails));
    return response.result.value;
  };
  await command("Page.enable");
  await command("Runtime.enable");
  await command("Emulation.setDeviceMetricsOverride", {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await command("Page.navigate", { url: pathToFileURL(resolve("output/index.html")).href });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await evaluate('document.readyState === "complete" && typeof handleAction === "function"')) break;
    await new Promise((accept) => setTimeout(accept, 50));
  }

  const checks = await evaluate(`(() => {
    const result = () => document.getElementById("result").textContent.replace(/\\u202f/g, " ");
    const click = (action, value) => document.querySelector(
      'button[data-action="' + action + '"]' + (value === undefined ? '' : '[data-value="' + value + '"]')
    ).click();
    const key = (key) => document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    const type = (keys) => { for (const character of keys) key(character); };
    const checks = [];
    const expect = (name, expected) => {
      const actual = result();
      if (actual !== expected) throw new Error(name + ': expected ' + expected + ', got ' + actual);
      checks.push(name);
    };
    const run = (keys, expected) => { click("clear"); type(keys); expect(keys, expected); };
    run("2+3=", "5");
    run("9-12=", "-3");
    run("7*8=", "56");
    run("7/2=", "3,5");
    run("0.1+0.2=", "0,3");
    run("1,5+2,5=", "4");
    run(".5+.25=", "0,75");
    run("200+10%=", "220");
    run("200-10%=", "180");
    run("200*10%=", "20");
    run("200/10%=", "2 000");
    run("25%", "0,25");
    run("100+10%+10%=", "121");
    run("2+3*4=", "20");
    run("8+*2=", "16");
    run("2+3==", "8");
    run("5+==", "15");
    run("2+3=7", "7");
    run("2+3=+4=", "9");
    run("123", "123"); key("Backspace"); expect("backspace", "12");
    key("Escape"); expect("escape", "0");
    type("42"); key("Delete"); expect("delete", "0");
    type("12+3"); key("Enter"); expect("enter", "15");
    run("1..2=", "1,2");
    run("5+3", "3"); click("sign"); click("equals"); expect("negative operand", "2");
    run("0", "0"); click("sign"); type(".5"); expect("negative decimal", "-0,5");
    run("4/0=", "Ошибка");
    if (!document.getElementById("message").textContent.includes("ноль")) throw new Error("Missing division error");
    type("9"); expect("recovery after error", "9");
    run("1234567890123", "123 456 789 012");
    run(".0000001%", "1e-9"); type("2"); expect("entry after scientific result", "2");
    click("clear"); click("digit", "6"); click("operator", "*"); click("digit", "7"); click("equals"); expect("mouse buttons", "42");
    click("clear"); type("999999999999*999999999999=");
    for (let index = 0; index < 30; index++) key("=");
    expect("overflow", "Ошибка");
    click("clear");
    if (getComputedStyle(document.querySelector(".keypad")).display !== "grid") throw new Error("CSS did not load");
    return checks;
  })()`);
  console.log(`Passed ${checks.length} browser interaction checks.`);
  assert.deepEqual(runtimeErrors, []);

  for (const [name, width, height] of [["desktop", 1280, 900], ["mobile", 320, 740]]) {
    await command("Emulation.setDeviceMetricsOverride", {
      width, height, deviceScaleFactor: 1, mobile: false,
    });
    await evaluate("new Promise((resolve) => setTimeout(resolve, 250))");
    const layout = await evaluate(`({
      viewport: innerWidth, page: document.documentElement.scrollWidth,
      buttons: [...document.querySelectorAll("button")].every((button) => button.getBoundingClientRect().height >= 44)
    })`);
    assert.ok(layout.page <= layout.viewport, `${name}: horizontal overflow`);
    assert.ok(layout.buttons, `${name}: touch target too small`);
    const screenshot = await command("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
    await writeFile(resolve(technical, `${name}.png`), Buffer.from(screenshot.data, "base64"));
    console.log(`Passed ${name} layout checks (${width}×${height}).`);
  }
  await send("Browser.close");
} finally {
  socket?.close();
  browser.kill();
}
