# Diagrams

## Login sequence

```mermaid
sequenceDiagram
  participant U as User
  participant A as API
  U->>A: POST /login
  A-->>U: session cookie
```

## Broken diagram

```mermaid
flowchart LR
  A --> 
  this is not valid ((
```

## Not a diagram

```ts
export const x = 1;
```
