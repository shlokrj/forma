# ADR 001: use Postgres

- Status: accepted
- Date: 2026-10-01

## Context

We need relational data for tasks, users and sessions.

## Decision

Use Postgres for everything, including sessions.

## Consequences

The job queue also uses Postgres (no Redis for now).
