// Starts the installed Chrome or Firefox and wraps what the checks need.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Browser, Builder, By, Key } from "selenium-webdriver";
import chrome from "selenium-webdriver/chrome.js";
import firefox from "selenium-webdriver/firefox.js";

export { Key };
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function openBrowser(name) {
  const downloads = fs.mkdtempSync(path.join(os.tmpdir(), "briefready-"));
  const builder = new Builder();
  if (name === "chrome") {
    builder.forBrowser(Browser.CHROME).setChromeOptions(
      new chrome.Options()
        .addArguments("--headless=new", "--window-size=1440,1000", "--hide-scrollbars", "--disable-extensions")
        .setUserPreferences({ "download.default_directory": downloads, "download.prompt_for_download": false }),
    );
  } else {
    builder.forBrowser(Browser.FIREFOX).setFirefoxOptions(
      new firefox.Options()
        .addArguments("-headless", "--width=1440", "--height=1000")
        .setPreference("browser.download.folderList", 2)
        .setPreference("browser.download.dir", downloads)
        .setPreference("browser.download.always_ask_before_handling_new_types", false)
        .setPreference("browser.helperApps.neverAsk.saveToDisk", "text/markdown,application/json")
        // Else Firefox opens JSON downloads in a new tab.
        .setPreference("browser.download.open_pdf_attachments_inline", false),
    );
  }
  builder.setCapability("webSocketUrl", true); // For windows narrower than a browser allows.
  builder.setCapability("unhandledPromptBehavior", "ignore");
  const driver = await builder.build();
  return new Page(driver, downloads);
}

/** Finds buttons by the name a screen reader would use: aria-label, else the text. */
const BUTTON = `return [...document.querySelectorAll("button")].find((e) =>
  e.checkVisibility() && (e.getAttribute("aria-label") ?? e.textContent).trim().replace(/\\s+/g, " ") === arguments[0])`;

class Page {
  constructor(driver, downloads) {
    Object.assign(this, { driver, downloads });
  }

  run(script, ...args) {
    return this.driver.executeScript(script, ...args);
  }

  async until(script, what = script) {
    for (let i = 0; i < 100; i += 1) {
      const value = await this.run(script);
      if (value) return value;
      await sleep(50);
    }
    throw new Error(`Timed out: ${what}`);
  }

  async open(url) {
    await this.driver.get(url);
    await this.until(`return !!document.querySelector("main")`);
  }

  async size(width, height) {
    const bidi = await this.driver.getBidi();
    const context = await this.driver.getWindowHandle();
    const reply = await bidi.send({
      method: "browsingContext.setViewport",
      params: { context, viewport: { width, height } },
    });
    if (reply.type === "error" || reply.error) throw new Error(`setViewport: ${reply.message}`);
  }

  async button(name) {
    for (let i = 0; i < 60; i += 1) {
      const found = await this.run(BUTTON, name);
      if (found) return found;
      await sleep(50);
    }
    throw new Error(`No button "${name}"`);
  }

  hasButton(name) {
    return this.run(`return !!(() => { ${BUTTON} })(...arguments)`.replace("arguments[0]", "name").replace("(() =>", "((name) =>"), name);
  }

  /** A real click: it fails if something covers the button. */
  async click(name) {
    await this.clickElement(await this.button(name));
  }

  async clickCss(css) {
    await this.clickElement(await this.driver.findElement(By.css(css)));
  }

  async clickElement(element) {
    await this.run(`arguments[0].scrollIntoView({ block: "center" })`, element);
    await element.click();
  }

  /** Replaces the text of a field by typing. */
  async type(css, text) {
    const field = await this.driver.findElement(By.css(css));
    await this.run(`arguments[0].scrollIntoView({ block: "center" })`, field);
    // Two calls, because Firefox keeps Ctrl pressed until the end of one.
    await field.sendKeys(Key.chord(Key.CONTROL, "a"));
    await field.sendKeys(text);
  }

  async keys(...keys) {
    await this.driver.switchTo().activeElement().sendKeys(...keys);
  }

  async goTo(part) {
    const step = { requirements: "understand", questions: "decide" }[part];
    await this.clickCss(`#tab-${step ?? "deliver"}`);
    if (!step) await this.clickCss(`#tab-${part}`);
  }

  /** Clicks, waits for the file the browser saves, and returns its text. */
  async download(name) {
    const before = new Set(fs.readdirSync(this.downloads));
    await this.click(name);
    for (let i = 0; i < 100; i += 1) {
      const file = fs
        .readdirSync(this.downloads)
        .find((f) => !before.has(f) && !/\.(part|crdownload|tmp)$/.test(f) && !f.startsWith("."));
      if (file && fs.statSync(path.join(this.downloads, file)).size) {
        await sleep(100);
        const full = path.join(this.downloads, file);
        return { file, path: full, text: fs.readFileSync(full, "utf8") };
      }
      await sleep(50);
    }
    throw new Error(`Nothing was downloaded by "${name}"`);
  }

  async openProject(content) {
    const file = path.join(this.downloads, `open-${process.hrtime.bigint()}.json`);
    fs.writeFileSync(file, content);
    await this.driver.findElement(By.css(`input[type="file"]`)).sendKeys(file);
    await sleep(300);
  }

  /** Answers an open dialog and returns its text, or null if there is none. */
  async dialog(accept) {
    for (let i = 0; i < 10; i += 1) {
      try {
        const alert = await this.driver.switchTo().alert();
        const text = await alert.getText();
        await (accept ? alert.accept() : alert.dismiss());
        return text;
      } catch (error) {
        if (error.name !== "NoSuchAlertError") throw error;
        await sleep(50);
      }
    }
    return null;
  }

  async close() {
    await this.driver.quit();
    fs.rmSync(this.downloads, { recursive: true, force: true });
  }
}
