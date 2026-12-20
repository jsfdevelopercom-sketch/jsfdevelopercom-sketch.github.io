# Tools tab

Direct visits to /tools and /tools/ open the regular SiliconDoctor workspace on its Tools tab. The generated directory entry uses /?panel=tools internally. The host restores /tools and selects the clinical /tools route before the iframe's first request. The Tools tab skips the old APACHE storage reset and forced reload. Individual tool routes and the bedside entry remain separate. Keep this behavior in scripts/generate_tool_pages.py.

Local Chromium checks passed for direct visits, reloads, Home and Tools switching, trusted child navigation and 22 host layout checks. The generator verified all 848 tools.

---

# APACHE II duplicate guard

The latest two entries initially matched across all nine fields. A separate later read showed one fewer entry and two distinct final rows. No live row was appended or deleted by these checks. The event source cannot be inferred from the rows alone.

The host and standalone form now share the same guarded delivery path. Preview results never authorize an append. A fresh UHID lookup and LIST read validate the current IST month. For more than two records the client requests the final two using the total and verifies the count, offsets and row numbers. An admission with the same trimmed, case-insensitive UHID and admission date is blocked even when other values differ. Only a verified different admission date can be confirmed. The client repeats the checks after confirmation. Incomplete or changed results stop the write. Both paths use the same IndexedDB transaction and single POST. Old active workers without these checks are skipped.

Tests include tests/apache-latest.py, tests/apache-background.py, tests/apache-entry.py, tests/apache-writer.cjs and tests/host-layout.cjs. The guard in ops/apache-ii-writer is a separate server integration, tested on a fake Sheet only. The receiver project remains unavailable. Simultaneous requests from independent devices can race until the actual Apps Script serializes check and append. Do not claim a server-side guarantee based on the website checks.

---

# APACHE II direct records and monthly PDF

The owner confirmed the sheet contains only test or anonymized entries and requested public access. Records opens the current month without a key, file or device registration. Anyone with the public URL can read and download the full selected month. Use only test or anonymized data. The form placeholders now reflect that. Leaving the records view clears the table. Deletion still requires a separate authorized Workspace editor and explicit confirmation.

The prior setup scripts and warning banner have been removed. The sheet destination and submission logic are unchanged. The Apps Script still does not identify the workbook. The COPY issue remains unverified.

Full month PDF exports the verified loaded month locally, independent of search and day filters. The locally served jsPDF 4.2.1 and AutoTable 5.0.9 UMD files come from their npm packages with MIT licenses. The two report fonts are static instances of the existing Manrope variable font covered by Manrope-LICENSE.txt. The PDF contains all nine fields plus sheet row numbers.

tests/apache-layout.py uses intercepted synthetic data and blocked service workers. It verifies direct access on a fresh browser, pagination and all 205 synthetic records in the downloaded PDF with filters applied. The test requires Playwright, Chromium and pdftotext.

---

# APACHE II age and background delivery

The operator reports the active receiver sends rows to a copy. The client only selects a pinned Apps Script deployment and IST month. The receiver does not return workbook identity in its check response. Seven retired URLs returned 403 or 404 on synthetic checks. No verified replacement or writable project was available. Reconcile existing rows and local admission receipts before attempting any resend. No live rows were written, moved or deleted during these checks.

The standalone form at https://www.silicon-doctor.com/tools/apache2 accepts whole years 0–120. The sheet format and adult score calculation are unchanged. Below 18 the form and review identify the limits of adult mortality estimates.

The page registers tools/apache-2/delivery.js as a message-only service worker. It receives the form snapshot synchronously on Submit, checks the pinned connection and current IST month, uses a fresh UHID check if needed, and holds the task open through a single append and its IndexedDB receipt. It has no fetch handler or patient queue. Duplicate admissions still require a live operator confirmation. A missing acknowledgement never triggers an automatic resend. Browsers without an active worker must stay on the page until the keepalive request starts. Loss of connectivity or termination of the entire browser can interrupt delivery.

Run python tests/apache-background.py for the real worker against a loopback substitute with a test connection and key. Run python tests/apache-entry.py for the foreground path with intercepted writes. Keep service workers blocked in interception-only tests since page routes cannot intercept a worker's own network requests. No hospital write is needed for these tests.

---

# Public tool addresses · 19 December 2026

Share https://www.silicon-doctor.com/tools/apache2 for the hospital form. The ICU directory is /tools/apacheicu. Use /tools/apache3 and /tools/apache4 for the other two bedside links. Share public tool names without query parameters, hyphens or a trailing slash. GitHub Pages serves extensionless paths from flat HTML files. Keep existing folder bookmarks working, including the old ICU links.

The catalog has 848 entries. tool-pages.json retains the clinical service's original routes. scripts/generate_tool_pages.py generates the public path map in tool-addresses.js. Names use lowercase letters and numbers. Eleven repeated names use specialty qualifiers on the second entry. Public address updates from embedded tools still require the exact child origin, window and catalogued route. The clinical service URLs, scoring and Sheets destination remain unchanged.

Run python scripts/generate_tool_pages.py --check and python tests/tool-links.py. The local tests verified all 848 mappings, old bookmarks, direct loads, reloads, the ICU directory and embedded navigation. Local host layout passed 22 checks.

---

# APACHE II responsive workspace and records · 19 December 2026

The ICU directory links to /tools/apache-2/?v=sheet-form-7. The guided and all-fields views reuse the original controls and computation. Layout is selected before display and responds to viewport changes without clearing the draft. The four steps group patient details, history and vitals, oxygenation and labs, then review. The score card exposes physiology, age and chronic health contributions. UHID starts a debounced duplicate lookup before a name is entered. The lookup sends only the identifier and current sheet month with connection authentication. A read-only synthetic UHID check passed with the live service.

Records at #records use the existing LIST contract with an operator-entered hospital key. Records are cleared on lock, navigation away and inactivity. This is not individual access control. The legacy shared credential is present in the older website and needs coordinated rotation and access restriction with the original Apps Script owner. Do not publish credentials, patients or screenshots. Do not use the connection key to authorize deletion.

Git history including 7a28766 shows the old Remove control spliced the local KP mortality queue. It did not erase a spreadsheet row. The separate Workspace editor under ops/apache-ii-editor verifies the selected row and requires individual editor access, explicit confirmation, a fresh snapshot and a single-use ticket. Hospital administrator deployment and approval of workbook mappings remain outstanding. No live deletion was performed. No live patient or test row was submitted. The software does not remove backups.

Local Chromium screenshot review included narrow, wide, landscape and desktop layouts. tests/apache-layout.py verified 12 viewport combinations, draft continuity and simulated records, pagination, filters and changed-row refusal. tests/apache-entry.py passed including single-write recovery and the new UHID-only test. tests/apache-editor.cjs passed on fake Sheets. The independent host test passed 22 viewport checks and the generator verified 854 original routes. No physical handset or real editor deployment is claimed.

---

# APACHE II automatic confirmation · 19 December 2026

The operator confirmed that the reported row reached the sheet. The original reply was unavailable, so the specific cause of the missed acknowledgement remains unknown. The ICU form now uses sheet-form-6.

After an uncertain append the form bypasses the pre-submit cache and checks the original month. If the record has not appeared, the form checks once more after two seconds. The check may supply a complete row or row numbers. For numbered matches, the form requests one row at a time from LIST, starting with the newest and checking up to three. It compares all nine fields, including the displayed admission date and predicted mortality. The form excludes known matches from before the write. A verified row marks the local receipt saved. A partial match, unreadable response or failed lookup leaves the receipt pending with a read-only status button. Verification never repeats the write.

The local pending receipt includes a digest of the submitted month and row for recovery after reload. No raw row is stored there. Older pending receipts without this digest require independent verification. The score, write payload, connection and manual retry safeguards are unchanged.

The live LIST schema was checked read-only with a one-row limit. No row values were logged or retained. Chromium recovery tests intercept Google requests, simulate missing replies and compare exact and mismatched records. No test entry was written to the hospital workbook.

---

# APACHE II hospital submission recovery · 19 December 2026

The public ICU entry at /tools/apache-2/ uses sheet-form-5. Previous versions kept a pending receipt even for a definite authentication or row validation rejection. They displayed one warning for rejection, an uncertain write and a blocked retry. The reported entry's actual storage state remains unknown.

Explicit Unauthorized and Bad row responses now release only the matching local pending attempt for manual correction. Other errors keep the duplicate guard. Check status without resending runs the existing monthly lookup, bypassing its pre-submit cache. A possible match cannot confirm an exact row. After two minutes without a match the user can retry from the same form only after independently verifying absence and confirming. No automatic resend. No change to scoring, row order, destination or credentials.

Local Chromium tests passed with intercepted writes including double-click, lost reply, rejection, retry, read-only check and validation. A live synthetic duplicate check returned zero matches. An authenticated POST stripped of the row before transmission returned a row validation rejection with a request reference, and the browser enabled manual retry. No valid live row was sent. Successful append and exact readback remain unverified. No patient data or paid calls used.

---

# Verified public deployment — 18 November 2026

Application1da9404f1f6c18d7f2458d2f2183089007939a9c. GitHub Pages44397054369 and host-layout44397054718 PASS. Public APACHE family, II, III, IV and qSOFA addresses return200 after trailing-slash redirect. Backend application90f601c05b9b1d568341117f34babd242c00c7c8 is live: health204, case-evidence-tools-20261118.1, SHA25676e775b63f8c5a4e8517754e2d8766a5c09e7a80e3aec361249352be14875fed. Actual public-frame APACHE II/III submissions pass at390/1280px (synthetic normal physiology/age50:2/5points); archived original IV form loads45 inputs. Zero paid calls. Original IV remains externally hosted/adult non-CABG, not a new local or clinically qualified implementation. Backend full CI is still running; focused checks and deployment are verified. See backend running handover PDF and docs/evidence/case-evidence-tools-deployed-20261118.json for sanitized receipts. This subsequent handover-only commit does not change application assets.

---

# Individual clinical tool addresses — 18 November 2026

Release tool-addresses-20261118. 848 backend catalogue entries now have their own static public address. The Tools root, four category pages and APACHE family add up to854 generated entry pages. tool-page.js embeds the existing Northflank owner with exact-origin/window message validation and no copied clinical scoring code. The shared original host updates the public address without reloading the active calculator. Scripts/generate_tool_pages.py and tool-pages.json reproduce/verify these pages. Unknown paths are not generated.

Use /tools/apache, /tools/apache-ii, /tools/apache-iii and /tools/apache-iv. APACHE II/III are local deterministic range-selection calculators on the backend; IV uses the archived original author calculator in a sandboxed iframe (adult non-CABG, dependent on Internet Archive). Review its prefilled values. Other discovery-only tools remain discovery-only; unique addresses do not claim executable formula coverage. Ten host viewport/draft/scoring checks pass and854 generated pages verify. Public deployment readback is pending this push. No credential, patient data, spending setting or third-party calculator source was added.

Backend running Markdown/PDF: https://github.com/jsfdevelopercom-sketch/silicondoctor-aidoc-backend/blob/main/docs/handover/latest.pdf . Full source/check details: docs/CaseEvidenceTools20261118.md in the backend. Regenerate with python scripts/generate_tool_pages.py; verify with --check. GitHub Pages serves the generated directories and redirects unsuffixed paths to their trailing-slash addresses.

---

# 26 October 2026 — coherent optional updates and grouped Menu

HTML and ui-release.json now agree on navigation-20261026. The stale HTML/manifest mismatch caused Update to recur forever. client-release.js offers Update/Later inside Menu rather than an overlay. Exact-origin child messages retain busy/unsaved protection and draft preservation before refresh. Menu secondary tools are grouped Clinical tools and Support. Existing visible Home/Tools/Interviews/Chat and route bridge remain. Host Chromium gate: 10 journeys PASS including protected operations, new release reload, notice disappears afterward, calculator draft/scoring preserved. No clinical model or authentication credential changed. Backend companion owns actual archived deletion and shared UI. Fresh deployed verification pending this push.

## Colleague Chat — 23 October 2026

Host navigation now offers Home/Tools/Interviews/Chat. Chat opens signed-in Northflank /chat. Parent retains exact-origin/source-window checks for immersive mode; tools stay in the child. The child owns public session, encrypted outbox, microphone/gallery permissions, ticks and frozen case snapshots. No provider credentials enter this host. Nine local host viewport checks PASS; shared real local Spring/PostgreSQL Chat15 checks PASS. Paid interview completion remains blocked by unreconciled provider usage; mail also needs verified Resend credentials. See backend ChatAndAdmissionReport20261023.md/pdf and latest handover for final deployment receipts. Host release chat-20261023.

## Northflank production routing — 22 October 2026

The clinical iframe, trusted child-message origin, direct fallback link and bot lab now use https://p01--web-preview--mc8f4fqj6c2m.code.run. The shared backend restored the final owner-fenced original snapshot: all26 table hashes/1549 rows and1371 regular-file hashes match. Original Google audiences and record encryption key are retained. Runtime READY and original cumulative daily106.408234425 INR are verified; daily cap210.21237485, monthly original unlimited. Clinical provider acceptance is being tested; READY alone does not prove a finished interview.

Railway blocks even existing-image deployments, so its old hostname compatibility route is prepared but not deployed. Source JVM is frozen and its original database rejects new connections; do not resume it against stale data while Northflank owns production. This website routes directly to Northflank; installed old Android builds need an update until the old-host proxy is permitted. See canonical running backend PDF for exact deployment and continuation evidence.

# Public host navigation — 16 October 2026

The owner requested one SiliconDoctor brand, Home / Tools / Cases tabs, and APACHE II, Sheet records and help inside Menu. The embedded app owns its own header; this host hides its masthead while the app is visible. When APACHE/Sheets/help is open, the host supplies the same three primary tabs and a Menu. No calculator or Sheet save logic was changed.

A trusted `SILICONDOCTOR_HOST_PANEL_V1` message opens only the three allowlisted panels, preserving the existing clinical iframe. Both exact child origin and source window must match. Home/Tools/Cases explicitly open the intended app route. Existing automatic resume, immersive chat, calculator draft and release-update protection are retained. Deep links `?panel=form`, `controls`, `help` open the corresponding host page.

Local host Chromium checks PASS: 21 viewport/accessibility checks with axe-core4.10.3, calculator draft/scoring smoke, trusted Menu/iframe preservation, spoofed immersion rejection and busy update protection. Evidence is under docs/evidence/simple-navigation-20261016. Coordinated app navigation, combined browser tests and release receipts are recorded in the canonical backend running handover below. Follow the exact commit/CI/deployment receipts there; do not infer a deployment from this document alone.

Canonical running PDF: https://github.com/jsfdevelopercom-sketch/silicondoctor-aidoc-backend/blob/main/docs/handover/latest.pdf

Coding plan and progress: https://github.com/jsfdevelopercom-sketch/silicondoctor-aidoc-backend/issues/359

Use `AXE_PATH=/path/to/axe.min.js node tests/host-layout.cjs /path/to/chromium` to repeat the host check. Clinical calculations, source qualification and patient-linked tool results are separate backend tasks; all 848 imported registry entries remain discovery-only. Preserve this handover and update the canonical PDF after each subsequent coding milestone. Do not put client credentials, patient data or screenshots into handovers.
