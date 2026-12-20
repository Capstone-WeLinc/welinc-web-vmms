# Product

**VMMMS** means **Vehicle Maintenance & Monitoring Management System**.

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

VMMMS Admin and Operations users manage the fleet and its planned maintenance from the web application. Mechanics and Chief Mechanics use the shared mobile application for their assigned work.

## Product Purpose

VMMMS helps WeLinc Logistics keep fleet vehicles maintained through vehicle and garage records, preventive schedules, work orders, checklists, maintenance history, fuel records, reports, and analytics. Success means users can follow maintenance work from planning through execution and review using current, traceable records.

## Positioning

VMMMS coordinates preventive fleet maintenance across a management web application and mechanic mobile workflows. VRMS remains the system of record for repair tickets and repair costs; VMMMS does not duplicate those records.

## Operating Context

- Admin and Operations use the web application for fleet-wide management and review.
- Mechanics and Chief Mechanics use the shared VRMS/VMMMS mobile application for mobile work.
- Shared authentication and the suite gateway provide identity and service routing. VMMMS consumes shared identities and roles; it does not own account creation or role assignment.
- Maintenance dates, dashboard periods, and scheduled reporting use the Asia/Manila operating timezone where specified by VMMMS behavior.
- The systems are independently deployed services. Cross-system data is exchanged through APIs, not by reading another system's database.

## Capabilities and Constraints

- Fleet records include vehicles and service garages, with lifecycle status and garage assignment.
- Preventive maintenance includes schedules, checklists, work orders, completion records, and maintenance history.
- Fuel records, anomalies, costing, reports, and analytics support operational review.
- Web access is intended for Admin and Operations. Mechanic roles use mobile flows; page access and actions remain role-aware.
- VRMS owns repair tickets and repair costs. BMS owns bookings, trips, and job orders. VMMMS must not create duplicate ownership for those records.
- GPS or telemetry, advanced mechanical-failure prediction, supplier automation, vendor price estimation, payroll/HR, profit calculations, and VRMS repair-ticket administration are out of scope.
- Requirements and acceptance status are tracked separately from code presence. A built feature is not by itself evidence of runtime or user acceptance.

## Evidence on Hand

- Suite architecture and system responsibilities: `../docs/context/suite-overview.md` in the workspace.
- VMMMS scope, ownership limits, requirements, and current evidence notes: `../docs/scope/vmms/index.md` in the workspace.
- Implemented web and mobile workflows are inspectable in the VMMMS repositories. Deployment, integration, and acceptance claims must be checked against their current verification evidence.
- No customer quotes, outcome metrics, or market comparisons are established in this repository; do not invent them.

## Product Principles

- Keep the preventive-maintenance trail connected from vehicle and schedule through work order, checklist, and history.
- Show each role the actions and records it is responsible for.
- Keep system ownership clear and use documented APIs for cross-system information.
- Treat operational records and acceptance evidence as separate sources of truth.
