# Graph Report - lasmunecasderamon-dashboard (2026-11-28)

## Corpus Check

- 447 files · ~99,607 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 4 file(s) not represented in the graph (top: (none) 3,
  .example 1)

## Summary

- 2598 nodes · 4796 edges · 220 communities (70 shown, 150 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 5 edges
  (avg confidence: 0.89)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)

- JSON and API Types
- Architecture and Test Scripts
- Role and Service Workflows
- Account Cancellation Routes
- Advance Balance Workflows
- Business Request Contracts
- Project Dependencies
- Kiosk Session Types
- Bar Inventory Screens
- Attendance and Category APIs
- Commissions and Inventory Screens
- Bar Sales APIs
- Route Handler Operations
- Service Release Routes
- Notifications and Error Pages
- Frontend Dependencies
- Account and Return Workflows
- Settings and Biometrics
- Audit Log and Detail Routes
- Transfer UI Components
- User and Release Helpers
- Register and Authentication APIs
- TypeScript Configuration
- Purchases and Stock Screens
- Sales Dashboard Views
- Dependency Overrides
- Configuration and Security APIs
- Product Category Screens
- Client Management APIs
- Advance and Tips Screens
- Security Reporting APIs
- Dashboard Analytics Screens
- Service Notification APIs
- Payroll Calendar Screens
- Account Management APIs
- Orders and Closing APIs
- Cash Register Screens
- Calendar and Configuration APIs
- Cash Register Reports
- Hostess Commission Screens
- Test Configuration
- Attendance Management Screens
- Gratuity and Commission Screens
- Orders Management Screens
- Shared UI Configuration
- Administrative Request APIs
- Cancellation Request Types
- Help and Reporting Screens
- Bulk Attendance APIs
- Employee Confirmation Layouts
- Ticket and User APIs
- Web Security Configuration
- Container and Confirmation APIs
- Summary and Timer APIs
- File and Platform Configuration
- Root Layout and Metadata
- Architecture Layers
- Runtime Dependencies
- QR and Authentication Layouts
- Inventory Reordering APIs
- Kiosk Session APIs
- Advance Request APIs
- Attendance and QR APIs
- Product Upload APIs
- Workspace Dependencies
- Account and Returns Screens
- Detail and Dynamic APIs
- Health and Ping APIs
- Rules and Sales APIs
- Product Management APIs
- CORS and Security Helpers
- Customer Board APIs
- Security and Rate Limit Patterns
- Reception and Inventory APIs
- Meals and Commission APIs
- Commission and Notification APIs
- Product Photo Processing
- Room Management APIs
- Advance Request Routes
- Ticket Inventory Routes
- User Image Routes
- Client Management Routes
- Ticket Request APIs
- Kiosk Polling and Notifications
- Notifications and SSE
- Expired Inventory Routes
- Inventory Reconciliation APIs
- Active Order SSE
- Biometric Device APIs
- Floorplan Test Page
- Next Build Configuration
- Credential Management APIs
- Video Streaming APIs
- Product Unit APIs
- Purchase Inventory APIs
- Receipt Generation APIs
- CI Quality Standards
- Quincho Leaderboards
- Cash Movement APIs
- Device Snapshot APIs
- Device Photo APIs
- User File APIs
- Print Workflow APIs
- Public User APIs
- Attendance Helpers
- Collector Service Modules
- Biometric Status Modules
- Kiosk Device APIs
- Biometric Enrollment Modules
- Deep Link Pages
- Deep Link Routing Pages
- Application Home Metadata
- Initialization and Attendance
- Lint Configuration
- PostCSS and Styling
- Sales API Contracts
- Service API Contracts
- Validation Helpers
- Security Package Dependencies
- UI Variant Dependencies
- Utility Class Dependencies
- Command Palette Dependencies
- Date Utility Dependencies
- Drag and Drop Dependencies
- Video and Media Dependencies
- Form Validation Dependencies
- PDF Capture Dependencies
- Authentication Package Dependencies
- Barcode Package Dependencies
- PDF Table Dependencies
- Runtime Inference Dependencies
- PostgreSQL Package Dependencies
- QR Code Dependencies
- Checkbox UI Dependencies
- Dialog UI Dependencies
- Dropdown UI Dependencies
- Select UI Dependencies
- UI Slot Dependencies
- Tabs UI Dependencies
- Toggle UI Dependencies
- Tooltip UI Dependencies
- Date Picker Dependencies
- Form Handling Dependencies
- Email Delivery Dependencies
- Image Processing Dependencies
- Tailwind Merge Dependencies
- Tailwind Build Dependencies
- SMS Gateway Dependencies
- Search Debounce Dependency
- Theme Engine Dependency
- Cover Delivery Workflows
- MCP Admin Sessions

## God Nodes (most connected - your core abstractions)

1. `next` - 276 edges
2. `scripts` - 71 edges
3. `react` - 57 edges
4. `lucide-react` - 39 edges
5. `overrides` - 26 edges
6. `boneyard-js` - 25 edges
7. `sonner` - 25 edges
8. `compilerOptions` - 18 edges
9. `zod` - 14 edges
10. `allowBuilds` - 14 edges

## Surprising Connections (you probably didn't know these)

- `Cross-Cutting API Protections` --semantically_similar_to-->
  `withRoute Request Wrapper` [INFERRED] [semantically similar] API.md →
  ARCHITECTURE.md
- `Dashboard Quality Pipeline` --conceptually_related_to-->
  `CI Quality and Tests Workflow` [INFERRED] README.md → AGENTS.md
- `withRoute Request Wrapper` --references-->
  `Route Authentication and Permissions` [EXTRACTED] ARCHITECTURE.md → API.md
- `withRoute Request Wrapper` --references--> `Per-IP Rate Limits` [EXTRACTED]
  ARCHITECTURE.md → API.md
- `withRoute Request Wrapper` --references--> `Request ID Tracing` [EXTRACTED]
  ARCHITECTURE.md → API.md

## Import Cycles

- None detected.

## Hyperedges (group relationships)

- **Dashboard Application Layers** — architecture_frontend_layer,
  architecture_api_layer, architecture_business_layer,
  architecture_transaction_layer, architecture_postgresql_database [EXTRACTED
  1.00]
- **Shared API Route Protection Stack** — architecture_withroute_wrapper,
  api_route_auth_and_permissions, api_per_ip_rate_limits,
  api_request_id_tracing, api_mutation_audit_logging [EXTRACTED 1.00]

## Communities (220 total, 150 thin omitted)

### Community 0 - "JSON and API Types"

Cohesion: 0.04 Nodes (19): POST, GET, POST, POST, dynamic, GET, DELETE, DELETE
(+11 more)

### Community 1 - "Architecture and Test Scripts"

Cohesion: 0.03 Nodes (71): scripts, arquitectura, arquitectura:excepciones,
arquitectura:json, arquitectura:limites, audit:web:quality,
audit:web:quality:ci, audit:web:quality:json (+63 more)

### Community 2 - "Role and Service Workflows"

Cohesion: 0.05 Nodes (29): GET, GET, GET, GET, POST, POST, GET, PATCH (+21 more)

### Community 3 - "Account Cancellation Routes"

Cohesion: 0.05 Nodes (24): POST, POST, POST, DELETE, GET, PUT, PATCH, GET (+16
more)

### Community 4 - "Advance Balance Workflows"

Cohesion: 0.05 Nodes (25): PUT, dynamic, GET, GET, GET, GET, GET, GET (+17 more)

### Community 5 - "Business Request Contracts"

Cohesion: 0.09 Nodes (26): GET, POST, ConfirmarAnulacionCuentaContent(),
ConfirmarAnulacionCuentaPage(), SolicitudCuenta, ConfirmarAnticipoContent(),
ConfirmarAnticipoPage(), SolicitudAnticipo (+18 more)

### Community 6 - "Project Dependencies"

Cohesion: 0.04 Nodes (47): devDependencies,
@asteasolutions/zod-to-openapi@^9.1.0, compression-webpack-plugin@^12.0.0,
cross-env@^10.1.0, dotenv@^18.0.9, eslint@^9.39.5, eslint-config-next@16.4.6,
exceljs@^4.4.0 (+39 more)

### Community 7 - "Kiosk Session Types"

Cohesion: 0.06 Nodes (17): Challenge, Estado, KioskConfig, KioskUser,
AnulacionOrigen, Entrada, EntradasPage(), EstadoCover (+9 more)

### Community 9 - "Attendance and Category APIs"

Cohesion: 0.06 Nodes (20): GET, DELETE, GET, PATCH, PUT, PUT, DELETE, GET (+12
more)

### Community 11 - "Bar Sales APIs"

Cohesion: 0.13 Nodes (16): GET, GET, GET, GET, GET, GET, GET, GET (+8 more)

### Community 13 - "Service Release Routes"

Cohesion: 0.06 Nodes (14): POST, POST, POST, GET, POST, PATCH, PATCH, GET (+6
more)

### Community 14 - "Notifications and Error Pages"

Cohesion: 0.06 Nodes (3): Notification, notificationDate(), Notifications()

### Community 15 - "Frontend Dependencies"

Cohesion: 0.05 Nodes (38): dependencies, @dnd-kit/core@^6.3.1,
@dnd-kit/sortable@^10.0.0, ioredis@^6.0.0, jspdf@4.2.1, next@16.4.6,
@preact/signals-react@^3.12.0, @radix-ui/react-alert-dialog@1.2.1 (+30 more)

### Community 16 - "Account and Return Workflows"

Cohesion: 0.06 Nodes (14): POST, POST, GET, GET, PUT, DELETE, GET, PATCH (+6
more)

### Community 18 - "Audit Log and Detail Routes"

Cohesion: 0.06 Nodes (15): GET, GET, GET, DELETE, GET, GET, POST, GET (+7 more)

### Community 19 - "Transfer UI Components"

Cohesion: 0.07 Nodes (9): buildPageItems(), categoryKey(), PAGE_SIZE_OPTIONS,
TransferDetailButton(), TransferPagination(), TransferPaginationProps,
TransferPhoto(), TransfersContent() (+1 more)

### Community 22 - "User and Release Helpers"

Cohesion: 0.07 Nodes (5): DeleteUserConfirmModal, EnrollBiometricDialog,
UserDetailsModal, UserFormModal, Users()

### Community 23 - "Register and Authentication APIs"

Cohesion: 0.08 Nodes (6): POST, GET, POST, POST, POST, GET

### Community 25 - "TypeScript Configuration"

Cohesion: 0.07 Nodes (27): compilerOptions, allowJs, esModuleInterop,
incremental, isolatedModules, jsx, lib, module (+19 more)

### Community 30 - "Dependency Overrides"

Cohesion: 0.08 Nodes (26): overrides, axios, baseline-browser-mapping,
body-parser, brace-expansion@1, dompurify, fast-uri, fast-xml-parser (+18 more)

### Community 31 - "Configuration and Security APIs"

Cohesion: 0.08 Nodes (7): esClaveTwilio(), GET, PUT, GET, POST, GET, POST

### Community 33 - "Client Management APIs"

Cohesion: 0.08 Nodes (24): expo-server-sdk@^7.2.0, koffi@^3.3.5, motion@^14.7.1,
@radix-ui/react-accordion@1.3.1, @radix-ui/react-separator@1.2.0,
@radix-ui/react-toggle@1.2.1, recharts@3.10.1, server-only@^0.0.1 (+16 more)

### Community 34 - "Advance and Tips Screens"

Cohesion: 0.09 Nodes (3): TabType, CajaAviso(), OvertimePage()

### Community 35 - "Security Reporting APIs"

Cohesion: 0.09 Nodes (10): GET, MIME_TYPES, runtime, CAJERO_PERMISSIONS, POST,
GET, MIME_TYPES, runtime (+2 more)

### Community 36 - "Dashboard Analytics Screens"

Cohesion: 0.10 Nodes (5): BarmanDashboard, Dashboard(), DashboardStatsCards,
GeneralDashboard(), MiniSalesChart

### Community 37 - "Service Notification APIs"

Cohesion: 0.10 Nodes (10): POST, GET, GET, GET, PATCH, POST, POST, DELETE (+2
more)

### Community 39 - "Account Management APIs"

Cohesion: 0.11 Nodes (8): GET, POST, GET, POST, GET, POST, DELETE, PUT

### Community 40 - "Orders and Closing APIs"

Cohesion: 0.11 Nodes (7): POST, POST, POST, GET, PATCH, POST, PUT

### Community 43 - "Calendar and Configuration APIs"

Cohesion: 0.11 Nodes (8): GET, GET, GET, DELETE, GET, PUT, POST, POST

### Community 44 - "Cash Register Reports"

Cohesion: 0.12 Nodes (8): GET, runtime, GET, mensajeEnvioFallido(), POST, GET,
runtime, POST

### Community 46 - "Test Configuration"

Cohesion: 0.20 Nodes (3): dotenv, vitest, hostLocal

### Community 47 - "Attendance Management Screens"

Cohesion: 0.12 Nodes (5): AsistenciaForm, AttendanceFilters, AttendancePage(),
AttendanceStatsCard, AttendanceTable

### Community 51 - "Shared UI Configuration"

Cohesion: 0.11 Nodes (18): aliases, components, hooks, lib, types, ui, utils,
iconLibrary (+10 more)

### Community 52 - "Administrative Request APIs"

Cohesion: 0.12 Nodes (3): GET, POST, GET

### Community 53 - "Cancellation Request Types"

Cohesion: 0.13 Nodes (7): Candidato, porcentaje(), PruebaBiometricaPage(),
Resultado, ConfirmarAnulacionEntradaContent(), ConfirmarAnulacionEntradaPage(),
SolicitudAnulacionEntrada

### Community 54 - "Help and Reporting Screens"

Cohesion: 0.14 Nodes (7): faqData, resources, CashRegisterReport,
CommissionsReport, ReportsPage(), reportTypes, SalesReport

### Community 56 - "Bulk Attendance APIs"

Cohesion: 0.12 Nodes (6): POST, GET, POST, DELETE, dynamic, POST

### Community 57 - "Employee Confirmation Layouts"

Cohesion: 0.12 Nodes (7): metadata, metadata, metadata, metadata, metadata,
react@^19.3.1, react

### Community 58 - "Ticket and User APIs"

Cohesion: 0.15 Nodes (6): dynamic, dynamic, GET(), POST(), rechazo(), TEXT_PLAIN

### Community 59 - "Web Security Configuration"

Cohesion: 0.12 Nodes (3): ALLOWED_ORIGINS, config, CREDENTIAL_RATE_LIMIT_PATHS

### Community 61 - "Container and Confirmation APIs"

Cohesion: 0.14 Nodes (6): POST, GET, POST, GET, GET, GET

### Community 62 - "Summary and Timer APIs"

Cohesion: 0.13 Nodes (5): GET, dynamic, GET, globalForCron, GET

### Community 63 - "File and Platform Configuration"

Cohesion: 0.13 Nodes (8): DELETE, GET, PUT, AltaEquipoCreacion, DELETE, dynamic,
GET, PATCH

### Community 66 - "Architecture Layers"

Cohesion: 0.13 Nodes (15): API Layer, Business Modules Layer, Cross-Module
Business Workflows, Frontend Layer, PostgreSQL Database, Server-Sent Events,
Transaction Layer, Unit of Work Transaction Pattern (+7 more)

### Community 67 - "Runtime Dependencies"

Cohesion: 0.14 Nodes (14): allowBuilds, argon2, core-js, core-js-pure, esbuild,
ffmpeg-static, koffi, onnxruntime-node (+6 more)

### Community 69 - "Inventory Reordering APIs"

Cohesion: 0.17 Nodes (5): PUT, ReorderSchema, DELETE, zod@^4.6.7, zod

### Community 70 - "Kiosk Session APIs"

Cohesion: 0.17 Nodes (6): activation, DELETE, dynamic, GET, PATCH, POST

### Community 71 - "Advance Request APIs"

Cohesion: 0.20 Nodes (3): PUT, GET, POST

### Community 72 - "Attendance and QR APIs"

Cohesion: 0.20 Nodes (5): ChallengeSchema, dynamic, POST, ChallengeSchema,
dynamic

### Community 73 - "Product Upload APIs"

Cohesion: 0.22 Nodes (4): runtime, altaEnEquipoAlCrear(), POST, PUT

### Community 74 - "Workspace Dependencies"

Cohesion: 0.18 Nodes (10): react, react-dom, auditConfig, ignoreCves,
nodeLinker, packages, patchedDependencies, braces@3.0.3 (+2 more)

### Community 76 - "Detail and Dynamic APIs"

Cohesion: 0.24 Nodes (4): dynamic, GET, GET, GET

### Community 77 - "Health and Ping APIs"

Cohesion: 0.24 Nodes (3): GET, GET, POST

### Community 79 - "Product Management APIs"

Cohesion: 0.22 Nodes (6): DELETE, PUT, DELETE, GET, PATCH, POST

### Community 83 - "CORS and Security Helpers"

Cohesion: 0.22 Nodes (8): addCspHeaders(), generateAccessTokenFromPayload(),
getCorsOrigin(), isOriginAllowed(), localCheckUserPermission(), proxy(),
verifyRefreshToken(), verifyToken()

### Community 85 - "Security and Rate Limit Patterns"

Cohesion: 0.25 Nodes (8): Mutation Audit Logging, Per-IP Rate Limits, Request ID
Tracing, Cross-Cutting API Protections, Route Authentication and Permissions,
withRoute Request Wrapper, Sentry Error and Performance Capture, Sentry
Integration Guide

### Community 86 - "Reception and Inventory APIs"

Cohesion: 0.25 Nodes (3): dynamic, GET, PUT

### Community 89 - "Product Photo Processing"

Cohesion: 0.39 Nodes (7): countPresentaciones(), DELETE, GET, PATCH, POST,
processPresentacionFotos(), PUT

### Community 90 - "Room Management APIs"

Cohesion: 0.25 Nodes (5): DELETE, GET, PATCH, POST, PUT

### Community 94 - "Ticket Inventory Routes"

Cohesion: 0.29 Nodes (4): POST, GET, GET, PATCH

### Community 95 - "User Image Routes"

Cohesion: 0.29 Nodes (3): dynamic, GET, POST

### Community 96 - "Client Management Routes"

Cohesion: 0.29 Nodes (4): DELETE, GET, POST, PUT

### Community 101 - "Inventory Reconciliation APIs"

Cohesion: 0.33 Nodes (3): GET, POST, ReclasificarStockSchema

### Community 103 - "Biometric Device APIs"

Cohesion: 0.33 Nodes (4): DELETE, GET, POST, PUT

### Community 108 - "Video Streaming APIs"

Cohesion: 0.40 Nodes (3): dynamic, GET, runtime

### Community 109 - "Product Unit APIs"

Cohesion: 0.40 Nodes (4): DELETE, GET, PATCH, POST

### Community 111 - "Receipt Generation APIs"

Cohesion: 0.40 Nodes (3): GET, MIME_TYPES, runtime

### Community 112 - "CI Quality Standards"

Cohesion: 0.50 Nodes (4): CI Quality and Tests Workflow, Production Deployment
Gate, Per-File Test Duration Budgets, Dashboard Quality Pipeline

### Community 115 - "Cash Movement APIs"

Cohesion: 0.83 Nodes (3): enteroDeParametro(), fechaDeParametro(), GET

### Community 140 - "Lint Configuration"

Cohesion: 0.67 Nodes (3): lint-staged, *.{js,jsx,ts,tsx}, *.{json,md,yml,yaml}

## Knowledge Gaps

- **25 isolated node(s):** `Production Deployment Gate`,
  `Per-File Test Duration Budgets`, `Cross-Cutting API Protections`,
  `Route Authentication and Permissions`, `Per-IP Rate Limits` (+20 more) These
  have ≤1 connection - possible missing edges or undocumented components.
  (Counts symbols only; 1562 node(s) total have ≤1 connection when file, concept
  and rationale nodes are included.)
- **150 thin communities (<3 nodes) omitted from report** — run `graphify query`
  to explore isolated nodes.

## Suggested Questions

_Questions this graph is uniquely positioned to answer:_

- **Why does `next` connect `Role and Service Workflows` to
  `JSON and API Types`, `Account Cancellation Routes`,
  `Advance Balance Workflows`, `Business Request Contracts`,
  `Kiosk Session Types`, `Attendance and Category APIs`, `Bar Sales APIs`,
  `Route Handler Operations`, `Service Release Routes`,
  `Notifications and Error Pages`, `Frontend Dependencies`,
  `Account and Return Workflows`, `Audit Log and Detail Routes`,
  `Orders and Sales Screens`, `User and Release Helpers`,
  `Register and Authentication APIs`, `Purchases and Stock Screens`,
  `Sales Dashboard Views`, `Configuration and Security APIs`,
  `Product Category Screens`, `Client Management APIs`,
  `Security Reporting APIs`, `Dashboard Analytics Screens`,
  `Service Notification APIs`, `Account Management APIs`,
  `Orders and Closing APIs`, `Cash Register Screens`,
  `Calendar and Configuration APIs`, `Cash Register Reports`,
  `Hostess Commission Screens`, `Attendance Management Screens`,
  `Orders Management Screens`, `Administrative Request APIs`,
  `Cancellation Request Types`, `Help and Reporting Screens`,
  `Bulk Attendance APIs`, `Employee Confirmation Layouts`,
  `Ticket and User APIs`, `Web Security Configuration`,
  `Account Creation Screens`, `Container and Confirmation APIs`,
  `Summary and Timer APIs`, `File and Platform Configuration`,
  `Root Layout and Metadata`, `QR and Authentication Layouts`,
  `Inventory Reordering APIs`, `Kiosk Session APIs`, `Advance Request APIs`,
  `Attendance and QR APIs`, `Product Upload APIs`, `Detail and Dynamic APIs`,
  `Rules and Sales APIs`, `Product Management APIs`, `Customer Board APIs`,
  `Reception and Inventory APIs`, `Meals and Commission APIs`,
  `Product Photo Processing`, `Room Management APIs`, `Advance Request Routes`,
  `Ticket Inventory Routes`, `User Image Routes`, `Client Management Routes`,
  `Ticket Request APIs`, `Kiosk Polling and Notifications`,
  `Notifications and SSE`, `Expired Inventory Routes`,
  `Inventory Reconciliation APIs`, `Active Order SSE`, `Biometric Device APIs`,
  `Credential Management APIs`, `Product Unit APIs`, `Purchase Inventory APIs`,
  `Quincho Leaderboards`, `Cash Movement APIs`, `Print Workflow APIs`,
  `Public User APIs`, `Attendance Helpers`, `Collector Service Modules`,
  `Biometric Status Modules`, `Kiosk Device APIs`,
  `Biometric Enrollment Modules`, `Deep Link Pages`, `Deep Link Routing Pages`,
  `Application Home Metadata`?** _High betweenness centrality (0.489) - this
  node is a cross-community bridge._
- **What connects `Production Deployment Gate`,
  `Per-File Test Duration Budgets`, `Cross-Cutting API Protections` to the rest
  of the system?** _25 weakly-connected nodes found - possible documentation
  gaps or missing edges._
- **Should `JSON and API Types` be split into smaller, more focused modules?**
  _Cohesion score 0.04452054794520548 - nodes in this community are weakly
  interconnected._
- **Why does `react` connect `Employee Confirmation Layouts` to
  `Business Request Contracts`, `Kiosk Session Types`, `Bar Inventory Screens`,
  `Commissions and Inventory Screens`, `Notifications and Error Pages`,
  `Settings and Biometrics`, `Transfer UI Components`,
  `Orders and Sales Screens`, `Service and Role Pages`,
  `User and Release Helpers`, `Purchases and Stock Screens`,
  `Returns and Service Screens`, `Sales Dashboard Views`,
  `Product Category Screens`, `Client Management APIs`,
  `Advance and Tips Screens`, `Dashboard Analytics Screens`,
  `Payroll Calendar Screens`, `Cash Register Screens`,
  `Meals and Event Screens`, `Hostess Commission Screens`,
  `Attendance Management Screens`, `Client Management Screens`,
  `Gratuity and Commission Screens`, `Orders Management Screens`,
  `Cancellation Request Types`, `Help and Reporting Screens`,
  `Room Management Screens`, `Account Creation Screens`,
  `Category Management Screens`, `QR and Authentication Layouts`,
  `Floorplan Test Page`?** _High betweenness centrality (0.098) - this node is a
  cross-community bridge._
- **Should `Architecture and Test Scripts` be split into smaller, more focused
  modules?** _Cohesion score 0.028169014084507043 - nodes in this community are
  weakly interconnected._
- **Why does `scripts` connect `Architecture and Test Scripts` to
  `Client Management APIs`?** _High betweenness centrality (0.052) - this node
  is a cross-community bridge._
- **Should `Role and Service Workflows` be split into smaller, more focused
  modules?** _Cohesion score 0.048726953467954345 - nodes in this community are
  weakly interconnected._
