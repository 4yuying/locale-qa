# Locale Bug Casebook

Run the casebook from the repository root with the same Chromium and report workflow as other Locale QA checks.

```bash
npm run qa -- --casebook fixed --require-coverage data,unicode,journey,a11y
npm run qa -- --casebook broken --out qa-report-casebook.json
npm run qa -- --casebook broken --case raw-roundtrip --json
npm run qa -- --checks journey,a11y --casebook fixed
```

In a source checkout of the repository, `npm run test:scenarios` also runs the casebook regression tests. The installed skill bundle ships no tests.

The first and fourth commands should exit `0`. The second and third intentionally demonstrate failures and should exit `1`. With `--casebook`, the runner starts a fresh loopback demo server and uses one representative viewport by default. Override that with `--viewports` to exercise a narrower layout. The same scenario and independent expected values drive both variants. Fixture code uses the variant to reproduce the behavior. Assertions observe rendered values, the accessibility tree, outgoing payloads, and values returned by the local API.

![Looping animation of Locale QA's raw-roundtrip Unicode casebook showing mixed-script text with 𠮷 and 👩🏽‍💻 returning HTTP 200 on save, losing both characters on API read-back after reload (UNICODE_TEXT_ROUNDTRIP, exit 1), and passing intact in the fixed variant (exit 0)](https://github.com/4yuying/locale-qa/blob/main/references/images/locale-qa-unicode-roundtrip.gif)

*Visual walkthrough of `raw-roundtrip` (`broken` exit `1` vs. `fixed` exit `0`). See the [Visual Showcase](./showcase.md) for additional screenshots, diagrams, and tutorial videos.*

## Cases

| Module | ID | Assertion or user impact |
| --- | --- | --- |
| data | `localized-money` | French and German edits, negative values, grouping spaces and dots, stored precision and EUR |
| data | `focus-blur-precision` | Merely reviewing a rounded display preserves the stored fifth decimal place |
| data | `percentage-scale` | The displayed percent value preserves the intended stored ratio |
| data | `quantity-units` | Changing centimetres to metres preserves the physical quantity |
| data | `calendar-leap-day` | 2024-02-29 survives storage with different browser and app time zones |
| data | `instant-offset` | An instant near the day boundary survives rendering in Kathmandu, which has a 45-minute offset component |
| data | `dst-gap` | A nonexistent New York wall time is rejected and the previous record survives |
| data | `dst-fold` | The product's selected occurrence of a repeated New York wall time is the one stored |
| unicode | `raw-roundtrip` | Mixed scripts, combining marks, supplementary Han, and connected emoji survive API read-back |
| unicode | `grapheme-limit` | Truncation keeps a whole connected emoji and catches broken surrogate boundaries |
| unicode | `nfc-storage` | A decomposed input is stored in the product's declared NFC form |
| unicode | `canonical-search` | An equivalent search string returns the same record ID |
| unicode | `canonical-duplicate` | Equivalent spellings leave one persisted tag |
| unicode | `one-part-name` | The front end and API agree on support for a mononym, then read back the saved name |
| unicode | `international-phone` | UK national and international inputs produce the declared canonical value |
| unicode | `address-country` | Address country changes update field visibility and validation requirements |
| journey | `journey-cart-language` | The locale preference, draft, SKU, quantity, and order survive a language switch |
| journey | `journey-country-required-region` | A newly required field appears, becomes editable, and can be submitted |
| journey | `journey-embedded-language` | A local booking iframe follows the Arabic language and direction change and handles slot selection |
| a11y | `a11y-collection-translation-object` | The computed name includes the visible German label instead of object interpolation |
| a11y | `a11y-validation-translation` | An invalid control updates its computed name, error description, and error reference in French |
| a11y | `a11y-dialog-focus-language` | An open dialog updates to Japanese while retaining the expected focus target and text |

See the [data](../scripts/casebook/data.js), [Unicode](../scripts/casebook/unicode.js), [journey](../scripts/casebook/journey.js), and [a11y](../scripts/casebook/a11y.js) definitions for the field-by-field fixtures, source information, specific test data, and assertions.

## Provenance and limits

The fixtures are independently authored under the project's MIT license. `inspired_by` marks cases based on public reports. They model a related failure and do not run the upstream project's original version. `standard` marks cases based on published specifications. `synthetic` marks examples authored for this project. Each report carries the case origin and its pinned fixture and reference versions.

| Public reference | Status noted when the case was designed |
| --- | --- |
| [Twenty #18355](https://github.com/twentyhq/twenty/issues/18355) | Closed via #18469 |
| [MUI Base UI #1817](https://github.com/mui/base-ui/issues/1817) | Closed via #1905 |
| [react-datepicker #6193](https://github.com/Hacker0x01/react-datepicker/issues/6193) | Closed via #6206 |
| [Joplin #14599](https://github.com/laurent22/joplin/pull/14599) | Merged to the development branch |
| [WooCommerce Stripe #5913](https://github.com/woocommerce/woocommerce-gateway-stripe/issues/5913) | Closed via #5918 |
| [WooCommerce #69352](https://github.com/woocommerce/woocommerce/issues/69352) | Closed via #69395 |
| [Payload #17069](https://github.com/payloadcms/payload/issues/17069) | Fix backported in the 3.x line and included in v3.93.0 |

The local API stores records in memory on the server and supports reads after page reload. Cleanup removes each configured record. The source label distinguishes that read-back from browser storage, a request payload, or what is shown on the page. Phone fixtures use reserved or synthetic data and do not place calls. The booking fixture is local. Browser accessibility and synthetic IME results cover the browser evidence recorded in the reports. Native screen readers and input methods require separate runs. See the [scenario guide](./scenario-doctors.md) for contracts, integration, and CI.
