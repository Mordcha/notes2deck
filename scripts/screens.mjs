import { chromium } from "playwright";
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
await p.goto("http://localhost:3000/"); await p.screenshot({ path: "screens/landing.png", fullPage: true });
await p.goto("http://localhost:3000/try"); await p.screenshot({ path: "screens/try.png", fullPage: true });
await p.click("text=Use example notes"); await p.click("text=Make my deck");
await p.waitForSelector(".result", { timeout: 120000 }); await p.screenshot({ path: "screens/try-result.png", fullPage: true });
await b.close();
