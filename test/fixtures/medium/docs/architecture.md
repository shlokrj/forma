# Architecture

```mermaid
flowchart LR
  web[Web app] --> api[API server]
  api --> db[(Postgres)]
  api --> queue[Job queue]
  queue --> mailer[Mailer]
```

## Components

### Web app

React single-page app. Talks to the API over JSON.

### API server

Node + Fastify. Handles auth and tasks.

- Sessions live in Postgres and expire after **7 days**.
- Passwords are hashed in `src/auth/passwords.ts`.

### Database

Postgres, see [ADR 001](adr/001-use-postgres.md).

### Job queue

Background jobs for email reminders and notifications.
