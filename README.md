# Woodshed

Practise guitar and bass parts in the browser: **https://markmelvin.github.io/woodshed/**

- **Slow down** a song (25–150%) without changing its pitch.
- **Retune** it by up to 12 semitones either way, plus fine tuning in cents.
- **Loop** a section, save it by name, and let the **speed trainer** raise the tempo every few passes.
- **Follow a tab** (Guitar Pro, MusicXML or pasted text) synced to the recording at any speed, and optionally hear its notes.
- **Read tab from pictures or a PDF**: screenshots and PDF pages become a tab you can edit, with its rhythm and lyrics.
- **Auto-align** a tab with the recording, and **edit** text tabs where they are wrong.
- **Chord names** above any part, worked out from the tab.
- **Stack parts**: guitar, bass and more under one song, all scrolling together.
- **Lyrics** on the same timeline.
- **Share** a song with its synced tabs and lyrics as one file.

## Songs

**Files** (MP3, WAV, FLAC, M4A…) are decoded in the browser and kept there, along with their loops and tabs. Nothing is uploaded.

**Anything playing on your computer**, such as Spotify: press *Record…*, choose *Entire screen* with *Share with system audio* on (or one browser tab), and play the song. When you stop, the recording opens like any other file. Sharing system audio works in Chrome and Edge on Windows; elsewhere it depends on the browser version, while recording a tab works in Chrome and Edge on any computer. Recording takes as long as the song does, and what you may record is up to the service's terms.

*Your songs* on the start page keeps recordings and files between visits. *Export audio* saves one as an ordinary file (recordings are WAV, about 11 MB a minute), since the browser's own storage is not a folder you can open.

**YouTube** videos play in YouTube's own player, which handles speed in 5% steps. YouTube cannot retune, so changing the pitch opens the video in a second window and asks you to share that tab's sound, which is then shifted live. This needs Chrome or Edge on a computer. Nothing is downloaded. *Copy link* shares the video with your speed, pitch and loop, but not your tab. Whoever opens it has to set the pitch again.

## Sharing a song

*Share song* saves one `.woodshed` file with the tab, sync points, loops, sections, speed and tuning. Whoever gets it opens it like any song file. Nothing is uploaded.

The audio is left out unless you tick *Include the audio*, which you should only do if you have the right to share the recording. Without it, the other person adds their own copy or records it. The file carries a fingerprint of the original (how suddenly the sound swells, 100 times a second), and Woodshed uses it to line the tab and loops up with their copy, including one that starts at a different moment or runs very slightly fast. It says so if the recording does not match. Opening a newer version of a song you already have offers to update yours, keeping your audio.

A `.woodshed` file is a zip, with settings in `song.json`.

## Tabs

Tab sites do not allow other apps to pull tabs from them, so Woodshed opens searches for the song on the main sites and you bring the result back. For a text tab, press Ctrl A and Ctrl C on its page and then *Paste tab* (or Ctrl V) in Woodshed, which picks the tab out of the menus, adverts and comments around it. Tab files can be opened or dropped on the page.

**Pictures** of tab on your screen can be read too. Paste a screenshot (Ctrl V), drop it on the page or choose *Read pictures or a PDF of a tab*; several at once are put in order by their bar numbers, and bars that appear twice are used once. A **PDF** is read page by page in the same way, leaving out pages without tab. Give it one instrument at a time: a PDF with several would be read as a single part. Woodshed reads the frets, note lengths, bar lines, repeats and endings, tuning, section titles and the words under the staff, then shows each line of the picture with what it read underneath. Anything it was unsure of is orange and listed by bar. Everything happens on your device, and the pictures are not kept. It wants sharp pictures of whole lines, taken with the page at its normal size or larger: photos of paper, handwriting and tab made of typed characters (paste that as text) will not work. Triplets and other groups with a number under them are understood, and bends, slides and vibrato are picked up when they are clear; hammer-ons are not.

**Auto-align** listens to the recording and lines the tab up with it. It runs by itself when you bring in a text tab of four bars or more, and from the *Auto-align* button at any time. It copes with an intro, a drifting band, sections the tab leaves out, and a song played up to three semitones away from the tab, which it tells you about. Points it is unsure of are orange. Drag any point's line to where the bar starts, or double-click it to remove it, which also works in bars without notes. Points you place by hand stay where they are, so when a stretch is wrong, drag one note or line into place and run it again. If it cannot hear the tab at all it changes nothing. It needs the recording itself, so it does not work with YouTube videos, and it has most trouble when the guitar is buried in the mix or the tab has extra bars.

A **text tab** is unrolled into one straight line under the waveform, on the same time axis, so each note sits below the moment it sounds. Click a note to jump to it. To line it up, **drag a note until it sits under its sound**; it snaps to the nearest attack in the recording (hold Alt to place it freely, Escape to cancel). The first note you place positions the tab, the second sets its tempo, and more follow a band that drifts. Double-click a blue note to release it, and Ctrl Z undoes. *Sync to song* offers two other ways: go to where you hear a note and click that note, or press T on the first beat of each bar as the song plays, which also suits YouTube.

The numbers over the bar lines count the bars as they are played, so once a repeat has been written out they run ahead of those printed in a picture. Text tabs carry no real rhythm (ones read from pictures do, through their spacing). Woodshed gives every bar the same length and goes by the spacing inside it; where there are no bar lines it goes by width.

*Show as text* shows the tab as it is written, including lyrics, and is where repeats are corrected. Repeats such as `x2`, `(2x)`, `play 3 times`, `[Verse] x2` and `|: :|` are found and played through, with the repeated lines marked in amber. A marker after a line repeats only that line, so if it was meant for the whole phrase, change *this line* to *these 2 lines* underneath it. Use *Repeat* under any line to add one that was missed. Repeats of part of a line are not supported.

A title with no notes under it, such as a later `[Chorus]`, plays the earlier section of that name. `[Verse 2]` falls back to the last verse that has notes. Set it to *skip* if that is wrong.

**Edit tab** changes a text tab. Click any spot in the strip and type a fret number (or `x`); a new note falls in line with one above or below it if there is one close by. The arrow keys move around, Delete removes a note, Alt ↑ ↓ moves it to another string, and `h` `p` `b` `/` `\` `~` add or remove technique marks. Bars can be copied, pasted over others, added and deleted. The change is made in the text itself, sync points stay on their notes, and Ctrl Z undoes. A line that is played several times changes everywhere, unless you tick *Change only this one*; the repeat is then written out as far as needed. Guitar Pro and MusicXML files cannot be edited.

**Guitar Pro and MusicXML** files are shown as a score below the controls. Press *Sync to song*, pause on a note you recognise and click it in the score.

## Keys

| Key | Action |
|---|---|
| Space | Play / pause |
| Home | Start of the song |
| Backspace | Start of the loop |
| ← → | Back / forward 5 seconds (1 with Shift) |
| [ ] | Start / end the loop here |
| Z / Shift Z | Zoom the waveform in / out |
| − = | Slower / faster by 5% |
| T | While syncing a text tab: this is the next bar |
| L | While timing lyrics: the next line starts now |
| Ctrl Z | Undo the last change to the tab or its sync points |

On the waveform: click to jump, drag to loop, drag a loop edge to adjust it, scroll to zoom. The strip below always shows the whole song: click it to jump, drag it to move the zoomed view. Bright is average loudness, dim is peaks. YouTube videos have no waveform, because a page cannot read their audio.

## Several instruments

*Add part* brings in another tab under the first. Every part scrolls with the song; click one, or its name, to make it the one that the controls below work on. *Hear* plays a part's notes along with the song, and *Hide* folds it away.

Parts with the same number of bars are taken to belong together and share their sync points: line one up and the others follow, and auto-align listens for all of them at once. Untick *Same timing* to sync a part on its own. Parts with a different number of bars always keep their own timing. A Guitar Pro file can be one of the parts, but shows as a score below the controls only while it is selected.

## Chord names

Tick *Chord names* (or press *Chords* beside a part's name) to show them above that part. A name appears when three or more notes are struck together and make a chord with a common name, power chords with a doubled note included. It is repeated in each bar, or as often as fits. When the lowest note is not the root it follows a slash, as in C/G. Chords that match nothing known are left unnamed.

Names in brackets, such as (Am), are guesses for fingerpicked parts. Woodshed looks at each bar, then halves and quarters of it, for notes on three or more strings that one hand could hold down together: one fret on each string, within four frets, the lowest note early on, and in longer patterns up to a quarter of the notes straying for a tune. It only guesses everyday chords, and a chord picked too sparsely can come out as a simpler one or not at all. Bars that run up or down a string are left alone, but a guess can still turn up in a solo. Names follow the tab's own tuning, as written beside its strings, and use sharps or flats as those do, or else as the song's key does. When you change *Pitch*, they change with it, so they always name what you hear: with the song a semitone up, E becomes F. The fine setting does not count. If *Auto-align* found the recording in another key than the tab, that is allowed for too. All of this works for text tabs and tabs from pictures, not Guitar Pro scores.

## Lyrics

*Add lyrics* takes plain words, one line for each line sung, or an LRC file, which already has times. Drag a line to where it is sung, or press *Time the lines* and tap L as each one starts. Lines without a time are spread between their neighbours and shown in italics. Click a line to jump to it. Lyrics read from a picture go by the bars they were printed under, so they move along when you line the tab up; a line you place yourself stays put.

## How auto-align works

[align.ts](src/align.ts) measures how strongly each note starts in each 46 ms of the recording, then searches every start time and tempo for the steadiest path that hits most of the tab's notes, allowing jumps over music the tab leaves out. Bar lines are then moved by up to 90 ms onto the nearest attacks. It was tuned on 13 recordings from [GuitarSet](https://zenodo.org/records/3371780) (CC BY 4.0), with tabs typed from their annotations, and checked on 10 others. On those, 90–98% of notes landed within 120 ms of where they were played, including with added drums, a second guitar, tempo drift, and missing and wrong notes in the tab. Unrelated tabs were all turned down. Those are guitar recordings with a simple backing, not finished band mixes, so expect less there.

## How pictures are read

[read.ts](src/picture/read.ts) looks for evenly spaced long lines, scales the picture so that strings are always the same distance apart, and compares each number with the same number drawn in common fonts. Note lengths come from the stems, beams, flags and dots under the staff and have to add up to the bar; if they do not, the notes are placed by eye and the bar is flagged. Words are read by [Tesseract](https://github.com/naptha/tesseract.js) (Apache 2.0), a 7 MB download the first time. PDF pages are first drawn as pictures by [PDF.js](https://mozilla.github.io/pdf.js/) (Apache 2.0). On random made-up tab it had not been tuned on, drawn in eight styles (dark and light, 4 to 7 strings, 11 to 24 pixels between strings), it read 5,353 of 5,369 notes correctly, in the right place and on the right string, and flagged all 16 bars with a mistake. A ninth style with old-fashioned serif figures did badly (82%). Real sites differ from drawings, so look through what it shows you.

## Development

```
npm install
npm run dev
npm test                       # logic
npm run build && npm run e2e   # drives Chrome and measures pitch, speed and sync from the audio output
node e2e/system-audio.mjs       # records this PC's real sound output (Windows, plays a quiet tone)
node e2e/youtube.mjs           # same, against real YouTube (not run in CI)
```

Every push to `main` is tested and published to GitHub Pages.

Built on [Signalsmith Stretch](https://signalsmith-audio.co.uk/code/stretch/) (MIT), [alphaTab](https://alphatab.net/) (MPL-2.0) and [fflate](https://github.com/101arrowz/fflate) (MIT).
