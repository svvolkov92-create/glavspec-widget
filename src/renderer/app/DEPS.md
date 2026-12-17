# Зависимости частей окна

Создаётся командой `node tools/build-app.js --deps` — не правьте вручную. Для каждой части: какие части она использует
(по именам верхнего уровня, приблизительно: одноимённая локальная переменная тоже засчитывается; в скобках — сколько разных имён). Части делят одну область видимости, порядок важен только
для кода, который выполняется при загрузке.

| Часть | Использует |
|---|---|
| 01-core | 02-render (1), 04-server (1), 10-tabs (3), 12-messages (2), 13-assignments (1), 22-card (2), 27-users-team (1), 33-project-forms (1), 34-file-menu (1) |
| 02-motion | 01-core (2) |
| 02-render | 01-core (26), 02-motion (2), 05-card-widgets (1), 06-settings (1), 07-my-day (3), 08-overview (3), 09-desk (1), 10-tabs (3), 12-messages (4), 14-projects (1), 15-counterparties (1), 15-people (2), 17-gantt (3), 17-links (2), 18-kanban (2), 19-lc-views (1), 19-task-list (2), 21-bulk (2), 21-keys (1), 21-lasso (1), 22-card (1), 23-card-who (1), 25-card-talk (1), 26-card-panels (2), 26-hours (1), 27-users-team (2), 29-focus-tour-notify (5), 30-project-customer (1), 37-phone (2), 38-nav (2), 38-side (4) |
| 03-dialogs | 01-core (16), 12-messages (1), 22-card (1), 27-users-team (1), 29-focus-tour-notify (1), 30-project-customer (3), 32-cabinet (1) |
| 04-server | 01-core (13), 03-dialogs (4), 04-updates (4), 05-card-widgets (1), 15-counterparties (1), 22-card (2), 29-focus-tour-notify (1), 37-phone (1), 38-events (1), 38-side (1) |
| 04-updates | 01-core (8), 03-dialogs (2), 04-server (1), 22-card (1) |
| 05-card-widgets | 01-core (34), 02-render (1), 03-dialogs (2), 05-personal (2), 06-settings (1), 10-tabs (2), 12-messages (3), 13-assignments (2), 15-people (2), 17-gantt (2), 18-kanban (1), 20-filters-usage-help (1), 22-card (3), 23-card-who (6), 25-card-talk (2), 29-focus-tour-notify (2), 38-events (1) |
| 05-peek | 01-core (9), 05-card-widgets (2), 12-msg-voice (1), 21-lasso (1), 23-card-who (1), 25-mention (1), 30-project-customer (1), 37-phone (1) |
| 05-personal | 01-core (13), 02-render (1), 03-dialogs (1), 05-card-widgets (3), 22-card (1), 29-focus-tour-notify (1) |
| 05-reactions | 01-core (8), 12-messages (1), 25-card-talk (1) |
| 05-terms | 01-core (5), 02-render (1), 22-card (1) |
| 06-set-push | 01-core (7), 22-card (1), 32-cabinet (1) |
| 06-set-views | 01-core (9), 04-server (2), 06-settings (3), 22-changed (1), 27-ai (1), 27-users-team (1), 32-cabinet (2), 34-file-menu (1) |
| 06-settings | 01-core (34), 02-render (1), 05-card-widgets (4), 05-terms (1), 06-set-push (2), 06-set-views (12), 08-overview (1), 10-tabs (2), 20-filters-usage-help (1), 22-card (1), 26-checks (1), 27-ai (2), 27-mcp (2), 27-roles (1), 29-focus-tour-notify (1), 32-cabinet (2), 34-file-menu (3), 38-events (1) |
| 07-launch | 01-core (10), 02-render (1), 10-tabs (1), 17-gantt (1), 27-users-team (1), 32-cabinet (1) |
| 07-my-day | 01-core (26), 02-render (1), 05-card-widgets (2), 05-personal (4), 06-settings (1), 07-launch (1), 07-radar (1), 08-ov-feed (3), 08-overview (7), 09-desk (1), 12-messages (3), 13-assignments (2), 13-project-data (1), 18-kanban (1), 22-card (1), 23-card-who (1), 25-card-talk (1), 26-checks (1), 27-mcp (1), 27-users-team (1), 29-focus-tour-notify (1), 30-project-customer (3), 32-cabinet (1) |
| 07-radar | 01-core (23), 02-render (1), 15-people (1), 17-links (1), 30-project-customer (1), 33-project-forms (1), 37-phone (1) |
| 08-ov-feed | 01-core (25), 02-render (2), 03-dialogs (2), 05-card-widgets (1), 06-settings (12), 08-overview (9), 09-project-tabs (1), 12-messages (1), 14-projects (3), 19-lc-views (1), 22-card (1), 25-card-talk (2), 32-cabinet (3), 38-events (1) |
| 08-overview | 01-core (32), 02-render (1), 03-dialogs (1), 04-server (1), 05-card-widgets (2), 05-terms (1), 07-my-day (2), 08-ov-feed (6), 14-projects (4), 17-gantt (2), 20-filters-usage-help (2), 22-card (2), 27-users-team (1), 37-demo-window (1), 37-phone (1), 38-events (1) |
| 09-desk | 01-core (9), 02-render (1), 07-my-day (2), 08-ov-feed (3), 08-overview (8), 12-messages (5), 38-side (1) |
| 09-project-page | 01-core (23), 02-render (1), 05-card-widgets (3), 08-overview (2), 09-project-tabs (1), 10-tabs (2), 12-messages (4), 12-msg-voice (1), 13-assignments (2), 13-project-data (1), 14-projects (3), 19-task-list (2), 27-users-team (1), 29-focus-tour-notify (1), 32-cabinet (1), 36-search (1), 37-phone (1) |
| 09-project-tabs | 01-core (21), 02-render (1), 03-dialogs (1), 05-card-widgets (3), 05-personal (1), 08-overview (3), 09-project-page (1), 10-tabs (2), 12-messages (6), 13-assignments (3), 13-expertise (1), 13-project-data (5), 17-links (1), 19-task-list (1), 20-filters-usage-help (1), 22-card (1), 23-card-who (1), 25-card-talk (1), 26-hours (1), 29-focus-tour-notify (1), 30-project-customer (2), 32-cabinet (1), 33-project-forms (2), 37-phone (1), 38-events (1) |
| 10-tabs | 01-core (23), 02-render (2), 05-card-widgets (1), 06-settings (1), 09-project-page (1), 12-messages (8), 20-filters-usage-help (1), 22-card (1), 29-focus-tour-notify (1) |
| 11-assign | 01-core (12), 05-card-widgets (1), 09-project-page (1), 12-messages (1), 13-project-data (1), 22-card (1), 24-card-marks (1), 27-users-team (1) |
| 12-messages | 01-core (28), 03-dialogs (3), 05-card-widgets (1), 05-reactions (1), 09-project-page (1), 10-tabs (5), 12-msg-compose (6), 12-msg-files (8), 12-msg-views (9), 12-msg-voice (4), 13-project-data (1), 16-profile (1), 22-card (3), 25-card-talk (2), 26-card-panels (1), 27-users-team (1), 29-focus-tour-notify (2), 32-cabinet (6), 33-project-forms (1), 37-phone (2), 38-events (1) |
| 12-msg-compose | 01-core (18), 05-card-widgets (2), 12-messages (3), 12-msg-files (3), 12-msg-voice (1), 23-card-who (1), 29-focus-tour-notify (1), 30-project-customer (1) |
| 12-msg-files | 01-core (15), 03-dialogs (1), 05-card-widgets (1), 12-messages (4), 12-msg-compose (1), 12-msg-voice (2), 26-viewer (6), 29-focus-tour-notify (1), 37-phone (1), 38-events (1) |
| 12-msg-views | 01-core (23), 05-card-widgets (1), 09-project-page (1), 10-tabs (1), 12-messages (22), 12-msg-files (3), 16-profile (1), 22-card (1), 23-card-who (1), 27-users-team (1), 29-focus-tour-notify (1), 30-project-customer (1) |
| 12-msg-voice | 01-core (11), 05-card-widgets (1), 12-messages (4), 12-msg-files (2), 12-msg-views (2), 26-viewer (4) |
| 13-assignments | 01-core (21), 02-render (1), 03-dialogs (1), 05-card-widgets (4), 12-messages (2), 14-projects (1), 29-focus-tour-notify (1), 34-file-menu (1) |
| 13-expertise | 01-core (9), 12-messages (1) |
| 13-project-data | 01-core (20), 02-render (1), 03-dialogs (2), 12-messages (1), 22-card (1), 26-card-panels (1), 26-viewer (3), 29-focus-tour-notify (1), 38-events (1) |
| 14-proj-views | 01-core (17), 02-render (1), 08-ov-feed (2), 08-overview (1), 12-messages (5), 16-profile (1), 30-project-customer (1), 37-phone (1) |
| 14-projects | 01-core (17), 02-render (1), 08-overview (4), 09-project-page (1), 10-tabs (1), 14-proj-views (4), 19-task-list (1), 20-filters-usage-help (1), 22-card (1), 37-phone (1), 38-events (1) |
| 15-counterparties | 01-core (22), 02-render (3), 03-dialogs (1), 04-server (1), 12-messages (1), 15-org-views (6), 22-card (7), 29-focus-tour-notify (1), 30-project-customer (1), 32-cabinet (8), 36-search (1), 38-events (1) |
| 15-org-views | 01-core (18), 02-render (1), 05-card-widgets (3), 15-counterparties (5), 19-lc-views (2), 25-card-talk (1), 29-focus-tour-notify (1), 30-project-customer (1), 32-cabinet (4), 36-search (1), 38-events (1) |
| 15-people | 01-core (35), 02-render (1), 03-dialogs (2), 05-card-widgets (3), 08-overview (4), 12-messages (1), 14-projects (5), 16-org (1), 16-profile (5), 20-filters-usage-help (1), 22-card (1), 23-card-who (1), 27-users-team (2), 28-weekly-absences (1), 29-focus-tour-notify (1), 30-project-customer (1) |
| 16-org | 01-core (12), 02-render (1), 03-dialogs (2), 13-project-data (1), 22-card (1), 27-users-team (1), 29-focus-tour-notify (1) |
| 16-profile | 01-core (20), 02-render (1), 03-dialogs (3), 05-card-widgets (2), 12-messages (2), 13-assignments (2), 13-project-data (1), 15-people (1), 20-filters-usage-help (1), 22-card (1), 27-users-team (3), 28-weekly-absences (1), 29-focus-tour-notify (1), 37-phone (1) |
| 17-autoplan | 01-core (20), 03-dialogs (1), 05-card-widgets (1), 17-links (3), 22-card (1), 23-card-who (1), 27-users-team (1), 37-phone (1) |
| 17-calendar | 01-core (21), 02-render (1), 05-card-widgets (3), 17-gantt (3), 27-users-team (1), 30-project-customer (1) |
| 17-gantt | 01-core (35), 02-render (1), 03-dialogs (3), 05-card-widgets (5), 05-terms (3), 08-overview (2), 13-assignments (4), 14-projects (3), 15-people (1), 17-calendar (1), 17-links (3), 20-filters-usage-help (1), 22-card (1), 23-card-who (2), 27-users-team (1), 29-focus-tour-notify (1), 30-project-customer (1), 37-phone (1) |
| 17-links | 01-core (25), 03-dialogs (1), 05-card-widgets (1), 10-tabs (2), 13-assignments (4), 22-card (1), 23-card-who (1), 26-card-panels (1), 29-focus-tour-notify (1) |
| 17-print | 01-core (5), 03-dialogs (1) |
| 17-whatif | 01-core (20), 03-dialogs (1), 17-autoplan (2), 17-links (1), 27-users-team (1) |
| 18-kanban | 01-core (27), 02-render (1), 05-card-widgets (5), 08-overview (4), 13-assignments (2), 13-project-data (1), 14-projects (3), 17-gantt (1), 20-filters-usage-help (1), 22-card (3), 22-repeat (1), 23-card-who (3), 25-card-talk (3), 25-mention (1), 26-checks (1), 27-users-team (1), 30-project-customer (1), 36-search (2) |
| 19-lc-views | 01-core (34), 02-render (1), 03-dialogs (2), 05-card-widgets (10), 06-settings (2), 08-overview (3), 13-assignments (1), 15-people (1), 17-gantt (2), 18-kanban (1), 19-task-list (3), 20-filters-usage-help (4), 22-card (3), 22-repeat (1), 23-card-who (6), 25-card-talk (3), 26-checks (1), 27-users-team (1), 29-focus-tour-notify (1), 30-project-customer (1) |
| 19-task-list | 01-core (29), 02-render (1), 05-card-widgets (12), 06-settings (2), 08-overview (6), 13-assignments (1), 15-people (1), 19-lc-views (13), 21-bulk (1), 22-card (1), 23-card-who (3), 30-project-customer (1) |
| 20-filters-usage-help | 01-core (13), 02-render (1), 03-dialogs (1), 05-terms (1), 08-overview (1), 12-messages (1), 22-card (1), 29-focus-tour-notify (1), 34-file-menu (1), 38-events (1) |
| 21-bulk | 01-core (14), 02-render (1), 03-dialogs (2), 05-card-widgets (2), 12-messages (1), 20-filters-usage-help (1), 22-card (1), 27-users-team (1) |
| 21-keys | 01-core (5), 02-render (1), 05-card-widgets (1), 10-tabs (1), 12-messages (1), 22-card (1), 37-phone (1) |
| 21-lasso | 01-core (6), 02-render (1), 20-filters-usage-help (1), 21-bulk (1), 37-phone (1) |
| 22-card | 01-core (43), 02-render (2), 05-card-widgets (5), 05-personal (1), 08-overview (1), 12-messages (1), 17-autoplan (2), 22-changed (1), 22-presence (2), 22-repeat (2), 23-card-who (9), 24-card-marks (4), 25-card-talk (5), 26-card-panels (10), 26-checks (2), 26-hours (2), 29-focus-tour-notify (3), 30-project-customer (1), 34-file-menu (1), 36-search (1), 37-demo-window (1), 37-phone (2), 38-events (1), 38-nav (2) |
| 22-changed | 01-core (9) |
| 22-presence | 01-core (4), 10-tabs (1), 12-messages (1), 13-project-data (1), 22-card (1) |
| 22-repeat | 01-core (11), 05-card-widgets (1), 22-card (1) |
| 23-card-who | 01-core (20), 05-card-widgets (1), 22-card (4), 24-card-marks (1), 27-users-team (1), 29-focus-tour-notify (1) |
| 24-card-marks | 01-core (9), 05-card-widgets (3), 09-project-page (1), 13-assignments (4), 22-card (4), 23-card-who (2) |
| 25-card-talk | 01-core (21), 05-card-widgets (1), 05-reactions (1), 12-messages (1), 22-card (3), 22-repeat (1), 23-card-who (4), 24-card-marks (1), 25-quick-dates (1), 26-card-panels (1), 29-focus-tour-notify (1), 38-events (1) |
| 25-mention | 01-core (6), 27-users-team (1), 29-focus-tour-notify (1) |
| 25-quick-dates | 01-core (9) |
| 26-card-panels | 01-core (32), 05-card-widgets (2), 14-projects (1), 22-card (2), 23-card-who (1), 24-card-marks (1), 26-issues (2), 26-viewer (2), 29-focus-tour-notify (1), 30-project-customer (1), 33-project-forms (1), 38-events (2) |
| 26-checks | 01-core (11), 03-dialogs (2), 17-autoplan (3), 22-card (2) |
| 26-hours | 01-core (17), 02-render (1), 03-dialogs (2), 05-card-widgets (1), 05-terms (1), 15-people (1), 23-card-who (1), 29-focus-tour-notify (1) |
| 26-issues | 01-core (12), 03-dialogs (2), 05-card-widgets (1), 22-card (1), 26-card-panels (1), 26-viewer (1), 29-focus-tour-notify (1) |
| 26-viewer | 01-core (5), 03-dialogs (1), 12-msg-voice (1), 29-focus-tour-notify (1) |
| 27-ai | 01-core (7), 22-card (1), 22-changed (1), 32-cabinet (2) |
| 27-mcp | 01-core (9), 03-dialogs (1), 22-card (1), 27-ai (1), 32-cabinet (1), 38-events (1) |
| 27-roles | 01-core (9), 03-dialogs (2), 06-settings (1), 12-messages (1), 22-card (1), 27-users-team (1), 29-focus-tour-notify (1), 32-cabinet (1) |
| 27-users-team | 01-core (34), 02-render (3), 03-dialogs (2), 04-server (1), 08-overview (1), 12-messages (1), 14-projects (1), 15-people (1), 20-filters-usage-help (1), 22-card (6), 26-hours (1), 27-roles (2), 29-focus-tour-notify (1), 33-project-forms (1), 34-file-menu (1), 37-phone (2) |
| 28-weekly-absences | 01-core (23), 03-dialogs (2), 05-card-widgets (1), 25-card-talk (1), 29-focus-tour-notify (1), 34-file-menu (1), 38-events (1) |
| 29-focus-tour-notify | 01-core (15), 02-render (1), 05-card-widgets (2), 08-overview (1), 10-tabs (1), 12-messages (1), 34-file-menu (1) |
| 30-project-customer | 01-core (24), 03-dialogs (1), 07-my-day (1), 13-project-data (3), 22-card (1), 26-viewer (1), 27-users-team (1), 32-cabinet (1), 33-project-forms (2), 34-file-menu (1), 37-phone (1) |
| 31-project-composition | 01-core (17), 03-dialogs (3), 05-card-widgets (1), 22-card (2), 27-users-team (1), 29-focus-tour-notify (1), 30-project-customer (3), 32-cabinet (4), 33-project-forms (1), 34-file-menu (1), 37-phone (1) |
| 32-cabinet | 01-core (14), 02-render (1), 03-dialogs (3), 06-settings (1), 12-messages (1), 15-counterparties (3), 25-card-talk (1), 29-focus-tour-notify (1), 30-project-customer (2), 33-project-forms (2), 38-events (1) |
| 33-project-forms | 01-core (24), 02-render (2), 03-dialogs (3), 05-card-widgets (1), 09-project-page (1), 12-messages (4), 13-assignments (1), 15-counterparties (7), 22-card (6), 27-users-team (2), 29-focus-tour-notify (1), 30-project-customer (3), 31-project-composition (2), 32-cabinet (4), 34-file-menu (1), 36-search (1) |
| 34-file-menu | 01-core (25), 02-render (3), 03-dialogs (1), 06-settings (1), 15-people (1), 20-filters-usage-help (3), 22-card (3), 28-weekly-absences (1), 29-focus-tour-notify (1), 30-project-customer (1), 33-project-forms (1), 38-side (2) |
| 35-journal | 01-core (9), 22-card (1), 34-file-menu (4) |
| 36-commands | 01-core (17), 05-card-widgets (2), 06-settings (1), 09-project-page (1), 10-tabs (2), 15-people (1), 20-filters-usage-help (1), 22-card (1), 25-quick-dates (1), 27-roles (1), 27-users-team (2), 29-focus-tour-notify (1), 32-cabinet (1), 34-file-menu (1), 36-search (1) |
| 36-search | 01-core (20), 02-render (1), 05-card-widgets (1), 05-personal (2), 09-project-page (1), 12-messages (3), 15-counterparties (1), 22-card (1), 23-card-who (1), 25-quick-dates (1), 27-users-team (1), 29-focus-tour-notify (1), 33-project-forms (1), 34-file-menu (1), 36-commands (2), 37-phone (4) |
| 37-demo-window | 01-core (12), 02-render (1), 22-card (1), 27-users-team (2), 34-file-menu (1) |
| 37-phone | 01-core (30), 02-render (2), 03-dialogs (2), 05-card-widgets (5), 06-set-push (1), 06-settings (1), 07-my-day (4), 09-project-page (1), 10-tabs (1), 12-messages (10), 13-assignments (6), 13-expertise (2), 13-project-data (3), 15-people (1), 16-profile (4), 17-gantt (2), 17-links (1), 18-kanban (1), 22-card (2), 23-card-who (1), 25-card-talk (2), 27-users-team (2), 29-focus-tour-notify (1), 30-project-customer (1), 32-cabinet (1) |
| 38-events | 01-core (24), 02-render (5), 05-card-widgets (4), 06-settings (1), 08-overview (3), 10-tabs (5), 12-messages (11), 13-expertise (1), 13-project-data (2), 15-counterparties (10), 15-people (5), 17-gantt (1), 18-kanban (1), 20-filters-usage-help (2), 21-bulk (1), 22-card (8), 23-card-who (4), 24-card-marks (3), 25-card-talk (4), 26-card-panels (4), 27-roles (1), 27-users-team (4), 29-focus-tour-notify (1), 30-project-customer (2), 31-project-composition (2), 32-cabinet (1), 33-project-forms (2), 34-file-menu (7), 35-journal (2), 36-search (1), 37-phone (1) |
| 38-nav | 01-core (9), 02-render (1), 05-card-widgets (1), 10-tabs (1), 22-card (4), 37-phone (1) |
| 38-side | 01-core (11), 04-server (1), 05-card-widgets (1), 06-set-views (1), 08-ov-feed (1), 08-overview (1), 10-tabs (1), 12-messages (7), 14-proj-views (1), 14-projects (1), 22-card (1), 32-cabinet (1), 37-phone (1) |
| 39-boot | 01-core (13), 02-render (1), 04-server (2), 04-updates (1), 09-project-page (1), 10-tabs (1), 12-messages (4), 17-links (1), 22-card (1), 32-cabinet (1), 34-file-menu (1), 36-search (2), 37-demo-window (1) |
