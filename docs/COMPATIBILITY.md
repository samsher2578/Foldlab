# Website compatibility matrix

Run: 2026-12-02T07:53:12.973Z · Extension 0.2.0 · Browser: Playwright Chromium (chromium-1255, headless, Chrome for Testing build) · Device: Samsung Galaxy Z Fold5, half-folded then folded

Workflow per site: load the page, **Start** (Galaxy Z Fold5, half-folded, Fit), reload once for the mobile UA, check the real tab (top-level document, 690 CSS px width, 2 viewport segments, posture `folded`, touch=5, mobile UA), switch to **Folded** (344 px), screenshot, audit, **Stop**, confirm the original UA/touch/width are restored. The Brandemic page additionally runs a device sweep. This is separate from the automated suites (public sites change; network needed). No CAPTCHA, login, geo or bot protection is bypassed.

| Site                                                                               | Result      | HTTP | Audit findings | Screenshot | Notes                                                                                                                                                                      |
| ---------------------------------------------------------------------------------- | ----------- | ---- | -------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| YouTube                                                                            | **PASS**    | 200  | 3 (0 errors)   | 903x2315px |                                                                                                                                                                            |
| adidas                                                                             | **LIMITED** | 403  | 1 (0 errors)   | 903x2315px | Emulation mechanics worked, but the site answered HTTP 403 (bot/geo protection or missing page). The real page content could not be evaluated; no protection was bypassed. |
| Google                                                                             | **PASS**    | 200  | 11 (0 errors)  | 903x2315px |                                                                                                                                                                            |
| Wikipedia                                                                          | **PASS**    | 200  | 8 (0 errors)   | 903x2315px |                                                                                                                                                                            |
| GitHub                                                                             | **PASS**    | 200  | 60 (0 errors)  | 903x2315px |                                                                                                                                                                            |
| Webflow (public marketing site, built with Webflow)                                | **PASS**    | 200  | 17 (0 errors)  | 903x2315px | Webflow detected                                                                                                                                                           |
| Webflow staging candidate: client-first.webflow.io                                 | **PASS**    | 200  | 30 (0 errors)  | 903x2315px | Webflow detected                                                                                                                                                           |
| Webflow staging: brandemic2027.webflow.io (Freakins portfolio page)                | **PASS**    | 200  | 12 (0 errors)  | 903x2315px | Webflow detected                                                                                                                                                           |
| Local test site                                                                    | **PASS**    | 200  | 1 (0 errors)   | 903x2315px |                                                                                                                                                                            |
| Local site that forbids framing (X-Frame-Options: DENY + CSP frame-ancestors none) | **PASS**    | 200  | 1 (0 errors)   | 903x2315px |                                                                                                                                                                            |
| Local password-protected site (HTTP Basic auth)                                    | **PASS**    | 200  | 1 (0 errors)   | 903x2315px |                                                                                                                                                                            |
| Local Webflow-like fixture                                                         | **PASS**    | 200  | 6 (4 errors)   | 903x2315px | Webflow detected                                                                                                                                                           |

## Brandemic (Freakins portfolio) device sweep

Live page: https://brandemic2027.webflow.io/portfolio/freakins (HTTP 200, Webflow detected). Each step is an `update` on the running simulation (no restart), then a screenshot of the live tab; screenshots in `docs/screenshots/sites/`.

| Step              | Simulated viewport | Visual scale | Horizontal segments | Vertical segments | Posture folded | Horizontal page scroll | Screenshot px |
| ----------------- | ------------------ | ------------ | ------------------- | ----------------- | -------------- | ---------------------- | ------------- |
| flip8-portrait    | 411x960@2.625      | 49%          | False               | False             | False          | False                  | 1079x2520     |
| flip8-half-folded | 411x960@2.625      | 49%          | False               | True              | True           | False                  | 1079x2520     |
| duo-spanned       | 1114x720@2.5       | 65%          | True                | False             | False          | False                  | 2785x1800     |
| fold8-unfolded    | 704x933@2.625      | 50%          | False               | False             | False          | False                  | 1848x2449     |
| fold8-landscape   | 933x704@2.625      | 67%          | False               | False             | False          | False                  | 2449x1848     |
| trifold           | 1080x792@2         | 59%          | False               | False             | False          | False                  | 2160x1584     |

Limitations:

- adidas answered **HTTP 403** to headless Chromium, so its real content was not evaluated (LIMITED). Emulation itself applied correctly; no bot protection was bypassed.
- *.webflow.io coverage: brandemic2027.webflow.io (the requested staging page, public) and Webflow's public Client-First site. No password-protected Webflow staging site was available.
- Headless Playwright Chromium (Chrome for Testing 159), not the installed branded Chrome 158 (cannot load unpacked extensions through automation).
- The tri-fold step shows no viewport segments by design (partial emulation).
- Findings counts are audit output, not a verdict on the sites.
