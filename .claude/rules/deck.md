---
paths:
  - "shelfware/lib/**"
  - "shelfware/components/**"
---

# Deck rules

- **One record.** Everything works on the `Deck` in `shelfware/lib/deck/types.ts`. Whatever creates slides (HTML import now, AI later) returns a `Deck`. Whatever outputs slides reads one. They never call each other.
- **Never invent a number.** A chart value comes from a number printed in the source, or from the user. Do not measure, interpolate, round or default to zero. `null` means "no number" and stays empty.
- **Never lose something in silence.** If a part of the source cannot be carried over, add an `ImportNote`.
- **Edits are pure functions** in `shelfware/lib/deck/edit.ts`: deck in, new deck out. Screens call them; they hold no rules of their own.
- **Changed the shape of `Deck`?** Saved decks have the old shape. Raise the database version in `store.ts` and convert them there.
- **Changed import or export?** Open the exported file in PowerPoint and look. A file that passes the tests can still look wrong.
