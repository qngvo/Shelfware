---
paths:
  - "shelfware/components/**"
---

# Where a component goes

- **One folder per area of the product**, named for what the user sees: `converter/` (the slide editor), `decks/`, `templates/`, `guide/`.
- **`converter/` is for the slide editor only.** A new page gets its own folder beside it.
- **Make a folder with its first file.** No empty folders, and no `shared/` or `ui/` folder until two areas use the same part and it does not belong to one of them.
- Import from another area with `@/components/<area>/<File>`, and inside the same area with `./<File>`.
