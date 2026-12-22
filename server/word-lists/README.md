# Chat Filter Word Lists

The chat filter's lists ([docs/chat-filter.md](../../docs/chat-filter.md)).
`scripts/import-chat-filter-lists.mjs` refreshes `bad/` and `real/`.

- `bad/bzflag.txt`: BZFlag's `misc/multilingualSwearList.txt`, public
  domain.
- `bad/<language>.txt`: the List of Dirty, Naughty, Obscene, and Otherwise
  Bad Words,
  <https://github.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words>,
  CC BY 4.0 (<https://creativecommons.org/licenses/by/4.0/>).
- `real/<language>.txt.gz`: the 5,000 commonest words of each language in
  OpenSubtitles 2018, from FrequencyWords by Hermit Dave,
  <https://github.com/hermitdave/FrequencyWords>, CC BY-SA 4.0
  (<https://creativecommons.org/licenses/by-sa/4.0/>); words only, counts
  removed.
- `still-bad.txt` and `also-real.txt`: bzo's own corrections.
