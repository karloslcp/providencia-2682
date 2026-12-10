import { describe, expect, it } from "vitest";
import type { PublicData } from "../src/db/public";
import { InstalarPage, OfflinePage } from "../src/views/install";
import { MANIFEST, OFFLINE_URL, PWA_JS, START_URL, SW_JS } from "../src/views/pwa";

const html = async (el: unknown) => String(await (el as { toString(): string | Promise<string> }).toString());

const data = {
  buildingName: "Providencia 2682",
  term: null,
} as unknown as PublicData;

describe("installing as an app", () => {
  it("has a manifest the browsers accept", () => {
    const m = JSON.parse(MANIFEST);
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe(START_URL);
    expect(START_URL.startsWith(m.scope)).toBe(true);
    const sizes = m.icons.filter((i: { type: string }) => i.type === "image/png").map((i: { sizes: string }) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect(m.icons.some((i: { purpose: string }) => i.purpose === "maskable")).toBe(true);
    expect(m.short_name).toBe("Provi 2682");
    expect(m.short_name.length).toBeLessThanOrEqual(12);
  });

  it("keeps regex escapes in the served script", () => {
    // PWA_JS is a template literal: a lone "\d" in it is served as "d". "Ver menos" relies on this one to reset "Ver 5 más".
    expect(PWA_JS).toContain(String.raw`/([?&]ver=)\d+/`);
    const reset = new Function("href", `return href.replace(/([?&]ver=)\\d+/, "$1" + 10);`);
    expect(reset("/app/mi-depto?ver=25#pagos-lista")).toBe("/app/mi-depto?ver=10#pagos-lista");
  });

  it("ships scripts that parse", () => {
    expect(() => new Function(SW_JS)).not.toThrow();
    expect(() => new Function(PWA_JS)).not.toThrow();
  });

  it("the service worker only answers page loads, and only to stand in when offline", () => {
    expect(SW_JS).toContain(`req.mode !== "navigate" || req.method !== "GET"`);
    expect(SW_JS).toContain(JSON.stringify(OFFLINE_URL));
    // It never puts pages or data in the cache: only the offline page, once, at install.
    expect(SW_JS.match(/cache\.(add|put)\w*\(/g)).toEqual(["cache.add("]);
  });

  it("explains the steps for iPhone and Android, without the footer link to itself", async () => {
    const page = await html(<InstalarPage data={data} />);
    expect(page).toContain('id="pasos-iphone"');
    expect(page).toContain('id="pasos-android"');
    expect(page).toContain('rel="manifest"');
    expect(page).toMatch(/src="\/pwa\.js\?v=[0-9a-z]+"/);
    expect(page).toMatch(/href="\/styles\.css\?v=[0-9a-z]+"/);
    expect(page).not.toContain('class="install-link"');
  });

  it("the offline page needs nothing from the network", async () => {
    const page = await html(<OfflinePage />);
    expect(page).toContain("Sin conexión");
    expect(page).not.toMatch(/(href|src)="(https?:)?\//);
  });
});
