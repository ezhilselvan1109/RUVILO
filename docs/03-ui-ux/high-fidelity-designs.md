# RUVILO High-Fidelity Visual Designs, Interaction Specs & Review (Step 11)

**Document Version:** `1.0.0` (`2026-12-03`)  
**Phase / Step:** Phase 3 — Step 11 (`COMPLETED` pending Phase 3 Owner Gate)  
**Visual Mockup Assets:** `docs/03-ui-ux/designs/` (`6` high-resolution multi-screen mockups covering both **Dark Ledger** and **Daylight Light** themes)

---

## 1. Visual Mockup Portfolio

| Mockup Asset | Screens Illustrated | Theme Showcase | Link |
|---|---|---|---|
| **Dashboard Command Centre** | `SCR-07` Active Business Dashboard | Dark Ledger (`#0F172A` / `#1E293B`) | [01-dashboard-command-centre.jpg](file:///d:/learning/RUVILO/docs/03-ui-ux/designs/01-dashboard-command-centre.jpg) |
| **Onboarding, Lock & Business Switcher** | `SCR-02` Workspace Setup + `SCR-03`/`SCR-06` Switcher Sheet | Daylight Light (`#F8FAFC`) & Dark Ledger (`#0F172A`) | [02-onboarding-lock-switcher.jpg](file:///d:/learning/RUVILO/docs/03-ui-ux/designs/02-onboarding-lock-switcher.jpg) |
| **Employee Directory & Attendance Board** | `SCR-09` Team Directory + `SCR-11` Daily/Bulk Attendance | Dark Ledger (`#0F172A` / `#1E293B`) | [03-employees-attendance-board.jpg](file:///d:/learning/RUVILO/docs/03-ui-ux/designs/03-employees-attendance-board.jpg) |
| **Payroll Snapshot & Salary Advances** | `SCR-15` Payroll Installments + `SCR-13` Multi-Advance Ledger | Dark Ledger (`#0F172A` / `#1E293B`) | [04-payroll-advances-slip.jpg](file:///d:/learning/RUVILO/docs/03-ui-ux/designs/04-payroll-advances-slip.jpg) |
| **Money Drawer & Consolidated Reports** | `SCR-17` Money Overview + `SCR-23` Owner Consolidated Reports | Dark Ledger (`#0F172A` / `#1E293B`) | [05-money-cash-reports.jpg](file:///d:/learning/RUVILO/docs/03-ui-ux/designs/05-money-cash-reports.jpg) |
| **Google Drive Backup & Restore Safety** | `SCR-24` Drive Backup + `SCR-25` Restore Overwrite Gate | Dark Ledger (`#0F172A` / `#1E293B`) | [06-drive-backup-restore-security.jpg](file:///d:/learning/RUVILO/docs/03-ui-ux/designs/06-drive-backup-restore-security.jpg) |

![RUVILO Dashboard Command Centre](file:///d:/learning/RUVILO/docs/03-ui-ux/designs/01-dashboard-command-centre.jpg)
![Onboarding & Business Switcher](file:///d:/learning/RUVILO/docs/03-ui-ux/designs/02-onboarding-lock-switcher.jpg)
![Employees & Attendance Board](file:///d:/learning/RUVILO/docs/03-ui-ux/designs/03-employees-attendance-board.jpg)
![Payroll & Salary Advances](file:///d:/learning/RUVILO/docs/03-ui-ux/designs/04-payroll-advances-slip.jpg)
![Money Overview & Consolidated Reports](file:///d:/learning/RUVILO/docs/03-ui-ux/designs/05-money-cash-reports.jpg)
![Google Drive Backup & Restore Security](file:///d:/learning/RUVILO/docs/03-ui-ux/designs/06-drive-backup-restore-security.jpg)

---

## 2. Exact High-Fidelity Visual Specifications (Across All `28` Screens)

### 2.1 Color, Surface & Border Hierarchy
- **Dark Ledger (`dark`):** Canvas `#0F172A`, primary card `#1E293B` (`1 dp` `#334155` border), nested surface `#263349`, Cobalt CTA `#3B82F6` (`#FFFFFF` label), Emerald Physical Cash / Inflow `#10B981` / `#22C55E`, Amber warning (`OD-002`, `OD-008`, Half-day, Partial pay) `#F59E0B`, Coral/Red expense `#EF4444`.
- **Daylight Light (`light`):** Canvas `#F8FAFC`, primary card `#FFFFFF` (`1 dp` `#CBD5E1` border), Cobalt CTA `#2563EB`, Dark Ink `#0F172A`, Muted Ink `#475569` / `#64748B`.
- **Semantic Channel Dots (`SCR-07`, `SCR-17`):** Cash `#10B981`, UPI `#8B5CF6`, Bank `#3B82F6`, Card `#F97316`.

### 2.2 Typography & Numerals
- Hero KPIs (`display.hero`: `28 sp` Bold `700` / `34 lh`, `tabular-nums`): Physical Cash Balance on `SCR-07`, `SCR-17`, and Total Outstanding on `SCR-13`.
- Card Headers (`heading.md`: `16 sp` Semibold `600`) and Financial Rows (`body.lg`: `15 sp` Medium `500`, amounts right-aligned with `tabular-nums`).
- Sub-captions (`caption.sm`: `12 sp`, `16 lh`) explain financial boundaries (`Operating Surplus: ₹59,100`, `Excludes cash drawer adjustments & advance principal`, `Currencies never mixed`).

### 2.3 Spacing, Layout & Android Comfort (`OPPO A16 360×780 dp`)
- Root margins `16 dp` horizontal; vertical card cadence `12 dp` (`compactCardGap`); card internal padding `16 dp`.
- Minimum interactive pill/button height **`48 dp`** (`AppButton md: 48 dp`, `lg: 54 dp`), attendance segmented controls (`P/A/H/L/Hol`) `48×48 dp` with `4 dp` inter-pill gutter so dense marking causes zero fat-finger taps.
- Floating bottom action bar inset (`56 dp` bar height + `SafeAreaInsets.bottom`) reserving `96 dp` bottom scroll padding whenever a `+ Add` FAB sits above tabs.

---

## 3. Interaction States & Performant Motion Rules

1. **Tactile Press Feedback:** `Pressable` scales cleanly (`scale: 0.985` in `90 ms`) or shifts surface color to `surfacePressed` with zero heavy blur filters so frame times remain `< 16 ms` (`60 fps`) on MediaTek Helio G35 (`OPPO A16`).
2. **Focus & Validation Feedback:** Input focus switches `1 dp` `#334155` border to `2 dp` `#60A5FA` (`#2563EB` Light); Zod validation failure transitions to `#EF4444` with concise helper message underneath without pushing adjacent buttons outside tap bounds.
3. **Overlay & Guardrail Motion:** Bottom sheets translate on Y-axis (`260 ms` native driver); confirmation modals fade + scale (`0.96 -> 1.0`, `180 ms`) and explicitly honor `AccessibilityInfo.isReduceMotionEnabled()`.
4. **Offline & Async Long-Op States:** Key derivation (`PBKDF2 600,000` at `~112 ms` native Nitro speed) shows deterministic inline button spinner + progress label (`Step 1/4: Creating encrypted snapshot -> AES-256-GCM...`), never freezing the JS UI thread.

---

## 4. Mandatory `10`-Criterion Visual Design Review

Reviewed directly against the rendered mockups (`01`–`06`) and all project governance rules:

| # | Review Criterion | Result | Evidence & Required Phase 4 Refinements |
|---|---|---|---|
| **1** | **Fintech Visual Trust & Restraint** | **`PASS`** | Deep Obsidian Slate (`#0F172A`/`#1E293B`) + clean `1 dp` `#334155` hairlines + Daylight White (`#F8FAFC`/`#FFFFFF`) deliver executive financial clarity free of playful clutter or gradients. |
| **2** | **Hierarchy & Tabular Readability** | **`PASS`** | Cash Balance (`₹42,850.00`), Month Income (`+₹1,42,000`), Paid Expenses (`−₹78,400`), Cash-Basis Net Profit (`+₹63,600`), Payable Salaries (`₹54,500`), and Salary itemized totals align on vertical decimal columns (`tabular-nums`). |
| **3** | **Cash vs Operating Surplus vs Cash-Basis Net Profit vs Payable Salaries (`FIN-REC-001`, `NFR-USABILITY-001`)** | **`PASS`** | Physical Cash Balance (`Emerald` hero) sits structurally separate from Month Income, Paid Expenses, Operating Surplus, **Cash-Basis Net Profit** (labeled strictly as a cash-basis management metric, not accrual/tax accounting), and **Payable Salaries** (separate liability card/pill) across `01`, `04`, and `05`. |
| **4** | **Owner & Business Context Safety** | **`PASS`** | Top header switcher (`Arjun Sharma ▾ | Arjun Mart (INR) ▾`) + switcher modal (`02-onboarding-lock-switcher.jpg`) make active owner, business, and currency explicit before any write. |
| **5** | **Android Comfort & `>= 48 dp` Touch Targets** | **`PASS`** | Attendance `P/A/H/L/Hol` tiles, Switcher cards, `+ Income` / `+ Expense` buttons, and Form controls maintain generous tap height and breathing room for `360 dp` screens (`OPPO A16`). |
| **6** | **Offline-First Honesty (No Fake Cloud Sync)** | **`PASS`** | Dashboard displays calm green `Offline Ready · Encrypted` pill; Backup/Restore (`06-drive-backup-restore-security.jpg`) explicitly names `appDataFolder Only` and `Local Data Is Newer` (`OD-008`). |
| **7** | **Workforce & Human-Readable Status Labels (`OD-002`, `OD-004`, `OD-005`)** | **`PASS` (1 Minor Copy Note in `03`)** | Mockups `02`, `04`, `05`, `06` use clean human-readable labels (`Active`, `Archived`, `Finalized · Snapshot`, `Partially Paid`, `Open`, `Partially Repaid`, `Closed`, `Succeeded`) and `03` spells `"Finalized"` accurately on the right screen (minor `"Dally"` typo for `EMP02` salary type on `03` left card enforced as `"Daily"` in Phase 4). |
| **8** | **Canonical `5`-Tab Navigation Consistency** | **`PASS`** | Mockups `01` (`Home`), `03` (`Team`), and `05` (`Money` & `Reports`) all consistently enforce the canonical 5 bottom tabs (`Home / Money / Team / Reports / More`), reserving `Daily Attendance` and `Run Payroll` as top header pills on `SCR-09`. |
| **9** | **Multi-Currency Consolidation Discipline (`OD-010`)** | **`PASS`** | Mockup `05` right panel isolates consolidated totals under explicit `CURRENCY GROUP: INR (₹)` card (`Cash-Basis Net Profit +₹84,200`, `Total Cash Balance ₹60,970`, separate `Combined Payable Salaries ₹54,500`) with `Currencies never mixed` notice and includes `Archived` businesses cleanly (`Old Kiosk`). |
| **10** | **WCAG AA Contrast & Accessibility Labels** | **`PASS`** | Crisp `#F8FAFC` / `#CBD5E1` on `#1E293B` (`> 7.5:1`), status pills pair color + text (`+`, `−`, lock icon, checkmarks), and `FLAG_SECURE` privacy guards App Lock (`02`) & Restore (`06`). |
