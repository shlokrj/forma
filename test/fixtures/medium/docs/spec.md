---
title: Taskflow product spec
status: approved
owner: product
---

# Taskflow spec

## Authentication

Users sign in with email and password. See the [login design](design-system.md#login-form).

### Requirements

- [x] Users can sign in with email and password
- [x] Passwords are hashed with argon2
- [x] Sessions are stored server-side
- [ ] Users can reset a forgotten password
- [ ] Rate-limit failed sign-in attempts

| Rule              | Value    |
| ----------------- | -------- |
| Session expiry    | 24 hours |
| Max login retries | 5        |

## Tasks

Users create tasks, assign them and move them across a board.

### Requirements

- [x] Create, edit and delete tasks
- [x] Assign a task to a teammate
- [ ] Drag tasks between columns
- [ ] Due-date reminders by email

## Notifications

Email notifications depend on the [job queue](architecture.md#job-queue).
