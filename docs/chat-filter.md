# Chat Filter

bzfs's `-badwords`, `-filterChat` and `-filterCallsigns` (issue #213), for a
server whose players write in many languages. Filtered words in chat are
masked, and callsigns and mottos are screened at join. Unlike bzfs, a real
word is not filtered because a listed one hides inside it: "hello" holds
`hell` and passes. What is left to do is in
[chat-filter-plan.md](chat-filter-plan.md).

## Settings

- `"filterChat": true` in `server.json`, or `-filterChat` in a map's options,
  masks filtered words in chat.
- `"filterCallsigns": true`, or `-filterCallsigns`, screens callsigns and
  mottos at join.
- `false` in `server.json` keeps either off over a map's.
- `"badwords": "<file>"`, relative to `server.json`, is a server's own list
  in place of the shipped ones: one word or phrase per line, `#` comments.
  A map's `-badwords` is not read; a map does not name files on the server.
- `-filterSimple` is read and has no effect. It was for the false positives
  that real words now prevent.

## What a Filtered Word Becomes

Its letters, digits and stand-ins become upstream's `!@#$%^&*`, in turn;
spaces and punctuation stay: "go to hell, ok" reads "go to !@#$, ok". It is
filtered once on the server, before anyone is sent it: bzo players, BZFlag
clients, recordings, and the English copy a line in another language carries
for BZFlag clients ([chat-translation-plan.md](chat-translation-plan.md)).
Chat relayed from the Matrix and Discord bridges is not filtered.
A plugin hears `bz_eMessageFilteredEvent` and may change the line again, as
on a bzfs. `server.log` keeps the line as typed, marked `(filtered)`, so an
operator sees what was hidden.

## Matching

`server/chat-filter.cjs`, word by word, a run of single letters ("f u c k")
taken as one word:

1. **Folded.** Accents and case removed; stand-ins read as letters (`4`→a,
   `3`→e, `$`→s, `0`→o; `1` and `|` tried as both i and l); punctuation
   inside a word dropped ("f.u.c.k").
2. **Matched by letter runs.** A word and every entry become runs of letters
   ("hello" is h, e, l×2, o), and each stretch of the word's runs is looked up
   in a table of entries: the cost is the word's length, not the list's. An
   entry matches with at least its own count of each letter, so `ass` matches
   "aaasss" and not "as".

A word is filtered when:

- it is an entry, whatever else it is: "pikk";
- it is an entry with a known prefix or suffix: "fucked", "whores",
  "abgefuckt". These are upstream's affixes less its single-letter suffixes
  other than `s` and `y` -- which made "hello" `hell` plus `o` -- with common
  Germanic endings added. An entry of five letters or more also counts with
  any one letter after it: "niggere";
- it holds an entry of four letters or more where the word visibly breaks
  -- a change of case, or punctuation, a space or an underscore that is not
  a stand-in -- and is not a real word: "xXfuckXx", "BigFuckGun",
  "fuck_you", "ShitStorm". Inside an unbroken word it does not count:
  "computer" holds Spanish `pute`, "Bassman" holds `assman`, "therapist"
  holds `rapist`, and all pass;
- in a script written without spaces (Han, kana, Thai), it holds an entry
  anywhere. A Latin word inside such a chunk is checked as a word.

The price of the break rule: a swear run into another word in one case,
"xxfuckxx" or "shitstorm", passes unless the list has it.

## Lists

`server/word-lists/`, with their sources in its [README](../server/word-lists/README.md):

- `bad/`: the entries, a file per list: upstream's
  `multilingualSwearList.txt` and the LDNOOBW lists for about 25 languages.
  Entries under three letters (two in a script without spaces) are not
  used: `s&m` would catch "sms".
- `real/`: the 5,000 commonest words of 22 languages, from subtitles.
- `still-bad.txt` and `also-real.txt`: hand-kept corrections, below.

The server reads them when it loads, in well under a second:

- An entry that is one of the 5,000 commonest words of a language that does
  not list it is that language's word, and is not an entry at all: `con`
  (Spanish and Italian "with"), `del`, `slut` (Swedish "end"), `sex`
  (Scandinavian "six"), `kur` (Lithuanian "where"). `still-bad.txt` keeps
  the ones that are the same insult in the other language: `fuck`, `kurva`.
- `also-real.txt` holds real words that pass even where an entry sits at a
  break in them, such as place names.

Every word is checked against every language: players mix languages, and
the language of a three-word line cannot be told reliably.

`scripts/import-chat-filter-lists.mjs` refreshes `bad/` and `real/` from
local copies of their sources.

## Callsigns

With `filterCallsigns`, a callsign is checked at join, whole and in part.

- **A registered callsign, signed in, is kept**, whatever it holds: a
  registered player plays under their registered name, and a name may mean
  something in a language its owner does not speak.
- **A guest's is replaced** with `Player <n>`, and they are told why and
  that signing in keeps a registered callsign. Replaced rather than refused,
  as for a name a signed-in player owns: a bzo client rejoins by itself and
  would be refused forever.
- **An allowed callsign is never filtered as a word in chat**, so players
  can talk to and about that player. A registered one kept at join is
  allowed from then on; an operator allows others with `/filter allow
  <callsign>`, removes one with `/filter remove <callsign>`, and lists them
  with `/filter`. They are kept in `chat-filter.json` beside `server.json`.
- **A motto** the filter catches is cleared, and the player told.

## From bzfs

- bzfs refuses a filtered callsign before it checks the token, so a
  registered callsign is refused too.
- bzfs's default match takes a listed word with any of about fifty
  prefixes and suffixes, single letters among them; `-filterSimple` matches
  whole words only, and lets every invented spelling through.
- `-filterCallsigns` also turns on bzfs's address rules from `filter.txt`
  in its working directory (`src/bzfs/Filter.cxx`). bzo has none: they
  cannot work as written (BZFlag-Dev/bzflag#414), and allowing only
  registered players belongs with login and bans.
