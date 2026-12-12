# Accessibility Audit Report — Multi Therapy (`eidbc.com`)

**Standard Referenced:** WCAG 2.2 AA  
**Scope:** Static scan of all `73` HTML pages (2026-12-12)

## Static Check Results
| Check | Result | Notes |
| :--- | :--- | :--- |
| `<html lang="...">` | **73 / 73 PASS** | `noLang: []` |
| `<title>` present | **73 / 73 PASS** | `noTitle: []` |
| `<meta name="viewport">` | **73 / 73 PASS** | `noViewport: []` |
| `<img>` `alt` attributes | **73 / 73 PASS** | `imgsNoAltCount: 0` |
| Local asset integrity (10 core pages) | **PASS** | `missingAssets: []` |

## Manual / Browser Checks Still Required (Not Executed)
- Keyboard-only tab order and visible focus rings across every modal and dropdown (critical for patients with cerebral palsy / motor disabilities).
- Screen reader testing (NVDA / VoiceOver).
- Color contrast ratios via Lighthouse / axe DevTools across buttons, badges, and announcement banners.
- 200% zoom and mobile touch-target sizing verification.
