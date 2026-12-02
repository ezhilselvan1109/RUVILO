# RUVILO

## Project Description

**RUVILO** is an offline-first business management mobile application designed to help business owners manage multiple businesses from a single application.

SQLite serves as the primary local data source so all core operations work offline. Google Drive is used strictly for manual and automatic backup and restore, not as a live database or real-time synchronization system.

## Technology Overview

- **Framework:** React Native
- **Language:** TypeScript (mandatory)
- **Platforms:** Android and iOS
- **Local Database:** SQLite (offline-first, primary data source)
- **Backup & Restore:** Google Drive (manual and automatic backups)

## Main Application Modules

- Multi-owner and multi-business management (with strict data isolation by owner and business)
- Employee management
- Attendance tracking
- Salary and payroll
- Salary advances
- Income tracking
- Expense tracking
- Cash management
- Reports
- Google Drive backup and restore

## Current Project Status

- **Phase:** Requirements & Architecture Approved (Documentation Complete; Technical PoC Gate Pending)
- **Status:** Project overview, requirements (`OD-001`–`OD-014`, 7 NFR targets, `FIN-REC-001`), and system/database architecture (`ADR-001`–`ADR-012`, `ARCH-FIX-001`) are approved as of `2026-12-02`. Implementation remains gated on the mandatory `ADR-003` SQLCipher Proof-of-Concept, Expo SDK / RN OS compatibility check, and UI/UX & planning (`TASK-003`).
