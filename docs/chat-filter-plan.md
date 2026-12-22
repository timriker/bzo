# Chat Filter Plan

Issue #213. What the chat filter does is in [chat-filter.md](chat-filter.md);
this is what is left.

## Steps

1. Matcher: done, `server/chat-filter.cjs`.
2. Lists: done, `server/word-lists/`, read at load by
   `server/chat-filter-lists.cjs`.
3. `filterChat`: done for chat, team chat, direct messages and the
   translation copy. Chat from the Matrix and Discord bridges, which plugins
   send with `bz_sendTextMessage`, stays unfiltered for now, as upstream
   leaves a plugin's messages.
4. `filterCallsigns`: done.
5. `chat-filter.json` and `/filter`: done.
6. docs/bzfs-options.md: done.
7. Word boundaries inside a name: done, the break rule in
   [chat-filter.md](chat-filter.md), "Matching".
