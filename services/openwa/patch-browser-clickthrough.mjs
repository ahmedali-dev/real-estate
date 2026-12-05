import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const PATCH_MARKER = 'openwa-continue-in-browser-clickthrough-v1';
const SOURCE_ANCHOR = `await this.page.goto(this.waWebUrl, {
			waitUntil: "domcontentloaded",
			timeoutMs: this.navigationTimeoutMs
		});`;

/**
 * OpenWA 5.10 does not expose its Puppeteer page until client startup has
 * finished. Patch its pinned runtime at the navigation boundary so WhatsApp's
 * optional download interstitial can be dismissed before OpenWA waits for QR.
 */
export async function patchWhatsAppBrowserClickthrough() {
  const requireFromOpenWa = createRequire(import.meta.url);
  const openWaEntry = requireFromOpenWa.resolve('@open-wa/wa-automate');
  const requireFromOpenWaEntry = createRequire(openWaEntry);
  const coreEntry = requireFromOpenWaEntry.resolve('@open-wa/core');
  const source = await readFile(coreEntry, 'utf8');

  if (source.includes(PATCH_MARKER)) return;
  if (!source.includes(SOURCE_ANCHOR)) {
    throw new Error(
      'OpenWA browser click-through patch could not find its 5.10 navigation hook. Check the OpenWA version before starting WhatsApp.'
    );
  }

  const replacement = `${SOURCE_ANCHOR}
		const continuedInBrowser = await this.page.evaluate(async () => {
			const allowedHosts = new Set(["web.whatsapp.com", "www.whatsapp.com", "whatsapp.com"]);
			if (!allowedHosts.has(location.hostname)) return false;
			const acceptedLabels = new Set(["continue in browser", "continue to whatsapp web", "use whatsapp web"]);
			const findContinueAction = () => Array.from(document.querySelectorAll("a, button, [role=button]"))
				.filter((element) => {
					const label = (element.innerText || element.textContent || element.getAttribute("aria-label") || "")
						.replace(/\\s+/g, " ").trim().toLowerCase();
					const style = getComputedStyle(element);
					const rect = element.getBoundingClientRect();
					return acceptedLabels.has(label) && style.visibility !== "hidden" && style.display !== "none" && rect.width > 0 && rect.height > 0;
				});
			const existing = findContinueAction()[0];
			if (existing) { existing.click(); return true; }
			return await new Promise((resolve) => {
				let settled = false;
				const finish = (clicked) => {
					if (settled) return;
					settled = true;
					observer.disconnect();
					clearTimeout(timer);
					resolve(clicked);
				};
				const check = () => {
					const action = findContinueAction()[0];
					if (action) { action.click(); finish(true); }
				};
				const observer = new MutationObserver(check);
				observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true });
				const timer = setTimeout(() => finish(false), 6000);
				check();
			});
		});
		if (continuedInBrowser) this.logger.info("whatsapp_web_continue_in_browser_clicked");`;

  await writeFile(coreEntry, source.replace(SOURCE_ANCHOR, replacement), 'utf8');
}
