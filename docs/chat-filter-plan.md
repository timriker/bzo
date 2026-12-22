# Chat Filter Plan

Issue #213. bzfs's `-badwords`, `-filterChat`, `-filterCallsigns` and `-filterSimple`,
done for a server whose players write in many languages. The goal is
upstream's: hide swearing from chat, and keep obscene callsigns out. The
difference is fewer false positives: a real word is never filtered because a
bad one hides inside it.

## What Upstream Does

- `-badwords <file>` loads a list, one word or phrase per line. Upstream ships
  `misc/multilingualSwearList.txt` and `misc/simpleSwearList.txt`.
- `-filterChat` runs every chat line through it before it is sent
  (`sendFilteredMessage`, bzfs.cxx), replacing a match with `!@#$%^&*`
  characters.
- `-filterCallsigns` runs the callsign and the motto through it at join
  (`PlayerInfo::processEnter`) and refuses a match: "The callsign was
  rejected. Try a different callsign." The check comes before the token is
  verified, so a registered callsign is refused too.
- The default match is aggressive (`WordFilter::aggressiveFilter`): leetspeak
  and punctuation expand to letters, repeated letters collapse, and a listed
  word matches with any of about 50 built-in prefixes and suffixes, including
  single letters (`a`, `e`, `o`, `n`, `s`, `y`...). `-filterSimple` matches
  whole listed words only.
- `-filterCallsigns` also turns on a second, unrelated check: address rules
  read from `filter.txt` in bzfs's working directory (`src/bzfs/Filter.cxx`),
  `address/mask who ACCEPT|DROP`, refusing a match with "Player has been
  banned". bzo leaves it out. It does not work as written: the address loses
  its last character before parsing, so only a `0.0.0.0/0.0.0.0` rule ever
  matches, and `_unregistered_` matches registered players too. Allowing
  only registered players belongs with login and bans, not the word filter.

The aggressive match is why servers turn filtering off. Fed through upstream's
own `WordFilter`, a list holding `hell` filters "hello" and "shell", and one
holding `fu` filters "fun" (`fu` plus the suffix `n`). `-filterSimple` stops
that, but it also lets through every spelling a player invents.

## What bzo Does

### Matching

1. **Words, in any script.** `Intl.Segmenter` (Node and every browser) splits
   a line into words in any language, including those written without spaces.
   bzfs only looks at `A-Z`.
2. **Normalised.** NFKC, case folding and accents removed; leetspeak folded
   (`4`→a, `3`→e, `$`→s, `0`→o...); repeated letters collapsed; letters
   spaced or dotted apart ("f u c k", "f.u.c.k") joined.
3. **Matched aggressively.** A listed word alone, or with a prefix or suffix,
   as upstream matches.
4. **Real words pass.** A word that is itself a real word in any supported
   language is not filtered even when step 3 matched it: "hello", "shell",
   "fun", "Scunthorpe", "assassin". A listed word matched exactly is always
   filtered, even when it is also a real word somewhere. The list is the
   server's statement of what it does not want.

### The Exceptions List

Shipping full dictionaries for every language would be megabytes. Instead,
at build time a script runs step 3 over large per-language word lists. Every
real word it catches goes into a small exception list per language, a few
hundred words, checked into the repository beside the bad-word list.
Rebuilt whenever either list changes.

### The Lists

- Bad words: upstream's `multilingualSwearList.txt` (public domain) and the
  LDNOOBW lists (about 28 languages, CC BY 4.0), merged. A server's own
  `badwords` file replaces them, as `-badwords` does.
- Real words for the exceptions: per-language frequency lists, licence
  checked before any is used.
- Every line is checked against every language. Players mix languages, and
  detecting the language of a three-word chat line is unreliable.

### Where It Runs

On the server, once per line, before it goes to anyone: bzo players, BZFlag
clients, recordings, the chat bridges, and the English copy that
docs/chat-translation-plan.md sends alongside a line. A match is replaced
with the same characters upstream uses, so a BZFlag player sees what they
would on a bzfs.

## Callsigns

A callsign is checked at join with the same matcher, as a whole and in part:
`xXbadwordXx` matches.

- **Registered callsigns are allowed.** A player who logs in with their
  registered bzflag.org callsign keeps it, whatever it matches. Registration
  already decided that name is acceptable, and forum policy is to let
  registered players play under it.
- **Guests are refused** if their callsign matches, with a reason that says
  why and what to do: pick another callsign, or log in if it is registered.
- **An admin may allow a guest callsign** (`/filter allow <callsign>`).
- **An allowed callsign becomes an exception.** Once a matching callsign is
  let in, by registration or by an admin, it is added to the server's own
  exception list (`chat-filter.json` beside `server.json`). Players must be
  able to talk to and about a player whose name means something in another
  language; the player may not know it does. The exception covers the
  callsign as a whole word, so @mentions and replies are left alone. It does
  not cover the bad word inside it.
- **Mottos** are checked too. A match clears the motto and tells the player,
  rather than refusing the join.

## Settings

- `filterChat` and `filterCallsigns` in `server.json`, and `-filterChat`
  and `-filterCallsigns` in a map's options block, as every bzfs switch
  reaches bzo.
- `badwords` names a server's own list.
- `-filterSimple` is read and ignored. Step 4 removes the reason it exists,
  and bzo implements the best variant rather than offering a choice.

## Steps

1. Matcher (steps 1-4 above) in a shared module, with tests built from the
   forum report: "hello", "shell", "fun" pass; listed words, their
   leetspeak and their spaced-out forms do not.
2. The build script that makes the exception lists, and the merged bad-word
   list with its attribution.
3. `filterChat`: chat, team chat, direct messages, bridge input and the
   translation copy.
4. `filterCallsigns`: the join check, registered and guest, mottos, and the
   reason text, localised.
5. `chat-filter.json`: callsigns allowed at join; `/filter allow`,
   `/filter list`, `/filter remove`.
6. docs/bzfs-options.md: the four options move from "not yet, no plan" to
   where each landed.
